// Chemins cités par l'agent (« src/app.ts:12 », `~/Dev/x`, `/etc/hosts`) : rendus cliquables comme dans Paseo.
// Fonctions pures, testées.

export interface FileReference {
  path: string;
  line?: number;
  column?: number;
}

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Reconnaît un chemin de fichier ou de dossier dans un texte court (code inline, lien relatif).
 * Exige un séparateur « / » ou un nom de fichier avec extension, pour ne pas transformer `npm` ou `true` en lien.
 */
export function parseFileReference(raw: string): FileReference | null {
  let text = raw.trim();
  if (!text || text.length > 400 || /\s/.test(text)) return null;
  if (SCHEME.test(text) && !text.toLowerCase().startsWith("file://")) return null; // URL, ou « C: » improbable sur macOS
  if (text.toLowerCase().startsWith("file://")) text = decodeURIComponent(text.slice("file://".length));
  if (/[<>"'`|*?{}$;]/.test(text) || text.startsWith("-") || text.startsWith("@")) return null;

  let line: number | undefined;
  let column: number | undefined;
  const position = text.match(/^(.*?):(\d+)(?::(\d+))?$/) ?? text.match(/^(.*?)#L(\d+)(?:C(\d+))?$/);
  if (position) {
    text = position[1]!;
    line = Number(position[2]);
    column = position[3] ? Number(position[3]) : undefined;
  }

  const hasSeparator = text.includes("/");
  const looksLikeFile = /^[\w.-]+\.[a-z0-9]{1,8}$/i.test(text) && !/^\d+(\.\d+)+$/.test(text); // « 0.1.21 » n'est pas un fichier
  if (!hasSeparator && !looksLikeFile) return null;
  if (hasSeparator && !/^(\/|~\/|\.{1,2}\/|[\w@.-])/.test(text)) return null;
  if (/\/\//.test(text)) return null;

  return { path: text, ...(line ? { line } : {}), ...(column ? { column } : {}) };
}

/** Chemin absolu à partir du dossier de la session (cwd) et du dossier personnel. `null` si impossible. */
export function resolveFilePath(path: string, cwd?: string | null, home?: string | null): string | null {
  if (path.startsWith("/")) return normalize(path);
  if (path.startsWith("~/")) return home ? normalize(`${home.replace(/\/$/, "")}/${path.slice(2)}`) : null;
  if (!cwd || !cwd.startsWith("/")) return null;
  return normalize(`${cwd.replace(/\/$/, "")}/${path}`);
}

function normalize(path: string): string {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return `/${out.join("/")}`;
}

/** Dossier personnel déduit d'un cwd macOS (/Users/<nom>/…), pour résoudre « ~/ ». */
export function homeFromCwd(cwd?: string | null): string | null {
  const match = cwd?.match(/^(\/Users\/[^/]+)/);
  return match ? match[1]! : null;
}
