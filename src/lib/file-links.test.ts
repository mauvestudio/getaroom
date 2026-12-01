import { describe, expect, test } from "bun:test";
import { homeFromCwd, parseFileReference, resolveFilePath } from "./file-links";

describe("chemins cliquables (comme Paseo)", () => {
  test("reconnaît chemins, lignes et colonnes", () => {
    expect(parseFileReference("src/components/layout/Sidebar.tsx:1489")).toEqual({ path: "src/components/layout/Sidebar.tsx", line: 1489 });
    expect(parseFileReference("src/a.ts:12:4")).toEqual({ path: "src/a.ts", line: 12, column: 4 });
    expect(parseFileReference("/Applications/Paseo.app")).toEqual({ path: "/Applications/Paseo.app" });
    expect(parseFileReference("~/Dev/projet")).toEqual({ path: "~/Dev/projet" });
    expect(parseFileReference("./build.ts")).toEqual({ path: "./build.ts" });
    expect(parseFileReference("package.json")).toEqual({ path: "package.json" });
    expect(parseFileReference("src/a.ts#L10")).toEqual({ path: "src/a.ts", line: 10 });
  });
  test("ignore ce qui n'est pas un chemin", () => {
    for (const text of ["npm", "true", "bun test", "https://paseo.sh", "0.1.21", "a | b", "--force", "@getpaseo/client", "$HOME/x", "mailto:a@b.c", "x//y"]) {
      expect(parseFileReference(text)).toBeNull();
    }
  });
  test("résout depuis le cwd de la session et le dossier personnel", () => {
    expect(resolveFilePath("src/a.ts", "/Users/me/Dev/app")).toBe("/Users/me/Dev/app/src/a.ts");
    expect(resolveFilePath("../b/c.md", "/Users/me/Dev/app/")).toBe("/Users/me/Dev/b/c.md");
    expect(resolveFilePath("~/notes.md", "/Users/me/Dev/app", "/Users/me")).toBe("/Users/me/notes.md");
    expect(resolveFilePath("/etc/hosts", null)).toBe("/etc/hosts");
    expect(resolveFilePath("src/a.ts", null)).toBeNull();
    expect(homeFromCwd("/Users/me/Dev/app")).toBe("/Users/me");
  });
});
