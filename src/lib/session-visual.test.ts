import { describe, expect, test } from "bun:test";
import { aggregateVisual, modeActivity, sessionVisual } from "./session-visual";

describe("sessionVisual (comme Paseo)", () => {
  test("roue quand ça réfléchit, vert quand c'est fini", () => {
    expect(sessionVisual({ status: "running" })).toBe("running");
    expect(sessionVisual({ status: "idle", requiresAttention: true, attentionReason: "finished" })).toBe("finished");
    expect(sessionVisual({ status: "idle", requiresAttention: false, attentionReason: "finished" })).toBe("idle"); // déjà lu
  });
  test("la validation attendue prime sur tout", () => {
    expect(sessionVisual({ status: "running" }, true)).toBe("permission");
    expect(sessionVisual({ status: "running", attentionReason: "permission" })).toBe("permission");
  });
  test("erreur", () => {
    expect(sessionVisual({ status: "failed" })).toBe("failed");
    expect(sessionVisual({ status: "idle", requiresAttention: true, attentionReason: "error" })).toBe("failed");
  });
  test("agrégat d'un projet", () => {
    expect(aggregateVisual(["idle", "finished", "running"])).toBe("running");
    expect(aggregateVisual(["idle", "finished"])).toBe("finished");
    expect(aggregateVisual([])).toBe("idle");
  });
});

describe("activité des boutons Dev / Room", () => {
  test("un robot Room qui travaille allume Room, pas Dev", () => {
    const activity = modeActivity(
      [{ id: "hermes-1", status: "running" }, { id: "claude-1", status: "idle" }],
      new Set(["hermes-1"]),
      new Set(),
    );
    expect(activity).toEqual({ dev: "idle", room: "running" });
  });
  test("chaque espace prend son état le plus important", () => {
    const activity = modeActivity(
      [
        { id: "hermes-1", status: "running" },
        { id: "hermes-2", status: "idle" },
        { id: "claude-1", status: "idle", requiresAttention: true, attentionReason: "finished" },
        { id: "codex-1", status: "running" },
      ],
      new Set(["hermes-1", "hermes-2"]),
      new Set(["hermes-2"]),
    );
    expect(activity).toEqual({ dev: "running", room: "permission" });
  });
});
