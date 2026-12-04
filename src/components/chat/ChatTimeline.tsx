import React, { useEffect, useRef, useState, useLayoutEffect, useMemo } from "react";
import { useWorkspace } from "../../context/WorkspaceContext";
import { ScrollArea } from "../ui/scroll-area";
import { TimelineMinimap } from "./TimelineMinimap";
import { useVisualHistory } from "../../lib/visual-history";
import { OUTLINE_MIN_PANEL_WIDTH } from "../../lib/chat-outline";
import { cn } from "../../lib/utils";
import { PressButton } from "../ui/button";
import { UserCard } from "./UserCard";
import { AssistantMessage, type AssistantTurnFooter } from "./AssistantMessage";
import { ActivityGroup } from "./ActivityGroup";
import { FileLinkContext } from "./FileLinkContext";
import { TodoBlock } from "./TodoBlock";
import { CompactionMarker } from "./CompactionMarker";
import { ApprovalCard } from "../room/ApprovalCard";
import { SummaryTurnCard } from "./SummaryTurnCard";
import { DiagnosticNotice } from "../ui/DiagnosticNotice";
import { getAgentHostId } from "../../lib/paseo/multi-host-client";
import { distanceFromBottom, nextPinned } from "../../lib/scroll-pin";
import { buildChatNodes, computeTurnFooters } from "../../lib/chat-nodes";
import {
  Sparkles,
  ArrowDown,
  AlertCircle,
  Terminal,
  FileCode,
  Search,
  Loader2,
} from "lucide-react";
import type {
  TimelineItem,
  UserMessageTimelineItem,
  ToolCallTimelineItem,
  ReasoningTimelineItem,
  AssistantMessageTimelineItem,
  TodoTimelineItem,
  CompactionTimelineItem,
  ErrorTimelineItem,
} from "../../lib/paseo/types";

interface TurnGroup {
  id: string;
  userMessage?: UserMessageTimelineItem;
  toolCalls: ToolCallTimelineItem[];
  reasonings: ReasoningTimelineItem[];
  todos: TodoTimelineItem[];
  compactions: CompactionTimelineItem[];
  errors: ErrorTimelineItem[];
  assistantMessages: AssistantMessageTimelineItem[];
  isCurrentRunningTurn: boolean;
}

