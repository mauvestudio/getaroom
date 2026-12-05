// Catégories de projets choisies par l'utilisateur (remplace les univers « Mauve / Perso » codés en dur d'après
// les dossiers). Aucune catégorie par défaut. Logique pure (testée) + petit store localStorage partagé
// (sidebar, Open Space, statistiques) via useSyncExternalStore.
import { useCallback, useSyncExternalStore } from "react";

export interface ProjectCategory {
  id: string;
  name: string;
  color: string;
}

export interface CategoryConfig {
  version: 1;
  categories: ProjectCategory[];
  /** Dossier racine du projet (normalisé) → id de catégorie. */
  assignments: Record<string, string>;
}

export const EMPTY_CATEGORY_CONFIG: CategoryConfig = Object.freeze({ version: 1, categories: [], assignments: {} }) as CategoryConfig;

/** Couleurs proposées dans l'ordre (ambre et indigo d'abord : les anciennes couleurs Mauve / Perso). */
export const CATEGORY_COLORS = ["#D97706", "#6366F1", "#10B981", "#EC4899", "#0EA5E9", "#F43F5E", "#8B5CF6", "#84CC16"];

export function normalizeCategoryPath(path?: string | null): string {
  return (path ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

/** Catégorie d'un dossier : correspondance exacte, sinon le dossier assigné le plus long qui le contient. */
export function categoryForPath(config: CategoryConfig, path?: string | null): ProjectCategory | null {
  const target = normalizeCategoryPath(path);
  if (!target) return null;
  let best: { length: number; id: string } | null = null;
  for (const [root, id] of Object.entries(config.assignments)) {
    if ((target === root || target.startsWith(`${root}/`)) && (!best || root.length > best.length)) best = { length: root.length, id };
  }
  return best ? config.categories.find((category) => category.id === best!.id) ?? null : null;
}

function slug(name: string): string {
  return name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "categorie";
}

export function createCategory(config: CategoryConfig, rawName: string): { config: CategoryConfig; category: ProjectCategory | null } {
  const name = rawName.trim().slice(0, 40);
  if (!name) return { config, category: null };
  const existing = config.categories.find((category) => category.name.toLocaleLowerCase() === name.toLocaleLowerCase());
  if (existing) return { config, category: existing };
  let id = slug(name);
  for (let n = 2; config.categories.some((category) => category.id === id); n += 1) id = `${slug(name)}-${n}`;
  const category = { id, name, color: CATEGORY_COLORS[config.categories.length % CATEGORY_COLORS.length]! };
  return { config: { ...config, categories: [...config.categories, category] }, category };
}

export function renameCategory(config: CategoryConfig, id: string, rawName: string): CategoryConfig {
  const name = rawName.trim().slice(0, 40);
  if (!name) return config;
  return { ...config, categories: config.categories.map((category) => (category.id === id ? { ...category, name } : category)) };
}

/** Supprime la catégorie ; ses projets redeviennent « sans catégorie » (les projets eux-mêmes ne bougent pas). */
export function deleteCategory(config: CategoryConfig, id: string): CategoryConfig {
  return {
    ...config,
    categories: config.categories.filter((category) => category.id !== id),
    assignments: Object.fromEntries(Object.entries(config.assignments).filter(([, categoryId]) => categoryId !== id)),
  };
}

export function assignProjectCategory(config: CategoryConfig, rootPath: string, categoryId: string | null): CategoryConfig {
  const key = normalizeCategoryPath(rootPath);
  if (!key) return config;
  const assignments = { ...config.assignments };
  if (categoryId && config.categories.some((category) => category.id === categoryId)) assignments[key] = categoryId;
  else delete assignments[key];
  return { ...config, assignments };
}

/**
 * Migration unique depuis l'ancien classement codé en dur (…/Dev/Mauve/…, …/Dev/Perso/…) : recrée « Mauve » et
 * « Perso » pour les projets qui y sont rangés. Sans aucun projet dans ces dossiers : aucune catégorie.
 */
export function seedFromLegacyFolders(rootPaths: readonly string[]): CategoryConfig {
  let config: CategoryConfig = { ...EMPTY_CATEGORY_CONFIG, categories: [], assignments: {} };
  for (const [marker, name] of [["/dev/mauve/", "Mauve"], ["/dev/perso/", "Perso"]] as const) {
    const matches = rootPaths.filter((path) => normalizeCategoryPath(path).includes(marker));
    if (matches.length === 0) continue;
    const created = createCategory(config, name);
    config = created.config;
    for (const path of matches) config = assignProjectCategory(config, path, created.category!.id);
  }
  return config;
}

export function parseCategoryConfig(raw: string | null): CategoryConfig | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<CategoryConfig>;
    if (!value || !Array.isArray(value.categories) || typeof value.assignments !== "object" || value.assignments === null) return null;
    const categories = value.categories.filter((c): c is ProjectCategory => typeof c?.id === "string" && typeof c?.name === "string" && typeof c?.color === "string");
    const ids = new Set(categories.map((c) => c.id));
    const assignments = Object.fromEntries(Object.entries(value.assignments).filter(([, id]) => typeof id === "string" && ids.has(id))) as Record<string, string>;
    return { version: 1, categories, assignments };
  } catch {
    return null;
  }
}

// --- Store partagé ---------------------------------------------------------------------------------------------

const KEY = "getaroom-project-categories";
const EVENT = "getaroom:project-categories";
let cachedRaw: string | null | undefined;
let cachedConfig: CategoryConfig | null = null;

function readStored(): CategoryConfig | null {
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch {}
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedConfig = parseCategoryConfig(raw);
  }
  return cachedConfig;
}

function subscribe(callback: () => void) {
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

export function writeCategoryConfig(config: CategoryConfig): void {
  try { localStorage.setItem(KEY, JSON.stringify(config)); } catch {}
  window.dispatchEvent(new Event(EVENT));
}

/** `stored` vaut null tant qu'aucune configuration n'a été enregistrée (migration pas encore faite). */
export function useProjectCategories(): {
  config: CategoryConfig;
  stored: boolean;
  update: (change: (config: CategoryConfig) => CategoryConfig) => void;
} {
  const stored = useSyncExternalStore(subscribe, readStored, () => null);
  const update = useCallback((change: (config: CategoryConfig) => CategoryConfig) => {
    writeCategoryConfig(change(readStored() ?? EMPTY_CATEGORY_CONFIG));
  }, []);
  return { config: stored ?? EMPTY_CATEGORY_CONFIG, stored: stored !== null, update };
}
