import { describe, expect, test } from "bun:test";
import { defaultPromptForFiles, fileKind, formatFileSize, isVisionImage } from "./composer-files";

describe("pièces jointes du composer", () => {
  test("les images vision restent des images, le reste part en fichier", () => {
    expect(isVisionImage({ name: "a.png", type: "image/png" })).toBe(true);
    expect(isVisionImage({ name: "a.JPG", type: "" })).toBe(true);
    expect(isVisionImage({ name: "a.svg", type: "image/svg+xml" })).toBe(false);
    expect(isVisionImage({ name: "data.csv", type: "text/csv" })).toBe(false);
    expect(isVisionImage({ name: "export.zip", type: "application/zip" })).toBe(false);
  });
  test("tailles lisibles", () => {
    expect(formatFileSize(512)).toBe("512 o");
    expect(formatFileSize(2048)).toBe("2 Ko");
    expect(formatFileSize(3.5 * 1024 * 1024)).toBe("3,5 Mo");
    expect(formatFileSize(42 * 1024 * 1024)).toBe("42 Mo");
  });
  test("type de fichier pour l'icône", () => {
    expect(fileKind("export.zip")).toBe("archive");
    expect(fileKind("ventes.CSV")).toBe("table");
    expect(fileKind("contrat.pdf")).toBe("document");
    expect(fileKind("data.json")).toBe("code");
    expect(fileKind("binaire")).toBe("other");
  });
  test("texte par défaut sans message", () => {
    expect(defaultPromptForFiles(["a.csv"])).toBe("Voici le fichier joint : a.csv");
    expect(defaultPromptForFiles(["a.csv", "b.zip"])).toBe("Voici les fichiers joints : a.csv, b.zip");
  });
});

test("PHP et SQL joints sont des fichiers de code", () => {
  expect(fileKind("functions.php")).toBe("code");
  expect(fileKind("template.phtml")).toBe("code");
  expect(fileKind("dump.sql")).toBe("code");
  expect(isVisionImage({ name: "dump.sql", type: "application/sql" })).toBe(false);
});
