// Pièces jointes du composer : les images restent des images (vision) ; tout le reste (zip, csv, pdf…) est envoyé au
// démon comme fichier, comme dans Paseo. Fonctions pures, testées.

export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

const VISION_IMAGE = /^image\/(png|jpe?g|webp|gif)$/i;
const VISION_IMAGE_NAME = /\.(png|jpe?g|webp|gif)$/i;

/** Image envoyable au modèle (vision) ; les autres images (svg, heic…) partent comme fichiers. */
export function isVisionImage(file: { name: string; type: string }): boolean {
  return VISION_IMAGE.test(file.type) || (!file.type && VISION_IMAGE_NAME.test(file.name));
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0).replace(".", ",")} Mo`;
}

export type FileKind = "archive" | "table" | "document" | "code" | "other";

export function fileKind(name: string): FileKind {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (["zip", "tar", "gz", "tgz", "bz2", "xz", "7z", "rar"].includes(ext)) return "archive";
  if (["csv", "tsv", "xls", "xlsx", "ods", "numbers", "parquet"].includes(ext)) return "table";
  if (["pdf", "doc", "docx", "txt", "md", "rtf", "pages", "odt", "pptx", "key"].includes(ext)) return "document";
  if (["json", "yaml", "yml", "xml", "js", "ts", "tsx", "py", "rb", "go", "rs", "sql", "php", "phtml", "inc", "html", "css", "sh", "log"].includes(ext)) return "code";
  return "other";
}

/** Texte envoyé quand l'utilisateur n'a rien écrit : l'agent sait qu'il doit regarder les pièces jointes. */
export function defaultPromptForFiles(fileNames: string[]): string {
  return fileNames.length === 1 ? `Voici le fichier joint : ${fileNames[0]}` : `Voici les fichiers joints : ${fileNames.join(", ")}`;
}
