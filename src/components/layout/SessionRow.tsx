import React, { memo, useEffect, useRef, useState } from "react";
import * as ContextMenu from "@radix-ui/react-context-menu";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Archive, Bot, CheckCheck, Copy, FolderOpen, GitBranch, MoreHorizontal, Network, Pencil, Server } from "lucide-react";
import type { AgentSnapshot } from "../../lib/paseo/types";
import type { SessionVisual } from "../../lib/session-visual";
import { describeSessionAi } from "../../lib/session-ai";
import { openLocalPath } from "../../lib/open-external";
import { isTauriWindow } from "../../lib/useWindowDragRegion";
import { SessionStatusIcon } from "../ui/SessionStatusIcon";
import { PressTarget } from "../ui/button";
import { cn } from "../../lib/utils";

export function formatElapsed(timestamp?: string | number): string {
  if (!timestamp) return "";
  const timeMs = typeof timestamp === "string" ? new Date(timestamp).getTime() : timestamp;
  if (isNaN(timeMs)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - timeMs) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d`;
}

export interface SessionRowActions {
  onSelect: (sessionId: string, workspaceId: string) => void;
  onRename: (sessionId: string, title: string) => Promise<void>;
  onArchive: (sessionId: string) => Promise<void>;
  onMarkRead: (sessionId: string) => void;
}

interface SessionRowProps extends SessionRowActions {
  session: AgentSnapshot;
  branch: string;
  workspaceId: string;
  isActive: boolean;
  visual: SessionVisual;
  isDelegated: boolean;
  childCount: number;
  remoteHostName?: string;
  /** Change chaque minute : rafraîchit « 3m » sans redessiner la ligne à chaque jeton reçu. */
  minuteTick: number;
}

interface MenuEntry {
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
  destructive?: boolean;
  separatorBefore?: boolean;
}

const MENU_CONTENT =
  "z-50 min-w-52 overflow-hidden rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95";
const MENU_ITEM =
  "flex min-h-8 cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] outline-none data-[highlighted]:bg-accent";
const MENU_SEPARATOR = "my-1 h-px bg-border";

function copy(text: string) {
  void navigator.clipboard?.writeText(text).catch(() => {});
}

/**
 * Ligne de session de la sidebar (comme Paseo) : titre + état, branche · IA, temps écoulé ; menu au clic droit et
 * bouton ⋯ au survol (renommer, marquer comme lu, copier chemin / branche, ouvrir dans le Finder, archiver).
 * Mémoïsée : elle ne se redessine que si SA session change, pas à chaque jeton d'une autre session.
 */
export const SessionRow = memo(function SessionRow({
  session,
  branch,
  workspaceId,
  isActive,
  visual,
  isDelegated,
  childCount,
  remoteHostName,
  onSelect,
  onRename,
  onArchive,
  onMarkRead,
}: SessionRowProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const title = session.title || "Session sans titre";
  const ai = describeSessionAi(session.provider, session.model);
  const elapsed = formatElapsed(session.updatedAt || session.createdAt);
  const serverLabel = remoteHostName ? `Serveur : ${remoteHostName}` : undefined;
  const canOpenFolder = !remoteHostName && Boolean(session.cwd) && isTauriWindow();

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const startRename = () => {
    setDraft(session.title || "");
    setEditing(true);
  };
  const commitRename = async () => {
    const next = draft.trim();
    setEditing(false);
    if (next && next !== session.title) await onRename(session.id, next).catch(() => {});
  };

  const entries: MenuEntry[] = [
    { key: "rename", label: "Renommer", icon: Pencil, onSelect: startRename },
    ...(visual === "finished" || visual === "failed"
      ? [{ key: "read", label: "Marquer comme lu", icon: CheckCheck, onSelect: () => onMarkRead(session.id) }]
      : []),
    ...(session.cwd
      ? [{ key: "path", label: "Copier le chemin", icon: Copy, onSelect: () => copy(session.cwd!), separatorBefore: true }]
      : []),
    ...(branch ? [{ key: "branch", label: "Copier le nom de branche", icon: GitBranch, onSelect: () => copy(branch), separatorBefore: !session.cwd }] : []),
    ...(canOpenFolder ? [{ key: "finder", label: "Ouvrir dans le Finder", icon: FolderOpen, onSelect: () => void openLocalPath(session.cwd!) }] : []),
    { key: "archive", label: "Archiver", icon: Archive, onSelect: () => void onArchive(session.id), destructive: true, separatorBefore: true },
  ];

  const renderItems = (Item: typeof ContextMenu.Item | typeof DropdownMenu.Item, Separator: typeof ContextMenu.Separator | typeof DropdownMenu.Separator) =>
    entries.map((entry) => (
      <React.Fragment key={entry.key}>
        {entry.separatorBefore && <Separator className={MENU_SEPARATOR} />}
        <Item onSelect={entry.onSelect} className={cn(MENU_ITEM, entry.destructive && "text-destructive data-[highlighted]:bg-destructive/10")}>
          <entry.icon className="h-3.5 w-3.5 shrink-0 opacity-80" />
          {entry.label}
        </Item>
      </React.Fragment>
    ));

  if (editing) {
    return (
      <div className="flex min-h-[3.25rem] items-center rounded-lg bg-muted/70 pl-4 pr-2 py-1.5">
        <input
          ref={inputRef}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") { event.preventDefault(); void commitRename(); }
            else if (event.key === "Escape") setEditing(false);
          }}
          onBlur={() => void commitRename()}
          aria-label="Nouveau titre de la session"
          className="min-w-0 flex-1 rounded border border-border bg-background px-1.5 py-1 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
        />
      </div>
    );
  }

  return (
    <ContextMenu.Root onOpenChange={setMenuOpen}>
      <ContextMenu.Trigger asChild>
        <div className="group/session relative">
          <PressTarget
            onPress={() => onSelect(session.id, workspaceId)}
            className={cn(
              "flex min-h-[3.25rem] items-center justify-between gap-2 rounded-lg pl-4 pr-3 py-1.5 text-sm text-foreground cursor-pointer transition-colors duration-75 touch-manipulation active:bg-muted/80",
              isActive ? "bg-muted/70" : menuOpen ? "bg-muted/50" : "hover:bg-muted/40",
            )}
          >
            <div className="flex min-w-0 flex-col gap-0.5">
              <div className="flex min-w-0 items-center gap-2 text-sm font-normal">
                <SessionStatusIcon
                  state={visual}
                  className="h-4 w-4 [&>span]:size-1.5"
                  idle={
                    <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center">
                      <span className="size-1.5 rounded-full bg-[var(--foreground-extra-muted)]" />
                    </span>
                  }
                />
                {isDelegated && (
                  <span role="img" aria-label="Sous-agent" title="Sous-agent" className="shrink-0 text-muted-foreground">
                    <Bot aria-hidden="true" className="size-3 pointer-events-none" />
                  </span>
                )}
                <span className="truncate">{title}</span>
                {childCount > 0 && (
                  <span
                    role="img"
                    aria-label={`${childCount} sous-agent${childCount > 1 ? "s" : ""} en cours`}
                    title={`${childCount} sous-agent${childCount > 1 ? "s" : ""} en cours`}
                    className="flex shrink-0 items-center gap-0.5 text-muted-foreground"
                  >
                    <Network aria-hidden="true" className="size-3 pointer-events-none" />
                    {childCount > 1 && <span className="font-mono text-[9px]">{childCount}</span>}
                  </span>
                )}
                {serverLabel && (
                  <span role="img" aria-label={serverLabel} title={serverLabel} className="shrink-0 text-muted-foreground">
                    <Server aria-hidden="true" className="size-3 pointer-events-none" />
                  </span>
                )}
              </div>
              <div className="flex min-w-0 items-center gap-1 pl-6 text-xs text-muted-foreground">
                <GitBranch aria-hidden="true" className="size-3 shrink-0 pointer-events-none" />
                <span className="max-w-[45%] shrink-0 truncate">{branch}</span>
                {ai.label && <span className="min-w-0 truncate" title={ai.title}>· {ai.label}</span>}
              </div>
            </div>
            {elapsed && (
              <span className="ml-1 shrink-0 self-start pt-0.5 text-xs leading-5 text-[var(--foreground-extra-muted)] transition-opacity group-hover/session:opacity-0">
                {elapsed}
              </span>
            )}
          </PressTarget>
          {/* Bouton ⋯ au survol (comme Paseo), à la place du temps écoulé : même menu que le clic droit. */}
          <DropdownMenu.Root onOpenChange={setMenuOpen}>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                aria-label={`Actions pour ${title}`}
                title="Actions"
                className={cn(
                  "absolute right-2 top-1.5 flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-opacity hover:bg-accent hover:text-foreground cursor-pointer",
                  menuOpen ? "opacity-100" : "opacity-0 focus-visible:opacity-100 group-hover/session:opacity-100",
                )}
              >
                <MoreHorizontal className="h-4 w-4 pointer-events-none" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="end" sideOffset={4} className={MENU_CONTENT}>
                {renderItems(DropdownMenu.Item, DropdownMenu.Separator)}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className={MENU_CONTENT}>{renderItems(ContextMenu.Item, ContextMenu.Separator)}</ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}, (prev, next) => {
  const a = prev.session;
  const b = next.session;
  return a.id === b.id && a.title === b.title && a.status === b.status && a.requiresAttention === b.requiresAttention
    && a.attentionReason === b.attentionReason && a.updatedAt === b.updatedAt && a.createdAt === b.createdAt
    && a.provider === b.provider && a.model === b.model && a.cwd === b.cwd && a.hostId === b.hostId
    && prev.branch === next.branch && prev.workspaceId === next.workspaceId && prev.isActive === next.isActive
    && prev.visual === next.visual && prev.isDelegated === next.isDelegated && prev.childCount === next.childCount
    && prev.remoteHostName === next.remoteHostName && prev.minuteTick === next.minuteTick
    && prev.onSelect === next.onSelect && prev.onRename === next.onRename && prev.onArchive === next.onArchive
    && prev.onMarkRead === next.onMarkRead;
});
