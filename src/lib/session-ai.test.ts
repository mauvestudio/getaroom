import { describe, expect, test } from "bun:test";
import { describeSessionAi, providerLabel, shortModelName } from "./session-ai";

describe("quelle IA pour quelle session", () => {
  test("libellés de fournisseurs connus et inconnus", () => {
    expect(providerLabel("claude")).toBe("Claude");
    expect(providerLabel("codex")).toBe("Codex");
    expect(providerLabel("mistral")).toBe("Mistral");
    expect(providerLabel(undefined)).toBe("");
  });
  test("noms de modèles courts", () => {
    expect(shortModelName("claude-opus-5-5")).toBe("Opus 5.5");
    expect(shortModelName("anthropic/claude-sonnet-4-5-20250929")).toBe("Sonnet 4.5");
    expect(shortModelName("gpt-5.1-codex")).toBe("Gpt 5.1 codex");
    expect(shortModelName(null)).toBe("");
  });
  test("libellé complet et infobulle", () => {
    expect(describeSessionAi("claude", "claude-opus-5-5")).toEqual({ label: "Claude · Opus 5.5", title: "Claude : claude-opus-5-5" });
    expect(describeSessionAi("codex", null)).toEqual({ label: "Codex", title: "Codex" });
  });
});