export function ChatTimeline({ onSelectPrompt }: { onSelectPrompt?: (prompt: string) => void }) {
  const {
    timeline,
    isTimelineLoading,
    refreshTimeline,
    isTurnRunning,
    activeAgent,
    activeWorkspace,
    gitStatus,
    activeAgentId,
    pendingPermissions,
    respondToPermission,
    summaryMode,
    forkFromMessage,
  } = useWorkspace();

  const agentPendingPermissions = useMemo(() => {
    if (!activeAgentId) return [];
    return pendingPermissions.filter((p) => p.agentId === activeAgentId);
  }, [pendingPermissions, activeAgentId]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const [visualHistory] = useVisualHistory();
  const contentRef = useRef<HTMLDivElement>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const initialScrollDoneRef = useRef<string | null>(null);
  const prevTimelineLengthRef = useRef<number>(0);
  const isPinnedToBottomRef = useRef<boolean>(true);
  const prevIsTurnRunningRef = useRef<boolean>(isTurnRunning);

  // Track the user's choice for each thought block while it streams.
  const [userReasoningOverrides, setUserReasoningOverrides] = useState<Record<string, boolean>>({});
  const isSwitchingSessionRef = useRef(false);
  const switchSettleTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Une séquence de réflexions et d'actions = une seule ligne (comme Paseo) ; jamais deux lignes d'activité d'affilée.
  const chatNodes = useMemo(() => buildChatNodes(timeline), [timeline]);
  // Pied de tour (Paseo) : copier, forker, statistiques, durée — sous la dernière réponse de chaque tour terminé.
  const turnFooters = useMemo(() => computeTurnFooters(chatNodes, isTurnRunning), [chatNodes, isTurnRunning]);
  const canFork = Boolean(activeAgentId) && getAgentHostId(activeAgentId || "") === "local";
  const footerFor = (index: number, item: { messageId?: string }): AssistantTurnFooter | undefined => {
    const turn = turnFooters.get(index);
    if (!turn) return undefined;
    const usage = turn.isLastTurn ? activeAgent?.lastUsage : undefined;
    return {
      durationMs: turn.durationMs,
      onFork: canFork ? () => forkFromMessage(item.messageId) : undefined,
      metrics: usage
        ? {
            model: activeAgent?.model || undefined,
            inputTokens: usage.inputTokens,
            cachedInputTokens: usage.cachedInputTokens,
            outputTokens: usage.outputTokens,
            totalCostUsd: usage.totalCostUsd,
          }
        : null,
    };
  };

  // Group timeline items into conversation turns for Summary Mode
  const turnGroups = useMemo<TurnGroup[]>(() => {
    if (!summaryMode) return [];

    const groups: TurnGroup[] = [];
    let currentGroup: TurnGroup = {
      id: "group-0",
      toolCalls: [],
      reasonings: [],
      todos: [],
      compactions: [],
      errors: [],
      assistantMessages: [],
      isCurrentRunningTurn: false,
    };

    for (let i = 0; i < timeline.length; i++) {
      const item = timeline[i];
      if (!item) continue;

      if (item.type === "user_message") {
        if (
          currentGroup.userMessage ||
          currentGroup.toolCalls.length > 0 ||
          currentGroup.reasonings.length > 0 ||
          currentGroup.todos.length > 0 ||
          currentGroup.compactions.length > 0 ||
          currentGroup.errors.length > 0 ||
          currentGroup.assistantMessages.length > 0
        ) {
          groups.push(currentGroup);
        }
        currentGroup = {
          id: `turn-${i}`,
          userMessage: item,
          toolCalls: [],
          reasonings: [],
          todos: [],
          compactions: [],
          errors: [],
          assistantMessages: [],
          isCurrentRunningTurn: false,
        };
      } else {
        switch (item.type) {
          case "tool_call":
            currentGroup.toolCalls.push(item);
            break;
          case "reasoning":
            currentGroup.reasonings.push(item);
            break;
          case "todo":
            currentGroup.todos.push(item);
            break;
          case "compaction":
            currentGroup.compactions.push(item);
            break;
          case "error":
            currentGroup.errors.push(item);
            break;
          case "assistant_message":
            currentGroup.assistantMessages.push(item);
            break;
        }
      }
    }

    if (
      currentGroup.userMessage ||
      currentGroup.toolCalls.length > 0 ||
      currentGroup.reasonings.length > 0 ||
      currentGroup.todos.length > 0 ||
      currentGroup.compactions.length > 0 ||
      currentGroup.errors.length > 0 ||
      currentGroup.assistantMessages.length > 0
    ) {
      groups.push(currentGroup);
    }

    if (isTurnRunning && groups.length > 0) {
      const last = groups[groups.length - 1];
      if (last) {
        last.isCurrentRunningTurn = true;
      }
    }

    return groups;
  }, [timeline, summaryMode, isTurnRunning]);

  // Reset overrides and trigger session switch pinning when switching active agent / session
  useEffect(() => {
    isSwitchingSessionRef.current = true;
    initialScrollDoneRef.current = null;
    isPinnedToBottomRef.current = true;
  }, [activeAgentId]);

  // Observe inner content container resizes to keep bottom pinned when new tokens/content stream in
  useEffect(() => {
    const el = contentRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver(() => {
      if (isSwitchingSessionRef.current) return;

      // Only auto-scroll to bottom on resize if a turn is actively running,
      // so user clicks (like expanding tool calls or thoughts) do not jump the scroll position
      if (isPinnedToBottomRef.current && isTurnRunning && scrollRef.current) {
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      }
    });

    observer.observe(el);
    return () => observer.disconnect();
  }, [isTurnRunning]);

  // Instant scroll to bottom on initial load / session switch (no animation)
  useLayoutEffect(() => {
    if (!scrollRef.current || timeline.length === 0) return;

    const currentAgentKey = activeAgentId || "default";
    const isNewSession = initialScrollDoneRef.current !== currentAgentKey;

    if (isNewSession) {
      initialScrollDoneRef.current = currentAgentKey;
      isSwitchingSessionRef.current = true;
      isPinnedToBottomRef.current = true;
      setShowScrollBottom(false);
      if (switchSettleTimeoutRef.current) {
        clearTimeout(switchSettleTimeoutRef.current);
      }

      // Immediately pin to bottom before paint
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      prevTimelineLengthRef.current = timeline.length;

      // Keep pinned to bottom on consecutive animation frames as markdown & syntax highlighters expand
      const frame1 = requestAnimationFrame(() => {
        if (scrollRef.current) {
          scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
        const frame2 = requestAnimationFrame(() => {
          if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
          }
        });
      });

      switchSettleTimeoutRef.current = setTimeout(() => {
        isSwitchingSessionRef.current = false;
      }, 250);

      return () => {
        cancelAnimationFrame(frame1);
      };
    }

    // If still in the session switch settlement window, keep pinned instantly without animation
    if (isSwitchingSessionRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      prevTimelineLengthRef.current = timeline.length;
      return;
    }

    const wasRunning = prevIsTurnRunningRef.current;
    prevIsTurnRunningRef.current = isTurnRunning;
    const isTurnCompleted = wasRunning && !isTurnRunning;

    const lastItem = timeline[timeline.length - 1];
    if (lastItem?.type === "user_message" || agentPendingPermissions.length > 0) {
      isPinnedToBottomRef.current = true;
    }

    // If user is pinned to bottom OR a turn has just completed:
    if (isPinnedToBottomRef.current || isTurnCompleted) {
      if (isTurnCompleted) {
        isPinnedToBottomRef.current = true;
      }

      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;

      // Consecutive frame settling to ensure code blocks and syntax-highlighted blocks are fully scrolled
      const frame1 = requestAnimationFrame(() => {
        if (scrollRef.current && isPinnedToBottomRef.current) {
          scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
        const frame2 = requestAnimationFrame(() => {
          if (scrollRef.current && isPinnedToBottomRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
          }
        });
      });

      return () => {
        cancelAnimationFrame(frame1);
      };
    }

    prevTimelineLengthRef.current = timeline.length;
  }, [timeline, activeAgentId, isTurnRunning, agentPendingPermissions.length]);

  const lastScrollTopRef = useRef(0);
  const handleScroll = () => {
    if (!scrollRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
    const sample = { scrollTop, scrollHeight, clientHeight };
    setShowScrollBottom(distanceFromBottom(sample) > 100);
    isPinnedToBottomRef.current = nextPinned(isPinnedToBottomRef.current, lastScrollTopRef.current, sample);
    lastScrollTopRef.current = scrollTop;
  };

  // Intention de remonter (molette ou clavier) : on relâche le collage tout de suite, sans attendre que la distance
  // dépasse un seuil, pour ne jamais « lutter » contre l'utilisateur pendant que la réponse s'écrit.
  useEffect(() => {
    const viewport = scrollRef.current;
    if (!viewport) return;
    const onWheel = (event: WheelEvent) => { if (event.deltaY < 0) isPinnedToBottomRef.current = false; };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowUp" || event.key === "PageUp" || event.key === "Home") isPinnedToBottomRef.current = false;
    };
    viewport.addEventListener("wheel", onWheel, { passive: true });
    viewport.addEventListener("keydown", onKeyDown);
    return () => {
      viewport.removeEventListener("wheel", onWheel);
      viewport.removeEventListener("keydown", onKeyDown);
    };
  }, [activeAgentId]);

  const scrollToBottomSmooth = () => {
    isPinnedToBottomRef.current = true;
    setShowScrollBottom(false);
    if (scrollRef.current) {
      scrollRef.current.scrollTo({
        top: scrollRef.current.scrollHeight,
        behavior: "smooth",
      });
    }
  };

  const samplePrompts = [
    { label: "Analyser la structure du projet", icon: <Search className="w-3.5 h-3.5" />, prompt: "Explore le code et explique l'architecture principale et l'organisation des dossiers." },
    { label: "Lancer les tests et examiner les échecs", icon: <Terminal className="w-3.5 h-3.5" />, prompt: "Lance la suite de tests et résume les échecs avec des corrections proposées." },
    ...(gitStatus?.isGitRepo ? [{ label: "Relire les derniers changements Git", icon: <FileCode className="w-3.5 h-3.5" />, prompt: "Inspecte l'état git, les derniers commits et résume les modifications en cours." }] : []),
  ];

  // Chat outline (Paseo) : seulement si le panneau est assez large, et la conversation se décale pour lui laisser la place.
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelWide, setPanelWide] = useState(true);
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || typeof ResizeObserver === "undefined") return;
    const update = (width: number) => { if (width > 0) setPanelWide(width >= OUTLINE_MIN_PANEL_WIDTH); };
    update(panel.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => update(entries[entries.length - 1]?.contentRect.width ?? 0));
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);
  const showOutline = visualHistory && panelWide;

  // Chemins cités par l'agent : cliquables seulement pour une session de ce Mac (son cwd y existe).
  const fileLinkCwd = activeAgentId && getAgentHostId(activeAgentId) === "local" ? activeAgent?.cwd || activeWorkspace?.path || null : null;

  return (
    <FileLinkContext.Provider value={{ cwd: fileLinkCwd }}>
    <div ref={panelRef} className="relative flex-1 min-h-0 overflow-hidden flex flex-col">
      {/* Scrollable Container with Shadcn ScrollArea */}
      {showOutline && <TimelineMinimap viewportRef={scrollRef} contentRef={contentRef} revision={`${activeAgentId}:${timeline.length}:${summaryMode}`} onJump={() => { isPinnedToBottomRef.current = false; }} />}
      <ScrollArea
        type="auto"
        hideScrollbar
        viewportRef={scrollRef}
        onScroll={handleScroll}
        className="flex-1 min-h-0 w-full"
        viewportClassName={cn("px-4 sm:px-6 md:px-10 py-6 sm:py-10", showOutline && "md:pl-[84px]")}
      >
        <div ref={contentRef} className="space-y-5 max-w-3xl w-full mx-auto min-w-0">
          {isTimelineLoading && timeline.length === 0 ? (
            <div className="flex items-center justify-center h-64 text-muted-foreground gap-2">
              <Loader2 className="w-5 h-5 animate-spin text-primary" />
              <span className="text-xs">Chargement de l'historique…</span>
            </div>
          ) : timeline.length === 0 ? (
            /* Empty State */
            <div className="flex flex-col justify-center min-h-[48vh] max-w-lg mx-auto select-none">
              <div className="mb-8">
                <h2 className="text-lg font-medium tracking-tight text-foreground">
                  Sur quoi veux-tu avancer ?
                </h2>
                <p className="mt-2 text-[13px] leading-6 text-muted-foreground">
                  {activeWorkspace?.path?.split("/").filter(Boolean).at(-1) || activeWorkspace?.name || "Espace actuel"} · pose une question, modifie du code ou relis un diff.
                </p>
              </div>

              <div className="border-t border-border/60">
                {samplePrompts.map((item, idx) => (
                  <PressButton
                    key={idx}
                    onPress={() => onSelectPrompt?.(item.prompt)}
                    className="group flex w-full items-center gap-3 border-b border-border/60 py-3 text-left text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  >
                    <span className="shrink-0 text-muted-foreground/70">{item.icon}</span>
                    <span className="min-w-0 flex-1 text-[13px]">{item.label}</span>
                    <span className="shrink-0 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5">→</span>
                  </PressButton>
                ))}
              </div>
            </div>
          ) : summaryMode ? (
            /* Summary Mode: Grouped turns */
            turnGroups.map((group) => {
              const hasActivity =
                group.toolCalls.length > 0 ||
                group.reasonings.length > 0 ||
                group.todos.length > 0;
              return (
                <div key={group.id} className="space-y-2">
                  {/* User Card */}
                  {group.userMessage && <UserCard item={group.userMessage} />}

                  {/* Compactions */}
                  {group.compactions.map((compaction, cIdx) => (
                    <CompactionMarker key={`comp-${cIdx}`} item={compaction} />
                  ))}

                  {/* Summary Card or Direct Assistant Message */}
                  {hasActivity ? (
                    <SummaryTurnCard
                      toolCalls={group.toolCalls}
                      reasonings={group.reasonings}
                      todos={group.todos}
                      assistantMessage={group.assistantMessages[0]}
                      assistantFooter={group.assistantMessages[0] ? footerFor(timeline.indexOf(group.assistantMessages[0]), group.assistantMessages[0]) : undefined}
                      isCurrentRunningTurn={group.isCurrentRunningTurn}
                      activeAgentCwd={activeAgent?.cwd}
                    />
                  ) : (
                    group.assistantMessages.map((msg, mIdx) => {
                      const index = timeline.indexOf(msg);
                      return <AssistantMessage key={`msg-${mIdx}`} item={msg} footer={index >= 0 ? footerFor(index, msg) : undefined} />;
                    })
                  )}

                  {/* Additional assistant messages if more than one in turn */}
                  {hasActivity &&
                    group.assistantMessages.slice(1).map((msg, mIdx) => (
                      <AssistantMessage key={`extra-msg-${mIdx}`} item={msg} footer={footerFor(timeline.indexOf(msg), msg)} />
                    ))}

                  {/* In-flight indicator if no activity and running */}
                  {!hasActivity &&
                    group.isCurrentRunningTurn &&
                    group.assistantMessages.length === 0 && (
                      <div className="flex items-center gap-2 py-1 text-xs text-muted-foreground select-none">
                        <Loader2 className="w-3 h-3 animate-spin text-amber-500/80 shrink-0" />
                        <span>L'agent travaille…</span>
                      </div>
                    )}

                  {/* Errors */}
                  {group.errors.map((err, eIdx) => (
                    <div
                      key={`err-${eIdx}`}
                      className="my-3 p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center gap-2 font-mono"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{err.message}</span>
                    </div>
                  ))}
                </div>
              );
            })
          ) : (
            /* Timeline items */
            chatNodes.map((node) => {
              if (node.kind === "activity") {
                // Replié par défaut ; un nouveau raisonnement en streaming ne doit pas défaire le choix de l'utilisateur.
                const activityKey = `${activeAgentId || "session"}:activity:${node.firstIndex}`;
                const isExpanded = userReasoningOverrides[activityKey] ?? false;
                return (
                  <ActivityGroup
                    key={`activity-${node.firstIndex}`}
                    entries={node.entries}
                    expanded={isExpanded}
                    onToggle={() => setUserReasoningOverrides((prev) => ({ ...prev, [activityKey]: !isExpanded }))}
                  />
                );
              }
              const { item, index } = node;
              switch (item.type) {
                case "user_message":
                  return <UserCard key={index} item={item} />;
                case "assistant_message":
                  return <AssistantMessage key={index} item={item} footer={footerFor(index, item)} />;
                case "todo":
                  return <TodoBlock key={index} item={item} />;
                case "compaction":
                  return <CompactionMarker key={index} item={item} />;
                case "error":
                  // Échec de chargement de l'historique : cause réelle (démon, hôte, provider) plutôt que message brut.
                  if (item.message.startsWith("Impossible de charger l’historique") || item.message.startsWith("L’hôte Paseo de cette session")) {
                    return (
                      <div key={index} className="my-3 space-y-2">
                        <DiagnosticNotice error={item.message} hostId={activeAgentId ? getAgentHostId(activeAgentId) : undefined} providerId={activeAgent?.provider} />
                        {timeline.length === 1 && (
                          <PressButton onPress={() => void refreshTimeline(activeAgentId || undefined)} className="rounded-lg border border-border px-2 py-1 text-xs hover:bg-muted">
                            Réessayer
                          </PressButton>
                        )}
                      </div>
                    );
                  }
                  return (
                    <div
                      key={index}
                      className="my-3 p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs flex flex-wrap items-center gap-2 font-mono"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{item.message}</span>
                      {timeline.length === 1 && item.message.startsWith("Impossible de charger l’historique") && (
                        <PressButton
                          onPress={() => void refreshTimeline(activeAgentId || undefined)}
                          className="ml-auto rounded-lg border border-destructive/30 px-2 py-1 text-xs font-sans hover:bg-destructive/10"
                        >
                          Réessayer
                        </PressButton>
                      )}
                    </div>
                  );
                default:
                  return null;
              }
            })
          )}

          {/* Pending Permission Requests / Question Prompts */}
          {agentPendingPermissions.map((permission) => (
            <ApprovalCard
              key={permission.key}
              permission={permission}
              onRespond={(response) =>
                respondToPermission(permission.agentId, permission.request.id, response)
              }
            />
          ))}
        </div>
      </ScrollArea>

      {/* Scroll to bottom button */}
      {showScrollBottom && (
        <PressButton
          onPress={scrollToBottomSmooth}
          className="absolute bottom-3 right-4 sm:bottom-4 sm:right-8 p-2 rounded-full bg-primary text-primary-foreground shadow-lg hover:bg-primary/90 cursor-pointer transition-all z-20"
          title="Aller en bas"
        >
          <ArrowDown className="w-4 h-4" />
        </PressButton>
      )}
    </div>
    </FileLinkContext.Provider>
  );
}
