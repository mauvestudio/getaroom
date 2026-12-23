import { additionalModels, brands } from "../config/catalog.json";

export function catalogExtras(provider: string, models: { id: string }[]) {
  return additionalModels.filter(item => item.provider === provider && !models.some(m => m.id === item.id));
}

const tones: Record<string, string> = {
  Anthropic: "bg-brand-anthropic/10 text-brand-anthropic",
  OpenAI: "bg-brand-openai/10 text-brand-openai",
  Google: "bg-brand-google/10 text-brand-google",
  OpenCode: "bg-brand-opencode/10 text-brand-opencode",
  DeepSeek: "bg-brand-deepseek/10 text-brand-deepseek",
  Kimi: "bg-brand-kimi/10 text-brand-kimi",
};

export function brandBadge(provider: string, name: string) {
  const key = provider.toLowerCase();
  const brand = Object.hasOwn(brands, key) ? brands[key as keyof typeof brands] : undefined;
  return {
    label: brand && name.toLowerCase() === key ? brand : name,
    className: (brand && tones[brand]) || "bg-muted text-foreground",
  };
}
