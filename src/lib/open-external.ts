// Ouverture hors de l'interface : liens web dans le navigateur, chemins dans le Finder / l'app par défaut.
// Dans l'app (Tauri), via les commandes Rust open_external_url / open_local_path ; dans un navigateur, window.open.
import { isTauriWindow } from "./useWindowDragRegion";

async function invoke(command: string, args: Record<string, unknown>): Promise<void> {
  const { invoke: tauriInvoke } = await import("@tauri-apps/api/core");
  await tauriInvoke(command, args);
}

export function isWebUrl(href?: string | null): href is string {
  return Boolean(href && /^(https?:|mailto:)/i.test(href.trim()));
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!isWebUrl(url)) return;
  if (isTauriWindow()) {
    try {
      await invoke("open_external_url", { url });
      return;
    } catch {
      // Repli : la fenêtre principale intercepte window.open (on_new_window) et ouvre le navigateur.
    }
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

/** `true` si le chemin a pu être ouvert. Hors de l'app, un chemin local n'est pas ouvrable. */
export async function openLocalPath(path: string): Promise<boolean> {
  if (!isTauriWindow()) return false;
  try {
    await invoke("open_local_path", { path });
    return true;
  } catch {
    return false;
  }
}
