// Ouvrir une fenêtre de l'app depuis n'importe où (guide de démarrage, aide…) sans faire remonter de props.

export type SettingsSection = "hosts" | "models" | "agents" | "security" | "interface";

const GUIDE = "getaroom:open-guide";
const REGISTER_PROJECT = "getaroom:open-register-project";
const SETTINGS = "getaroom:open-settings";

export const openGuide = () => window.dispatchEvent(new Event(GUIDE));
export const openRegisterProject = () => window.dispatchEvent(new Event(REGISTER_PROJECT));
export const openSettings = (section?: SettingsSection) =>
  window.dispatchEvent(new CustomEvent<SettingsSection | undefined>(SETTINGS, { detail: section }));

function listen(name: string, handler: (event: Event) => void): () => void {
  window.addEventListener(name, handler);
  return () => window.removeEventListener(name, handler);
}

export const onOpenGuide = (handler: () => void) => listen(GUIDE, handler);
export const onOpenRegisterProject = (handler: () => void) => listen(REGISTER_PROJECT, handler);
export const onOpenSettings = (handler: (section?: SettingsSection) => void) =>
  listen(SETTINGS, (event) => handler((event as CustomEvent<SettingsSection | undefined>).detail));

/** Page d'aide Paseo d'un fournisseur d'IA (installation, connexion), quand elle existe. */
export function providerHelpUrl(providerId: string): string | null {
  const slug: Record<string, string> = {
    claude: "claude-code",
    codex: "codex",
    opencode: "opencode",
    copilot: "github-copilot",
    pi: "pi",
    omp: "omp",
  };
  const page = slug[providerId.toLowerCase()];
  return page ? `https://paseo.sh/docs/supported-providers/${page}` : null;
}
