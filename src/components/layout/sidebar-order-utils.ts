import type { AgentSnapshot, ProjectItem, WorkspaceItem } from "../../lib/paseo/types";

/**
 * Returns a stable unique key for identifying and ordering a project.
 */
export function getProjectKey(project: Pick<ProjectItem, "id" | "rootPath" | "name">): string {
  return project.id || project.rootPath || project.name || "";
}

/**
 * Safely parses stored project order array from localStorage.
 */
export function parseStoredProjectOrder(saved: string | null): string[] {
  if (!saved) return [];
  try {
    const parsed = JSON.parse(saved);
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (item): item is string => typeof item === "string" && Boolean(item.trim()),
      );
    }
  } catch {}
  return [];
}

/**
 * Sorts an array of items with a `project` property based on a saved array of project keys.
 * Items present in `savedOrder` are placed first in their specified order.
 * Items not in `savedOrder` are appended afterwards, preserving their relative order.
 */
export function sortProjectsByOrder<T extends { project: ProjectItem }>(
  items: T[],
  savedOrder: string[],
): T[] {
  if (!items || items.length <= 1 || !savedOrder || savedOrder.length === 0) {
    return items;
  }

  const orderMap = new Map<string, number>();
  savedOrder.forEach((key, index) => {
    orderMap.set(key, index);
  });

  return [...items].sort((a, b) => {
    const keyA = getProjectKey(a.project);
    const keyB = getProjectKey(b.project);
    const indexA = orderMap.get(keyA);
    const indexB = orderMap.get(keyB);

    if (indexA !== undefined && indexB !== undefined) {
      return indexA - indexB;
    }
    if (indexA !== undefined) {
      return -1;
    }
    if (indexB !== undefined) {
      return 1;
    }
    return 0;
  });
}

/**
 * Reorders a list of project keys by moving sourceKey relative to targetKey.
 */
export function reorderProjectKeys(
  currentKeys: string[],
  sourceKey: string,
  targetKey: string,
  position: "above" | "below",
): string[] {
  if (!sourceKey || !targetKey || sourceKey === targetKey) {
    return currentKeys;
  }

  const listWithoutSource = currentKeys.filter((k) => k !== sourceKey);
  const targetIndex = listWithoutSource.indexOf(targetKey);

  if (targetIndex === -1) {
    return [...listWithoutSource, sourceKey];
  }

  const insertIndex = position === "above" ? targetIndex : targetIndex + 1;
  const result = [...listWithoutSource];
  result.splice(insertIndex, 0, sourceKey);
  return result;
}

/**
 * Returns the most recently active sessions up to `limit` (defaults to 3).
 * Evaluates `updatedAt` first, falling back to `createdAt`.
 */
export function getRecentSessions(agents: AgentSnapshot[], limit = 3): AgentSnapshot[] {
  if (!agents || !Array.isArray(agents)) return [];

  return [...agents]
    .sort((a, b) => {
      const timeA = a.updatedAt || a.createdAt;
      const timeB = b.updatedAt || b.createdAt;
      const msA = timeA ? Date.parse(timeA) : 0;
      const msB = timeB ? Date.parse(timeB) : 0;
      const safeA = Number.isNaN(msA) ? 0 : msA;
      const safeB = Number.isNaN(msB) ? 0 : msB;

      if (safeA !== safeB) {
        return safeB - safeA; // Descending (most recent first)
      }
      return (b.id || "").localeCompare(a.id || "");
    })
    .slice(0, limit);
}

/**
 * Derives a human-readable context badge/label (e.g. project name or project · branch)
 * for a session to disambiguate it in the 'Recent' list.
 */
export function getSessionContextLabel(
  session: AgentSnapshot,
  workspaces: WorkspaceItem[],
  projects: ProjectItem[],
): string {
  const ws = workspaces.find((w) => w.id === session.workspaceId);
  let projectName = "";
  let branchName = "";

  if (ws) {
    const proj = projects.find(
      (p) =>
        p.id === ws.projectId ||
        (p.projectKey && p.projectKey === ws.projectId) ||
        (p.rootPath && ws.path === p.rootPath),
    );
    projectName = proj?.name || ws.name || "";
    if (ws.workspaceKind === "worktree") {
      branchName = ws.branch || ws.worktreeSlug || ws.name || "";
    }
  } else if (session.project) {
    projectName = session.project.projectName || "";
  }

  if (projectName && branchName && projectName !== branchName) {
    return `${projectName} · ${branchName}`;
  }
  return projectName || branchName || "";
}

/**
 * Sessions d'un projet hors worktrees. Paseo crée un workspace `local_checkout` par « Nouvel espace de travail »
 * (plusieurs workspaces pour le même dossier) : toutes leurs sessions appartiennent au projet, pas seulement
 * celles du premier workspace.
 */
export function collectDirectSessions<T extends { workspaceId?: string }>(
  agents: readonly T[],
  directWorkspaces: ReadonlyArray<{ id: string }>,
): T[] {
  const ids = new Set(directWorkspaces.map((workspace) => workspace.id));
  return ids.size === 0 ? [] : agents.filter((agent) => agent.workspaceId !== undefined && ids.has(agent.workspaceId));
}

interface ActivitySession {
  status?: string;
  requiresAttention?: boolean;
  attentionReason?: string | null;
  updatedAt?: string | number;
  createdAt?: string | number;
}

function sessionTime(session: ActivitySession): number {
  const value = session.updatedAt ?? session.createdAt;
  const time = typeof value === "number" ? value : value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : 0;
}

/** En cours : un agent travaille ou attend une validation. */
function isSessionActive(session: ActivitySession): boolean {
  return session.status === "running" || (Boolean(session.requiresAttention) && session.attentionReason === "permission");
}

/**
 * Projets en cours d'abord, puis par dernière activité (session la plus récente). Les projets sans aucune session
 * gardent leur ordre manuel (glisser-déposer) à la fin. Tri stable.
 */
export function sortProjectsByActivity<T extends { directSessions: ActivitySession[]; worktrees: Array<{ sessions: ActivitySession[] }> }>(
  items: T[],
): T[] {
  const scored = items.map((item, index) => {
    const sessions = [...item.directSessions, ...item.worktrees.flatMap((worktree) => worktree.sessions)];
    return {
      item,
      index,
      active: sessions.some(isSessionActive),
      last: sessions.reduce((max, session) => Math.max(max, sessionTime(session)), 0),
    };
  });
  return scored
    .sort((a, b) => Number(b.active) - Number(a.active) || b.last - a.last || a.index - b.index)
    .map((entry) => entry.item);
}
