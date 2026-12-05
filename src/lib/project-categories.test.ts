import { describe, expect, test } from "bun:test";
import {
  EMPTY_CATEGORY_CONFIG,
  assignProjectCategory,
  categoryForPath,
  createCategory,
  deleteCategory,
  parseCategoryConfig,
  renameCategory,
  seedFromLegacyFolders,
} from "./project-categories";

describe("catégories de projets", () => {
  test("aucune catégorie par défaut", () => {
    expect(EMPTY_CATEGORY_CONFIG.categories).toEqual([]);
    expect(categoryForPath(EMPTY_CATEGORY_CONFIG, "/Users/amie/Dev/site")).toBeNull();
  });
  test("créer, ranger, renommer, supprimer", () => {
    let { config, category } = createCategory(EMPTY_CATEGORY_CONFIG, "  Clients ");
    expect(category).toEqual({ id: "clients", name: "Clients", color: "#D97706" });
    const again = createCategory(config, "clients");
    expect(again.category?.id).toBe("clients");
    expect(again.config.categories).toHaveLength(1);
    const second = createCategory(config, "Été 2026");
    expect(second.category?.id).toBe("ete-2026");
    expect(second.category?.color).toBe("#6366F1");
    config = assignProjectCategory(second.config, "/Users/amie/Dev/site-boulangerie/", "clients");
    expect(categoryForPath(config, "/users/amie/dev/site-boulangerie")?.name).toBe("Clients");
    expect(categoryForPath(config, "/Users/amie/Dev/site-boulangerie/sous-dossier")?.name).toBe("Clients");
    expect(categoryForPath(config, "/Users/amie/Dev/site-boulangerie-2")).toBeNull();
    config = renameCategory(config, "clients", "Clientes");
    expect(categoryForPath(config, "/Users/amie/Dev/site-boulangerie")?.name).toBe("Clientes");
    config = deleteCategory(config, "clients");
    expect(categoryForPath(config, "/Users/amie/Dev/site-boulangerie")).toBeNull();
    expect(config.assignments).toEqual({});
  });
  test("ranger dans « aucune » retire la catégorie ; catégorie inconnue ignorée", () => {
    let { config } = createCategory(EMPTY_CATEGORY_CONFIG, "Perso");
    config = assignProjectCategory(config, "/a/b", "perso");
    expect(assignProjectCategory(config, "/a/b", null).assignments).toEqual({});
    expect(assignProjectCategory(config, "/a/c", "inconnue").assignments).toEqual({ "/a/b": "perso" });
  });
  test("migration : Mauve / Perso recréées seulement si des projets sont dans ces dossiers", () => {
    expect(seedFromLegacyFolders(["/Users/amie/Documents/site", "/Users/amie/Dev/blog"]).categories).toEqual([]);
    const seeded = seedFromLegacyFolders(["/Users/me/Dev/Mauve/getaroom", "/Users/me/Dev/Perso/musique", "/tmp/x"]);
    expect(seeded.categories.map((c) => c.name)).toEqual(["Mauve", "Perso"]);
    expect(categoryForPath(seeded, "/Users/me/Dev/Mauve/getaroom")?.name).toBe("Mauve");
    expect(categoryForPath(seeded, "/tmp/x")).toBeNull();
  });
  test("lecture tolérante du stockage", () => {
    expect(parseCategoryConfig(null)).toBeNull();
    expect(parseCategoryConfig("{oops")).toBeNull();
    expect(parseCategoryConfig(JSON.stringify({ categories: [{ id: "a", name: "A", color: "#fff" }], assignments: { "/x": "a", "/y": "zzz" } })))
      .toEqual({ version: 1, categories: [{ id: "a", name: "A", color: "#fff" }], assignments: { "/x": "a" } });
  });
});
