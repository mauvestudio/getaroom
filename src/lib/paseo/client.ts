import "../crypto-polyfill";
import { CLIENT_CAPS } from "@getpaseo/protocol/client-capabilities";
import {
  TerminalStreamOpcode,
  decodeTerminalStreamFrame,
  decodeTerminalResizePayload,
} from "@getpaseo/protocol/binary-frames/index";
import {
  DaemonClient,
  type ConnectionState as DaemonConnectionState,
} from "@getpaseo/client/internal/daemon-client";
import { defaultWebSocketFactory } from "@getpaseo/client/internal/daemon-client-websocket-transport";
import type {
  UploadedFileAttachment,
  ConnectionState,
  ServerInfoPayload,
  WorkspaceItem,
  AgentSnapshot,
  TerminalSessionInfo,
  GitStatusSummary,
  GitFileChange,
  AgentPermissionResponse,
  ImageAttachment,
  AgentSlashCommand,
  CreateWorktreeParams,
  CreateWorktreeResult,
  ActiveTurnBehavior,
  ProjectAddResult,
  ProjectCreateDirectoryResult,
  GithubSearchRepositoriesResult,
  ProjectGithubCloneResult,
  DirectorySuggestionsResult,
  WorkspaceScriptItem,
  WorkspaceScriptOperationResult,
  StartWorkspaceScriptResult,
  ProviderUsageList,
} from "./types";
import { isGithubRemoteUrl } from "./git-status";

export interface PaseoClientConfig {
  url?: string;
  token?: string;
  clientId?: string;
  autoReconnect?: boolean;
  pingIntervalMs?: number;
  requestTimeoutMs?: number;
}

export type EventHandler<T = any> = (data: T) => void;

const textDecoder = new TextDecoder();

export class PaseoClient {
  private daemon: DaemonClient;
  private activeWs: any = null;
  private url: string;
  private token?: string;
  private clientId: string;
  private autoReconnect: boolean;
  private state: ConnectionState = "disconnected";
  private eventListeners = new Map<string, Set<EventHandler>>();
  private terminalListeners = new Map<number, Set<(data: string) => void>>();
  private terminalIdListeners = new Map<string, Set<(data: string) => void>>();
  private agentsStream?: ReturnType<DaemonClient["observeAgents"]>;
  private timeline?: { key: string; handle: ReturnType<DaemonClient["observeTimeline"]> };
  private terminalStreams = new Map<string, ReturnType<DaemonClient["observeTerminal"]>>();
  private terminalBuffers = new Map<string, string>();
  private terminalSlots = new Map<string, number>();
  private slotTerminals = new Map<number, string>();
  private cleanupBrowserListeners: (() => void) | null = null;
  private unsubscribeDaemonEvents: (() => void) | null = null;
  private unsubscribeStatus: (() => void) | null = null;
  private unsubscribeTerminalStream: (() => void) | null = null;

  constructor(config: PaseoClientConfig = {}) {
    this.url = this.normalizeUrl(config.url || this.getDefaultUrl());
    this.token = config.token;
    this.autoReconnect = config.autoReconnect ?? true;
    this.clientId = config.clientId || this.getOrCreateClientId();

    this.daemon = this.createDaemon();
    this.setupBrowserLifecycleListeners();
  }

  private createDaemon(): DaemonClient {
    const daemon = new DaemonClient({
      url: this.url,
      clientId: this.clientId,
      clientType: "browser",
      password: this.token,
      webSocketFactory: (url, opts) => {
        const ws = defaultWebSocketFactory(url, opts);
        this.activeWs = ws;

        // If close() is called while the socket is still CONNECTING, wait for open
        // so the browser network stack does not log an unestablished socket closure error.
        if (typeof (ws as any).close === "function") {
          const originalClose = (ws as any).close.bind(ws);
          (ws as any).close = (code?: number, reason?: string) => {
            if ((ws as any).readyState === 0) { // WebSocket.CONNECTING
              const onCloseWhenReady = () => {
                try {
                  originalClose(code, reason);
                } catch {}
              };
              if (typeof (ws as any).addEventListener === "function") {
                (ws as any).addEventListener("open", onCloseWhenReady, { once: true });
                (ws as any).addEventListener("error", onCloseWhenReady, { once: true });
                return;
              }
            }
            originalClose(code, reason);
          };
        }

        return ws;
      },
      capabilities: {
        // Paseo hides custom ACP providers from clients that omit this flag.
        all_providers: true,
        [CLIENT_CAPS.customModeIcons]: true,
        [CLIENT_CAPS.reasoningMergeEnum]: true,
        [CLIENT_CAPS.terminalReflowableSnapshot]: true,
        [CLIENT_CAPS.providerSubagents]: true,
        [CLIENT_CAPS.projectUpdates]: true,
        [CLIENT_CAPS.compactProviderSnapshots]: true,
        [CLIENT_CAPS.timelineReplacementInvalidation]: true,
        [CLIENT_CAPS.selectiveAgentTimeline]: true,
      } as NonNullable<ConstructorParameters<typeof DaemonClient>[0]["capabilities"]> & { all_providers: boolean },
      reconnect: {
        enabled: this.autoReconnect,
        baseDelayMs: 1000,
        maxDelayMs: 10000,
      },
    });

    this.unsubscribeStatus = daemon.subscribeConnectionStatus((status) => {
      const mapped = this.mapConnectionState(status);
      if (this.state !== mapped) {
        this.state = mapped;
        this.emit("state_change", mapped);
      }
    });

    this.unsubscribeDaemonEvents = daemon.on((event: any) => {
      const payload = event?.payload !== undefined ? event.payload : event;
      this.emit(event.type, payload);
      if (event.type === "status" && (payload as any)?.status === "server_info") {
        this.emit("server_info", payload);
      }
    });

    const decoders = new Map<string, TextDecoder>();
    this.unsubscribeTerminalStream = daemon.onTerminalStreamEvent((event) => {
      const id = event.terminalId;
      if (event.type === "replay" && event.replay.type === "begin") {
        decoders.delete(id);
        this.setTerminalBuffer(id, "");
        return;
      }
      const decoder = decoders.get(id) ?? new TextDecoder();
      decoders.set(id, decoder);
      const text = event.type === "output" ? decoder.decode(event.data, { stream: true })
        : event.replay.type === "data" ? decoder.decode(event.replay.data, { stream: true }) : decoder.decode();
      if (text) {
        this.appendTerminalBuffer(id, text);
        // Notify string terminalId listeners
        const idListeners = this.terminalIdListeners.get(event.terminalId);
        if (idListeners) {
          idListeners.forEach((fn) => {
            try {
              fn(text);
            } catch (e) {
              console.error("[PaseoClient] Error in terminalId listener:", e);
            }
          });
        }

        const slot = this.terminalSlots.get(event.terminalId);
        if (slot !== undefined) {
          const listeners = this.terminalListeners.get(slot);
          if (listeners) {
            listeners.forEach((fn) => {
              try {
                fn(text);
              } catch (e) {
                console.error("[PaseoClient] Error in slot listener:", e);
              }
            });
          }
          this.emit("terminal_data", { slot, terminalId: event.terminalId, data: text, type: event.type });
        }
      }
    });

    return daemon;
  }

