// Quelle IA pour quelle session : libellé court (fournisseur · modèle) pour la sidebar. Fonction pure, testée.

const PROVIDER_LABELS: Record<string, string> = {
  claude: "Claude",
  codex: "Codex",
  opencode: "OpenCode",
  gemini: "Gemini",
  copilot: "Copilot",
  cursor: "Cursor",
  plexus: "Plexus",
  hermes: "Hermes",
};

export function providerLabel(provider?: string | null): string {
  const key = (provider || "").trim().toLocaleLowerCase();
  if (!key) return "";
  return PROVIDER_LABELS[key] ?? key.charAt(0).toLocaleUpperCase() + key.slice(1);
}

/** « claude-opus-5-5 » → « Opus 5.5 » ; « anthropic/claude-sonnet-4-5-20250929 » → « Sonnet 4.5 ». */
export function shortModelName(model?: string | null): string {
  let name = (model || "").trim();
  if (!name) return "";
  name = name.slice(name.lastIndexOf("/") + 1); // préfixe « fournisseur/ »
  name = name.replace(/^claude-/i, "").replace(/[-_]\d{8}$/, ""); // préfixe de famille, suffixe de date
  name = name.replace(/(\d)-(?=\d)/g, "$1.").replace(/[-_]+/g, " ").trim();
  return name ? name.charAt(0).toLocaleUpperCase() + name.slice(1) : "";
}

export function describeSessionAi(provider?: string | null, model?: string | null): { label: string; title: string } {
  const providerName = providerLabel(provider);
  const modelName = shortModelName(model);
  const label = [providerName, modelName].filter(Boolean).join(" · ");
  const title = model ? `${providerName || "IA"} : ${model}` : providerName;
  return { label, title };
}
