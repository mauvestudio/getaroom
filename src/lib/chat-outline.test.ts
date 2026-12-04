import { describe, expect, test } from "bun:test";
import { promptTickMagnification, promptTickSize, resolveActivePrompt } from "./chat-outline";

describe("chat outline (comme Paseo)", () => {
  test("effet loupe : 1 au centre, 0 à partir de 3 traits", () => {
    expect(promptTickMagnification(0)).toBe(1);
    expect(promptTickMagnification(1.5)).toBeCloseTo(0.5);
    expect(promptTickMagnification(-1.5)).toBeCloseTo(0.5);
    expect(promptTickMagnification(3)).toBe(0);
    expect(promptTickMagnification(Number.NaN)).toBe(0);
  });
  test("taille des traits", () => {
    expect(promptTickSize(false, 0)).toEqual({ width: 10, height: 2 });
    expect(promptTickSize(true, 0)).toEqual({ width: 18, height: 2 });
    expect(promptTickSize(false, 1)).toEqual({ width: 26, height: 4 });
  });
  test("message actif selon la ligne de lecture", () => {
    expect(resolveActivePrompt([0, 400, 900], 450)).toBe(1);
    expect(resolveActivePrompt([0, 400, 900], -10)).toBe(0);
    expect(resolveActivePrompt([], 100)).toBe(0);
  });
});
