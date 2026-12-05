import { describe, expect, test } from "bun:test";
import { applyDownloadEvent, downloadPercent, type LiveUpdateState } from "./live-update";

const base: LiveUpdateState = {
  phase: "available", current: "0.1.32", version: "0.1.33", live: true, url: null, downloaded: 0, total: null, error: null, checkedAt: 1,
};

describe("mise à jour en direct", () => {
  test("progression du téléchargement puis installation", () => {
    let state = applyDownloadEvent(base, { event: "Started", data: { contentLength: 2000 } });
    expect(state.phase).toBe("downloading");
    state = applyDownloadEvent(state, { event: "Progress", data: { chunkLength: 500 } });
    state = applyDownloadEvent(state, { event: "Progress", data: { chunkLength: 500 } });
    expect(downloadPercent(state)).toBe(50);
    state = applyDownloadEvent(state, { event: "Finished" });
    expect(state.phase).toBe("installing");
  });
  test("taille inconnue : pas de pourcentage ; bornes respectées", () => {
    expect(downloadPercent({ downloaded: 10, total: null })).toBeNull();
    expect(downloadPercent({ downloaded: 3000, total: 2000 })).toBe(100);
  });
});
