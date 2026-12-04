import { describe, expect, test } from "bun:test";
import { resolveCodeLanguage } from "./code-languages";

describe("langage des blocs de code", () => {
  test("dialectes SQL → sql", () => {
    for (const lang of ["mysql", "MariaDB", "sqlite", "pgsql", "postgresql"]) expect(resolveCodeLanguage(lang)).toBe("sql");
  });
  test("variantes PHP → php, .htaccess → apacheconf", () => {
    expect(resolveCodeLanguage("php")).toBe("php");
    expect(resolveCodeLanguage("phtml")).toBe("php");
    expect(resolveCodeLanguage("php8")).toBe("php");
    expect(resolveCodeLanguage("htaccess")).toBe("apacheconf");
  });
  test("alias courants et inconnus", () => {
    expect(resolveCodeLanguage("sh")).toBe("bash");
    expect(resolveCodeLanguage("html")).toBe("markup");
    expect(resolveCodeLanguage(" Kotlin ")).toBe("kotlin");
    expect(resolveCodeLanguage(undefined)).toBe("");
  });
});