  private mapConnectionState(state: DaemonConnectionState): ConnectionState {
    switch (state.status) {
      case "connected":
        return "connected";
      case "connecting":
        return state.attempt > 0 ? "reconnecting" : "connecting";
      case "idle":
      case "disconnected":
      case "disposed":
      default:
        return "disconnected";
    }
  }

  private normalizeUrl(url: string): string {
    const trimmed = url.trim();
    if (typeof window !== "undefined" && trimmed.startsWith("/")) {
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const host = window.location.host || "127.0.0.1:5555";
      return `${proto}//${host}${trimmed}`;
    }
    return trimmed;
  }

  private getDefaultUrl(): string {
    if (typeof window !== "undefined") {
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const host = window.location.host || "127.0.0.1:5555";
      return `${proto}//${host}/api/paseo/ws`;
    }
    return "ws://127.0.0.1:5555/api/paseo/ws";
  }

  private getOrCreateClientId(): string {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("amble-client-id");
      if (saved) return saved;
      const generated = `amble-${Math.random().toString(36).substring(2, 9)}-${Date.now().toString(36)}`;
      try {
        localStorage.setItem("amble-client-id", generated);
      } catch {}
      return generated;
    }
    return `amble-${Math.random().toString(36).substring(2, 9)}-${Date.now().toString(36)}`;
  }

  private setupBrowserLifecycleListeners() {
    if (typeof window === "undefined") return;

    const onVisibleOrOnline = () => {
      if (document.visibilityState === "visible") {
        void this.checkConnectionLiveness();
      }
    };
    // Changement d'interface réseau (Wi-Fi ↔ Tailscale/VPN) : les sockets existants sont souvent figés.
    const onNetworkChange = () => void this.checkConnectionLiveness(true);

    document.addEventListener("visibilitychange", onVisibleOrOnline);
    window.addEventListener("focus", onVisibleOrOnline);
    window.addEventListener("online", onNetworkChange);
    window.addEventListener("pageshow", onVisibleOrOnline);
    const connection = (navigator as any).connection;
    connection?.addEventListener?.("change", onNetworkChange);

    // Reprise après veille : le minuteur ne tourne pas pendant la veille, donc un grand écart entre
    // deux ticks signale que le Mac vient de se réveiller (les navigateurs n'émettent pas toujours d'événement).
    let lastTick = Date.now();
    const wakeTimer = window.setInterval(() => {
      const now = Date.now();
      const gap = now - lastTick;
      lastTick = now;
      if (gap > PaseoClient.WAKE_GAP_MS) void this.checkConnectionLiveness(true);
    }, 5000);

    this.cleanupBrowserListeners = () => {
      document.removeEventListener("visibilitychange", onVisibleOrOnline);
      window.removeEventListener("focus", onVisibleOrOnline);
      window.removeEventListener("online", onNetworkChange);
      window.removeEventListener("pageshow", onVisibleOrOnline);
      connection?.removeEventListener?.("change", onNetworkChange);
      window.clearInterval(wakeTimer);
    };
  }

  private cleanupDaemonSubscriptions() {
    if (this.agentsStream) void this.agentsStream.release().catch(() => {});
    this.agentsStream = undefined;
    if (this.timeline) void this.timeline.handle.release().catch(() => {});
    this.timeline = undefined;
    for (const stream of this.terminalStreams.values()) void stream.release().catch(() => {});
    this.terminalStreams.clear();
    this.activeWs = null;
    this.terminalSlots.clear();
    this.slotTerminals.clear();
    this.verifying = null;
    this.lastVerifyAt = 0;
    if (this.unsubscribeStatus) {
      this.unsubscribeStatus();
      this.unsubscribeStatus = null;
    }
    if (this.unsubscribeDaemonEvents) {
      this.unsubscribeDaemonEvents();
      this.unsubscribeDaemonEvents = null;
    }
    if (this.unsubscribeTerminalStream) {
      this.unsubscribeTerminalStream();
      this.unsubscribeTerminalStream = null;
    }
  }

  private recreateDaemon(): DaemonClient {
    this.cleanupDaemonSubscriptions();
    try {
      void this.daemon.close();
    } catch {}
    this.daemon = this.createDaemon();
    return this.daemon;
  }

  private static readonly WAKE_GAP_MS = 20_000;
  private static readonly MIN_VERIFY_INTERVAL_MS = 3_000;
  private verifying: Promise<void> | null = null;
  private lastVerifyAt = 0;

  /**
   * Vérifie que la connexion répond vraiment (ping) et la refait proprement sinon.
   * `force` : on soupçonne un socket périmé (réveil, changement de réseau) même s'il se dit « connecté ».
   */
  public checkConnectionLiveness(force = false): Promise<void> {
    if (this.verifying) return this.verifying;
    if (!force && Date.now() - this.lastVerifyAt < PaseoClient.MIN_VERIFY_INTERVAL_MS) return Promise.resolve();
    this.lastVerifyAt = Date.now();
    const daemon = this.daemon;
    const verification = (async () => {
      try {
        if (this.state === "connected") {
          try {
            await daemon.ping({ timeoutMs: 4000 });
            return;
          } catch {
            // Aucune réponse : le socket est mort ou gelé, on repart d'une connexion neuve.
          }
        }
        // Une déconnexion ou un changement d’hôte annule la vérification en cours.
        if (daemon !== this.daemon || !this.unsubscribeStatus) return;
        await this.connect(true);
      } catch {
        // Le reconnecteur du DaemonClient prend le relais ; l'état est publié via state_change.
      }
    })();
    this.verifying = verification;
    void verification.then(() => {
      if (this.verifying === verification) this.verifying = null;
    });
    return verification;
  }

  public async measureLatency() {
    const started = performance.now();
    await this.daemon.ping({ timeoutMs: 4000 });
    return Math.round(performance.now() - started);
  }

  public getState(): ConnectionState {
    return this.state;
  }

  public getServerInfo(): ServerInfoPayload | null {
    return this.daemon.getLastServerInfoMessage() || null;
  }

  public setToken(token?: string) {
    if (this.token !== token) {
      this.token = token;
      this.recreateDaemon();
    }
  }

  public getUrl(): string {
    return this.url;
  }

  public setUrl(url: string) {
    const resolved = this.normalizeUrl(url);
    if (this.url !== resolved) {
      this.url = resolved;
      this.recreateDaemon();
    }
  }

  public async connect(forceFresh = false): Promise<ServerInfoPayload> {
    if (!this.cleanupBrowserListeners) {
      this.setupBrowserLifecycleListeners();
    }
    const daemonState = this.daemon.getConnectionState().status;
    if (forceFresh || daemonState === "disposed" || daemonState === "disconnected") {
      this.recreateDaemon();
    }
    const daemon = this.daemon;
    await daemon.connect();
    if (daemon !== this.daemon || !this.unsubscribeStatus) throw new Error("Connexion Paseo remplacée.");
    const info = daemon.getLastServerInfoMessage();
    if (info) {
      this.emit("server_info", info);
      return info;
    }
    return {} as ServerInfoPayload;
  }

  public disconnect() {
    this.cleanupBrowserListeners?.();
    this.cleanupBrowserListeners = null;
    this.cleanupDaemonSubscriptions();
    this.state = "disconnected";
    this.emit("state_change", "disconnected");
    try {
      void this.daemon.close();
    } catch {}
  }

  public sendBinary(data: Uint8Array | ArrayBuffer) {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    const frame = decodeTerminalStreamFrame(bytes);
    if (frame) {
      const terminalId = this.slotTerminals.get(frame.slot);
      if (terminalId) {
        if (frame.opcode === TerminalStreamOpcode.Input) {
          const text = textDecoder.decode(frame.payload);
          this.daemon.sendTerminalInput(terminalId, { type: "input", data: text });
          return;
        } else if (frame.opcode === TerminalStreamOpcode.Resize) {
          try {
            const decoded = decodeTerminalResizePayload(frame.payload);
            if (decoded) {
              this.daemon.sendTerminalInput(terminalId, {
                type: "resize",
                cols: decoded.cols,
                rows: decoded.rows,
                intent: decoded.intent ?? "claim",
              });
              return;
            }
          } catch {}
        }
      }
    }

    if (this.activeWs && typeof this.activeWs.send === "function" && this.activeWs.readyState === 1) {
      this.activeWs.send(bytes);
    }
  }

  // Event Subscriptions
  public on(event: string, handler: EventHandler): () => void {
    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, new Set());
    }
    this.eventListeners.get(event)!.add(handler);
    return () => {
      this.eventListeners.get(event)?.delete(handler);
    };
  }

  public emit(event: string, data: any) {
    const listeners = this.eventListeners.get(event);
    if (listeners) {
      listeners.forEach((handler) => {
        try {
          handler(data);
        } catch (e) {
          console.error(`[PaseoClient] Error in listener for event ${event}:`, e);
        }
      });
    }
  }

  private setTerminalBuffer(terminalId: string, text: string) {
    const MAX_BUFFER_CHARS = 1_000_000;
    if (text.length > MAX_BUFFER_CHARS) {
      this.terminalBuffers.set(terminalId, text.slice(text.length - MAX_BUFFER_CHARS));
    } else {
      this.terminalBuffers.set(terminalId, text);
    }
  }

  private appendTerminalBuffer(terminalId: string, text: string) {
    const MAX_BUFFER_CHARS = 1_000_000;
    const existing = this.terminalBuffers.get(terminalId) || "";
    const updated = existing + text;
    if (updated.length > MAX_BUFFER_CHARS) {
      this.terminalBuffers.set(terminalId, updated.slice(updated.length - MAX_BUFFER_CHARS));
    } else {
      this.terminalBuffers.set(terminalId, updated);
    }
  }

  public getTerminalBuffer(slotOrId: number | string): string {
    const terminalId = typeof slotOrId === "string" ? slotOrId : this.slotTerminals.get(slotOrId);
    if (!terminalId) return "";
    return this.terminalBuffers.get(terminalId) || "";
  }

  public getTerminalSlot(terminalId: string): number | undefined {
    return this.terminalSlots.get(terminalId);
  }

  public onTerminalOutput(
    slotOrId: number | string,
    handler: (data: string) => void,
    options: { replayBuffer?: boolean } = {},
  ): () => void {
    const { replayBuffer = true } = options;
    const isId = typeof slotOrId === "string";

    if (isId) {
      if (!this.terminalIdListeners.has(slotOrId)) {
        this.terminalIdListeners.set(slotOrId, new Set());
      }
      this.terminalIdListeners.get(slotOrId)!.add(handler);
    } else {
      if (!this.terminalListeners.has(slotOrId)) {
        this.terminalListeners.set(slotOrId, new Set());
      }
      this.terminalListeners.get(slotOrId)!.add(handler);
    }

    if (replayBuffer) {
      const buffer = this.getTerminalBuffer(slotOrId);
      if (buffer) {
        try {
          handler(buffer);
        } catch (e) {
          console.error("[PaseoClient] Error replaying terminal buffer:", e);
        }
      }
    }

    return () => {
      if (isId) {
        this.terminalIdListeners.get(slotOrId)?.delete(handler);
      } else {
        this.terminalListeners.get(slotOrId)?.delete(handler);
      }
    };
  }

  public sendTerminalResize(
    terminalIdOrSlot: string | number,
    cols: number,
    rows: number,
    intent: "claim" | "update" = "claim",
  ) {
    const terminalId =
      typeof terminalIdOrSlot === "string"
        ? terminalIdOrSlot
        : this.slotTerminals.get(terminalIdOrSlot);
    if (terminalId) {
      this.daemon.sendTerminalInput(terminalId, {
        type: "resize",
        cols,
        rows,
        intent,
      });
    }
  }

  private registerTerminal(terminalId: string, slot: number) {
    const previousSlot = this.terminalSlots.get(terminalId);
    if (previousSlot !== undefined) this.slotTerminals.delete(previousSlot);
    const previousId = this.slotTerminals.get(slot);
    if (previousId !== undefined) this.terminalSlots.delete(previousId);
    this.terminalSlots.set(terminalId, slot);
    this.slotTerminals.set(slot, terminalId);
  }

  public async subscribeTerminalSession(
    terminalId: string,
    options: {
      restore?: boolean;
      mode?: "visible-snapshot" | "full-snapshot";
      scrollbackLines?: number;
      size?: { rows: number; cols: number };
    } = {},
  ): Promise<number> {
    const {
      restore = true,
      mode = "full-snapshot",
      scrollbackLines = 500,
      size,
    } = options;

    const previous = this.terminalStreams.get(terminalId);
    if (previous && (!restore || !this.terminalSlots.has(terminalId))) {
      const current = await previous.ready;
      if (current.error !== null) throw new Error(current.error);
      return current.slot;
    }
    if (previous) void previous.release().catch(() => {});

    const restoreOptions = restore
      ? {
          mode,
          scrollbackLines,
          ...(size ? { size } : {}),
        }
      : undefined;

    const stream = this.daemon.observeTerminal(terminalId, () => {}, { restore: restoreOptions });
    this.terminalStreams.set(terminalId, stream);
    stream.subscribe({
      update: () => {},
      snapshot: (payload) => {
        if (payload.error === null && this.terminalStreams.get(terminalId) === stream) {
          this.registerTerminal(terminalId, payload.slot);
        }
      },
    });
    try {
      const sub = await stream.ready;
      if (this.terminalStreams.get(terminalId) !== stream) throw new Error("Connexion au terminal remplacée.");
      if (sub.error !== null) throw new Error(sub.error || "Terminal indisponible.");
      this.registerTerminal(terminalId, sub.slot);
      return sub.slot;
    } catch (error) {
      if (this.terminalStreams.get(terminalId) === stream) this.terminalStreams.delete(terminalId);
      void stream.release().catch(() => {});
      throw error;
    }
  }

  // API Methods
  public async listProjects(): Promise<any> {
    return this.daemon.listProjects();
  }

  public async addProject(cwd: string): Promise<ProjectAddResult> {
    const res = await this.daemon.addProject(cwd);
    return res as ProjectAddResult;
  }

  public async createProjectDirectory(input: {
    parentPath: string;
    name: string;
  }): Promise<ProjectCreateDirectoryResult> {
    const res = await this.daemon.createProjectDirectory(input);
    return res as ProjectCreateDirectoryResult;
  }

  public async searchGithubRepositories(input: {
    query: string;
    limit?: number;
  }): Promise<GithubSearchRepositoriesResult> {
    const res = await this.daemon.searchGithubRepositories(input);
    return res as GithubSearchRepositoriesResult;
  }

  public async cloneGithubProject(input: {
    repo: string;
    targetDirectory: string;
    cloneProtocol?: "https" | "ssh";
  }): Promise<ProjectGithubCloneResult> {
    const res = await this.daemon.cloneGithubProject(input);
    return res as ProjectGithubCloneResult;
  }

  public async getDirectorySuggestions(options: {
    query: string;
    limit?: number;
    cwd?: string;
    includeFiles?: boolean;
    includeDirectories?: boolean;
    matchMode?: "fuzzy" | "suffix";
  }): Promise<DirectorySuggestionsResult> {
    const res = await this.daemon.getDirectorySuggestions(options);
    return res as DirectorySuggestionsResult;
  }

  public async getProjectIcon(
    projectId: string,
  ): Promise<{ icon: { mimeType: string; data: string } | null }> {
    return this.daemon.getProjectIcon(projectId) as any;
  }

  public async requestProjectIcon(
    cwd: string,
  ): Promise<{ icon: { mimeType: string; data: string } | null }> {
    return this.daemon.requestProjectIcon(cwd) as any;
  }

  public async fetchWorkspaces(): Promise<any> {
    return this.daemon.fetchWorkspaces();
  }

  public async listWorkspaceScripts(workspaceId: string): Promise<WorkspaceScriptOperationResult> {
    return this.daemon.listWorkspaceScripts(workspaceId) as any;
  }

  public async startWorkspaceScript(
    workspaceId: string,
    scriptName: string,
  ): Promise<StartWorkspaceScriptResult> {
    return this.daemon.startWorkspaceScript(workspaceId, scriptName) as any;
  }

  public async startWorkspaceScriptWithStatus(
    workspaceId: string,
    scriptName: string,
  ): Promise<WorkspaceScriptOperationResult> {
    return this.daemon.startWorkspaceScriptWithStatus(workspaceId, scriptName) as any;
  }

  public async stopWorkspaceScript(
    workspaceId: string,
    scriptName: string,
  ): Promise<WorkspaceScriptOperationResult> {
    return this.daemon.stopWorkspaceScript(workspaceId, scriptName) as any;
  }

  public async fetchAgents(
    options?: { workspaceId?: string; hostId?: string; scope?: "active" | "all"; sort?: any } | string,
  ): Promise<any> {
    const opts = typeof options === "string" ? { workspaceId: options } : options;
    const scope = opts?.scope ?? "active";
    const query = {
      scope: scope === "all" ? undefined : "active" as const,
      sort: opts?.sort ?? [{ key: "created_at", direction: "asc" }],
    };
    // Le démon attribue l’identifiant. Une seule observation par connexion suffit.
    const stream = scope === "active" && !this.agentsStream ? this.daemon.observeAgents(query) : undefined;
    if (stream) this.agentsStream = stream;
    const res = stream ? await stream.ready.catch((error) => {
      if (this.agentsStream === stream) this.agentsStream = undefined;
      void stream.release().catch(() => {});
      throw error;
    }) : await this.daemon.fetchAgents(query);
    const workspaceId = opts?.workspaceId;
    if (workspaceId && res && Array.isArray(res.entries)) {
      const filtered = res.entries.filter((e) => {
        const ag = e.agent || e;
        return !ag.workspaceId || ag.workspaceId === workspaceId;
      });
      return { ...res, entries: filtered };
    }
    return res;
  }

  /** Historique complet du daemon (sessions actives et archivées), paginé et triable. */
  public async fetchAgentHistory(options?: Parameters<DaemonClient["fetchAgentHistory"]>[0]) {
    return this.daemon.fetchAgentHistory(options);
  }

  /** Désarchive et recharge une session en gardant son id (bouton « Désarchiver » de Paseo). */
  public async refreshAgent(agentId: string): Promise<void> {
    await this.daemon.refreshAgent(agentId);
  }

  public async openProject(cwd: string): Promise<{ workspace: WorkspaceItem }> {
    const res = await this.daemon.openProject(cwd);
    return res as any;
  }

  public async renameProject(
    projectId: string,
    customName: string | null,
  ): Promise<{ customName: string | null }> {
    return this.daemon.renameProject(projectId, customName);
  }

  public async setProjectIcon(
    projectId: string,
    source: { type: "automatic" } | { type: "upload"; data: string },
  ): Promise<void> {
    await this.daemon.setProjectIcon(projectId, source as any);
  }

  public async removeProject(projectId: string): Promise<{ removedWorkspaceIds: string[] }> {
    return this.daemon.removeProject(projectId) as any;
  }

  public async createWorktree(params: CreateWorktreeParams): Promise<CreateWorktreeResult> {
    const firstAgentContext =
      params.firstAgentContext ||
      (params.nameContext ? { prompt: params.nameContext } : undefined);
    const res = await this.daemon.createPaseoWorktree({
      cwd: params.cwd,
      projectId: params.projectId,
      worktreeSlug: params.worktreeSlug,
      refName: params.refName,
      action: params.action,
      firstAgentContext: firstAgentContext as any,
    });
    return res as any;
  }

  public async getBranchSuggestions(params: {
    cwd: string;
    query?: string;
    limit?: number;
  }): Promise<string[]> {
    try {
      const res = await this.daemon.getBranchSuggestions(params);
      return res?.branches || [];
    } catch {
      return [];
    }
  }

  public async validateBranch(params: {
    cwd: string;
    branchName: string;
  }): Promise<{ exists: boolean; resolvedRef?: string | null; error?: string | null }> {
    try {
      const res = await this.daemon.validateBranch(params);
      return res || { exists: false, resolvedRef: null, error: null };
    } catch (err: any) {
      return { exists: false, resolvedRef: null, error: err?.message || String(err) };
    }
  }

  public async fetchAgentTimeline(agentId: string): Promise<{ entries: any[] }> {
    return this.daemon.fetchAgentTimeline(agentId);
  }

  public async listProviderSubagents(parentAgentId: string): Promise<{ subagents: any[] }> {
    try {
      if (typeof (this.daemon as any).listProviderSubagents === "function") {
        return await (this.daemon as any).listProviderSubagents(parentAgentId);
      }
      return { subagents: [] };
    } catch (err) {
      console.warn("[PaseoClient] listProviderSubagents error:", err);
      return { subagents: [] };
    }
  }

  public async fetchProviderSubagentTimeline(
    parentAgentId: string,
    subagentId: string,
    options?: any,
  ): Promise<{ rows: any[] }> {
    try {
      if (typeof (this.daemon as any).fetchProviderSubagentTimeline === "function") {
        return await (this.daemon as any).fetchProviderSubagentTimeline(
          parentAgentId,
          subagentId,
          options,
        );
      }
      return { rows: [] };
    } catch (err) {
      console.warn("[PaseoClient] fetchProviderSubagentTimeline error:", err);
      return { rows: [] };
    }
  }

  public async listCommands(
    options?: { agentId?: string; draftConfig?: any; timeout?: number } | string,
  ): Promise<AgentSlashCommand[]> {
    const opts = typeof options === "string" ? { agentId: options } : options;
    const agentId = opts?.agentId || "";
    if (!agentId) return [];
    try {
      const res = await this.daemon.listCommands({ ...opts, agentId });
      return (res?.commands as AgentSlashCommand[]) || [];
    } catch (err) {
      console.warn("[PaseoClient] listCommands error:", err);
      return [];
    }
  }

  public async createAgent(params: {
    hostId?: string;
    workspaceId: string;
    cwd: string;
    provider?: string;
    model?: string;
    mode?: string | null;
    thinkingEffort?: string;
    initialPrompt?: string;
    clientMessageId?: string;
    images?: Array<{ data: string; mimeType: string }>;
    /** Pièces jointes de contexte (ex. contexte d'un fork, tel que renvoyé par buildAgentForkContext). */
    attachments?: unknown[];
  }): Promise<{ agent: AgentSnapshot }> {
    const agent = await this.daemon.createAgent({
      workspaceId: params.workspaceId || undefined,
      cwd: params.cwd || undefined,
      config: {
        provider: params.provider || "opencode",
        cwd: params.cwd,
        model: params.model,
        modeId: params.mode || undefined,
        thinkingOptionId: params.thinkingEffort === "off" ? undefined : params.thinkingEffort,
      },
      initialPrompt: params.initialPrompt,
      clientMessageId: params.clientMessageId,
      images: params.images,
      ...(params.attachments?.length ? { attachments: params.attachments as any } : {}),
    });
    return { agent: agent as any };
  }

  /**
   * Contexte de conversation jusqu'à un message (« Fork chat from here » de Paseo) : une pièce jointe texte à
   * joindre à la création d'une nouvelle session. `null` si le démon n'a rien à transmettre.
   */
  public async buildAgentForkContext(agentId: string, boundaryMessageId?: string): Promise<unknown | null> {
    const res = await this.daemon.buildAgentForkContext(agentId, boundaryMessageId ? { boundaryMessageId } : undefined);
    return (res as any)?.attachment ?? null;
  }

  /**
   * Envoie un fichier quelconque (zip, csv, pdf…) au démon, qui le stocke sur sa machine et renvoie une pièce jointe
   * « uploaded_file » à joindre au message (comme Paseo). `agentId` sert seulement à router vers le bon hôte.
   */
  public async uploadFileForAgent(_agentId: string | null, file: { name: string; type: string; bytes: ArrayBuffer; lastModified?: number }): Promise<UploadedFileAttachment> {
    const res = await this.daemon.uploadFile({
      fileName: file.name,
      mimeType: file.type || "application/octet-stream",
      bytes: file.bytes,
      modifiedAt: file.lastModified ? new Date(file.lastModified).toISOString() : undefined,
    });
    const payload = res as any;
    if (!payload?.file) throw new Error(payload?.error || `Envoi de ${file.name} refusé par le démon.`);
    return payload.file as UploadedFileAttachment;
  }

  public async sendAgentMessage(params: {
    agentId: string;
    text: string;
    attachments?: unknown[];
    images?: Array<{ data: string; mimeType: string }>;
    messageId?: string;
    activeTurnBehavior?: ActiveTurnBehavior;
  }): Promise<{ accepted: boolean }> {
    await this.setAgentTimelineSubscription([params.agentId]).catch(() => {});
    if (params.activeTurnBehavior === "followup") {
      if (typeof (this.daemon as any).waitForFinish === "function") {
        await (this.daemon as any).waitForFinish(params.agentId).catch(() => {});
      }
      await this.daemon.sendAgentMessage(params.agentId, params.text, {
        attachments: params.attachments as any,
        images: params.images,
        messageId: params.messageId,
      });
      return { accepted: true };
    }
    await this.daemon.sendAgentMessage(params.agentId, params.text, {
      attachments: params.attachments as any,
      images: params.images,
      messageId: params.messageId,
      activeTurnBehavior: params.activeTurnBehavior,
    });
    return { accepted: true };
  }

  public async resumeAgent(_hostId: string, handle: Parameters<DaemonClient["resumeAgent"]>[0]): Promise<AgentSnapshot> {
    return this.daemon.resumeAgent(handle) as unknown as Promise<AgentSnapshot>;
  }

  public async cancelAgent(agentId: string): Promise<void> {
    return this.daemon.cancelAgent(agentId);
  }

  public async archiveAgent(agentId: string): Promise<any> {
    return this.daemon.archiveAgent(agentId);
  }

  public async updateAgent(
    agentId: string,
    updates: { name?: string; labels?: Record<string, string> },
  ): Promise<void> {
    return this.daemon.updateAgent(agentId, updates);
  }

  public async setAgentModel(
    agentId: string,
    modelId: string | null,
  ): Promise<{ accepted: boolean; error?: string | null }> {
    await this.daemon.setAgentModel(agentId, modelId);
    return { accepted: true };
  }

  public async setAgentThinking(
    agentId: string,
    thinkingOptionId: string | null,
  ): Promise<{ accepted: boolean; error?: string | null }> {
    await this.daemon.setAgentThinkingOption(agentId, thinkingOptionId);
    return { accepted: true };
  }

  public async setAgentMode(
    agentId: string,
    modeId: string,
  ): Promise<{ accepted: boolean; error?: string | null }> {
    const notice = await this.daemon.setAgentMode(agentId, modeId);
    return { accepted: true, error: notice?.message };
  }

  /** Marque la session comme lue : la pastille verte « terminé » disparaît (comportement Paseo). */
  public async clearAgentAttention(agentId: string): Promise<void> {
    return this.daemon.clearAgentAttention(agentId);
  }

  public async respondToPermission(
    agentId: string,
    requestId: string,
    response: AgentPermissionResponse,
  ): Promise<void> {
    return this.daemon.respondToPermission(agentId, requestId, response);
  }

  public async setAgentTimelineSubscription(agentIds: string[]): Promise<void> {
    const key = JSON.stringify(agentIds);
    if (this.timeline?.key !== key) {
      if (this.timeline) void this.timeline.handle.release().catch(() => {});
      this.timeline = agentIds.length ? { key, handle: this.daemon.observeTimeline(agentIds) } : undefined;
    }
    const current = this.timeline;
    if (!current) return;
    try {
      await current.handle.ready;
    } catch (error) {
      if (this.timeline !== current) return;
      this.timeline = undefined;
      void current.handle.release().catch(() => {});
      throw error;
    }
  }

  public async listProviderUsage(): Promise<ProviderUsageList> {
    return (await this.daemon.listProviderUsage()) as unknown as ProviderUsageList;
  }

  public async getProvidersSnapshot(refresh = false): Promise<any> {
    if (refresh) await this.daemon.refreshProvidersSnapshot();
    return this.daemon.getProvidersSnapshot();
  }

  public async listTerminals(workspaceId?: string): Promise<{ terminals: TerminalSessionInfo[] }> {
    const res = await this.daemon.listTerminals(
      undefined,
      undefined,
      workspaceId ? { workspaceId } : undefined,
    );
    const list: TerminalSessionInfo[] = [];
    if (res && Array.isArray(res.terminals)) {
      for (const t of res.terminals) {
        let slot = this.terminalSlots.get(t.id);
        if (slot === undefined) {
          try {
            slot = await this.subscribeTerminalSession(t.id);
          } catch (e) {
            console.warn(`[PaseoClient] Terminal indisponible : ${t.id}`, e);
            continue;
          }
        }
        list.push({
          id: t.id,
          slot,
          title: t.title || t.name,
          rows: 24,
          cols: 80,
          cwd: res.cwd,
          workspaceId: t.workspaceId || workspaceId,
        });
      }
    }
    return { terminals: list };
  }

  public async createTerminal(params: {
    workspaceId?: string;
    cols?: number;
    rows?: number;
    cwd?: string;
  }): Promise<{ terminalId: string; slot: number }> {
    const res = await this.daemon.createTerminal(params.cwd || "", undefined, undefined, {
      workspaceId: params.workspaceId,
      size: params.cols && params.rows ? { cols: params.cols, rows: params.rows } : undefined,
    });
    if (!res.terminal) {
      throw new Error(res.error || "Failed to create terminal");
    }
    const terminalId = res.terminal.id;
    const slot = await this.subscribeTerminalSession(terminalId);
    return { terminalId, slot };
  }

  public async killTerminal(terminalId: string): Promise<any> {
    const daemon = this.daemon;
    const result = await daemon.killTerminal(terminalId);
    if (!result.success || daemon !== this.daemon) return result;
    const slot = this.terminalSlots.get(terminalId);
    if (slot !== undefined) {
      this.terminalSlots.delete(terminalId);
      this.slotTerminals.delete(slot);
    }
    const stream = this.terminalStreams.get(terminalId);
    this.terminalStreams.delete(terminalId);
    if (stream) void stream.release().catch(() => {});
    this.terminalBuffers.delete(terminalId);
    this.terminalIdListeners.delete(terminalId);
    return result;
  }

  public async renameTerminal(params: {
    terminalId: string;
    title: string;
  }): Promise<{ success: boolean }> {
    const res = await this.daemon.renameTerminal(params);
    return { success: (res as any)?.success ?? true };
  }

  private diffFileToGitChange(file: {
    path: string;
    oldPath?: string;
    isNew: boolean;
    isDeleted: boolean;
    additions: number;
    deletions: number;
    hunks: Array<{
      lines: Array<{ type: "context" | "add" | "remove" | "header"; content: string }>;
    }>;
  }): GitFileChange {
    const status: GitFileChange["status"] = file.isNew
      ? "added"
      : file.isDeleted
        ? "deleted"
        : file.oldPath && file.oldPath !== file.path
          ? "renamed"
          : "modified";
    // Reconstruct unified diff text for the existing DiffViewer.
    const lines: string[] = [];
    lines.push(`--- a/${file.oldPath || file.path}`);
    lines.push(`+++ b/${file.path}`);
    for (const hunk of file.hunks || []) {
      for (const line of hunk.lines || []) {
        if (line.type === "add") lines.push(`+${line.content}`);
        else if (line.type === "remove") lines.push(`-${line.content}`);
        else lines.push(line.type === "header" ? line.content : ` ${line.content}`);
      }
    }
    return {
      path: file.path,
      status,
      insertions: file.additions,
      deletions: file.deletions,
      diff: lines.join("\n"),
    };
  }

  /** Lecture seule : liste un dossier de l'hôte du daemon (tiroir Documents). */
  public listDirectory(cwd: string, path: string) {
    return this.daemon.listDirectory(cwd, path);
  }

  /** Lecture seule : lit un fichier de l'hôte du daemon, borné à `maxBytes`. */
  public readFile(cwd: string, path: string, maxBytes?: number) {
    return this.daemon.readFile(cwd, path, undefined, maxBytes);
  }

  public createFileEntry(input: {
    cwd: string;
    parentPath: string;
    name: string;
    kind: "file" | "directory";
  }) {
    return this.daemon.createFileEntry(input);
  }

  public async getGitStatus(workspaceIdOrCwd: string, onPreliminary?: (status: GitStatusSummary) => void, includeDiff = true): Promise<GitStatusSummary> {
    const empty: GitStatusSummary = {
      isGitRepo: false,
      hasRemote: false,
      hasGithubRemote: false,
      diffLoaded: true,
      branch: "",
      ahead: 0,
      behind: 0,
      isClean: true,
      stagedFiles: [],
      unstagedFiles: [],
      untrackedFiles: [],
    };
    try {
      const res = await this.daemon.getCheckoutStatus(workspaceIdOrCwd);
      if ((res as any).error) throw new Error(String((res as any).error?.message || (res as any).error));
      if ((res as any).isGit !== true) {
        onPreliminary?.(empty);
        return empty;
      }
      const remoteUrl = (res as any).remoteUrl || undefined;
      const isDirty = Boolean((res as any).isDirty);
      const aheadBehind = (res as any).aheadBehind;
      const preliminary: GitStatusSummary = {
        isGitRepo: true,
        hasRemote: Boolean((res as any).hasRemote),
        hasGithubRemote: Boolean((res as any).hasRemote) && isGithubRemoteUrl(remoteUrl),
        diffLoaded: !isDirty,
        remoteUrl,
        branch: (res as any).currentBranch || "HEAD détachée",
        upstream: (res as any).upstreamRef || undefined,
        ahead: aheadBehind?.ahead ?? (res as any).aheadOfOrigin ?? 0,
        behind: aheadBehind?.behind ?? (res as any).behindOfOrigin ?? 0,
        isClean: !isDirty,
        stagedFiles: [],
        unstagedFiles: [],
        untrackedFiles: [],
      };
      onPreliminary?.(preliminary);
      // checkout_status carries only branch/dirty metadata — the actual file
      // list lives behind getCheckoutDiff({ mode: "uncommitted" }).
      let files: GitFileChange[] = [];
      let diffLoaded = !isDirty;
      if (isDirty && includeDiff) {
        try {
          const cwd = (res as any).cwd || workspaceIdOrCwd;
          const diff = await this.daemon.getCheckoutDiff(cwd, { mode: "uncommitted" });
          files = ((diff as any)?.files || []).map((f: any) => this.diffFileToGitChange(f));
          diffLoaded = true;
        } catch (diffErr) {
          console.warn("[PaseoClient] getCheckoutDiff error:", diffErr);
        }
      }
      return {
        ...preliminary,
        diffLoaded,
        isClean: !isDirty && files.length === 0,
        stagedFiles: [],
        unstagedFiles: files,
        untrackedFiles: files.filter((f) => f.status === "added").map((f) => f.path),
      };
    } catch (error) {
      throw error;
    }
  }

  public async commitGitChanges(params: {
    workspaceId: string;
    message: string;
    cwd?: string;
  }): Promise<{ commitSha: string }> {
    const res = await this.daemon.checkoutCommit(params.cwd || params.workspaceId, {
      message: params.message,
      addAll: true,
    });
    const payload = res as { success?: boolean; error?: string | { message?: string }; stderr?: string; commitSha?: string };
    if (payload?.success === false || payload?.error) {
      const message = typeof payload.error === "string" ? payload.error : payload.error?.message;
      throw new Error(message || payload.stderr?.trim() || "Le commit Git a échoué.");
    }
    return payload as { commitSha: string };
  }

  public checkoutPrStatus(cwd: string) {
    return this.daemon.checkoutPrStatus(cwd);
  }

  public checkoutRefresh(cwd: string) {
    return this.daemon.checkoutRefresh(cwd);
  }

  public checkoutPull(cwd: string) {
    return this.daemon.checkoutPull(cwd);
  }

  public checkoutPush(cwd: string) {
    return this.daemon.checkoutPush(cwd);
  }

  public checkoutDiscardChanges(cwd: string, paths: string[]) {
    return this.daemon.checkoutDiscardChanges(cwd, { paths });
  }

  public listCheckoutCommits(cwd: string) {
    return this.daemon.listCheckoutCommits(cwd);
  }

  public async getCommitFileDiff(cwd: string, sha: string, path: string): Promise<GitFileChange | null> {
    const response = await this.daemon.getCommitFileDiff(cwd, sha, path);
    return response.file ? this.diffFileToGitChange(response.file) : null;
  }

  public checkoutSwitchBranch(cwd: string, branch: string) {
    return this.daemon.checkoutSwitchBranch(cwd, branch);
  }

  public checkoutMerge(cwd: string, input: Parameters<DaemonClient["checkoutMerge"]>[1]) {
    return this.daemon.checkoutMerge(cwd, input);
  }

  public checkoutMergeFromBase(
    cwd: string,
    input: Parameters<DaemonClient["checkoutMergeFromBase"]>[1],
  ) {
    return this.daemon.checkoutMergeFromBase(cwd, input);
  }

  public checkoutPrCreate(cwd: string, input: Parameters<DaemonClient["checkoutPrCreate"]>[1]) {
    return this.daemon.checkoutPrCreate(cwd, input);
  }

  public checkoutPrMerge(cwd: string, input: Parameters<DaemonClient["checkoutPrMerge"]>[1]) {
    return this.daemon.checkoutPrMerge(cwd, input);
  }

  public checkoutForgeSetAutoMerge(
    cwd: string,
    input: Parameters<DaemonClient["checkoutForgeSetAutoMerge"]>[1],
  ) {
    return this.daemon.checkoutForgeSetAutoMerge(cwd, input);
  }

  public archiveWorkspace(workspaceId: string) {
    return this.daemon.archiveWorkspace(workspaceId);
  }

  public async setWorkspaceTitle(
    workspaceId: string,
    title: string | null,
  ): Promise<{ title: string | null }> {
    const res = await this.daemon.setWorkspaceTitle(workspaceId, title);
    return res;
  }

  public async getDaemonConfig(): Promise<{ config: any }> {
    return this.daemon.getDaemonConfig();
  }

  public async patchDaemonConfig(config: any): Promise<any> {
    return this.daemon.patchDaemonConfig(config);
  }
}
