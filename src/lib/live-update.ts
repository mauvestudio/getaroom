// Mise à jour en direct, comme Paseo : au lancement (puis toutes les 6 h) l'app interroge la release GitHub signée
// (latest.json, plugin updater de Tauri). Si une version plus récente existe, une notification propose de
// l'installer : téléchargement avec progression, vérification de la signature, remplacement de l'app, redémarrage.
// Repli : si la release n'a pas de mise à jour signée (ou hors de l'app), lien vers la page GitHub.
import { useSyncExternalStore } from "react";
import { checkForUpdate, compareVersions, storeUpdateCheck } from "./updater";
import { isTauriWindow } from "./useWindowDragRegion";
import { openExternalUrl } from "./open-external";

export type UpdatePhase = "idle" | "checking" | "upToDate" | "available" | "downloading" | "installing" | "error";

export interface LiveUpdateState {
  phase: UpdatePhase;
  current: string;
  version: string | null;
  /** true : installable en direct ; false : seulement téléchargeable depuis GitHub. */
  live: boolean;
  url: string | null;
  downloaded: number;
  total: number | null;
  error: string | null;
  checkedAt: number | null;
}

type DownloadEvent = { event: "Started"; data: { contentLength?: number } } | { event: "Progress"; data: { chunkLength: number } } | { event: "Finished" };

/** Applique un événement de téléchargement du plugin à l'état (fonction pure, testée). */
export function applyDownloadEvent(state: LiveUpdateState, event: DownloadEvent): LiveUpdateState {
  if (event.event === "Started") return { ...state, phase: "downloading", downloaded: 0, total: event.data.contentLength ?? null };
  if (event.event === "Progress") return { ...state, downloaded: state.downloaded + event.data.chunkLength };
  return { ...state, phase: "installing" };
}

/** Pourcentage téléchargé, ou null si la taille totale est inconnue. */
export function downloadPercent(state: Pick<LiveUpdateState, "downloaded" | "total">): number | null {
  if (!state.total || state.total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((state.downloaded / state.total) * 100)));
}

const DISMISS_KEY = "getaroom-update-dismissed";
const RECHECK_MS = 6 * 60 * 60 * 1000;

let state: LiveUpdateState = {
  phase: "idle", current: "0.0.0", version: null, live: false, url: null, downloaded: 0, total: null, error: null, checkedAt: null,
};
let pendingUpdate: { downloadAndInstall: (cb: (event: DownloadEvent) => void) => Promise<void>; close?: () => Promise<void> } | null = null;
const listeners = new Set<() => void>();
let started = false;

function set(next: Partial<LiveUpdateState>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

export function useLiveUpdate(): LiveUpdateState {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => state, () => state);
}

/** Vérifie maintenant. Préfère la mise à jour signée (en direct) ; sinon la release GitHub (lien). */
export async function checkNow(): Promise<void> {
  if (state.phase === "checking" || state.phase === "downloading" || state.phase === "installing") return;
  set({ phase: "checking", error: null });
  if (isTauriWindow()) {
    try {
      const { check } = await import("@tauri-apps/plugin-updater");
      const update = await check();
      if (update) {
        await pendingUpdate?.close?.().catch(() => {});
        pendingUpdate = update as unknown as typeof pendingUpdate;
        set({ phase: "available", version: update.version, live: true, url: null, checkedAt: Date.now() });
        return;
      }
      set({ phase: "upToDate", version: null, live: false, checkedAt: Date.now() });
      return;
    } catch {
      // Pas de latest.json signé pour cette release (ou hors ligne) : on regarde la release GitHub.
    }
  }
  const result = await checkForUpdate(state.current);
  storeUpdateCheck(result);
  if (result.error) set({ phase: "error", error: result.error, checkedAt: result.checkedAt });
  else if (result.available) set({ phase: "available", version: result.latest, live: false, url: result.url, checkedAt: result.checkedAt });
  else set({ phase: "upToDate", version: null, checkedAt: result.checkedAt });
}

/** Installe (en direct) puis redémarre ; ou ouvre la release GitHub si l'installation directe n'est pas possible. */
export async function installUpdate(): Promise<void> {
  if (state.phase !== "available" && state.phase !== "error") return;
  if (!state.live || !pendingUpdate) {
    if (state.url) void openExternalUrl(state.url);
    return;
  }
  try {
    set({ phase: "downloading", downloaded: 0, total: null, error: null });
    await pendingUpdate.downloadAndInstall((event) => { state = applyDownloadEvent(state, event); for (const l of listeners) l(); });
    set({ phase: "installing" });
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  } catch (error) {
    set({ phase: "error", error: error instanceof Error ? error.message : String(error), url: state.url ?? "https://github.com/mauvestudio/getaroom/releases/latest" });
  }
}

export function isDismissed(version: string | null): boolean {
  if (!version) return false;
  try { return localStorage.getItem(DISMISS_KEY) === version; } catch { return false; }
}

export function dismissUpdate(): void {
  try { if (state.version) localStorage.setItem(DISMISS_KEY, state.version); } catch {}
  set({});
}

/** Vérification automatique : 5 s après le lancement, puis toutes les 6 h. */
export function startUpdateChecks(currentVersion: string): void {
  state = { ...state, current: currentVersion };
  if (started) return;
  started = true;
  window.setTimeout(() => void checkNow(), 5_000);
  window.setInterval(() => void checkNow(), RECHECK_MS);
}

export { compareVersions };
