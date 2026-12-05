import { useEffect, useRef, useState } from "react";
import * as ContextMenu from "@radix-ui/react-context-menu";
import { Check, Pencil, Plus, Tag, Trash2, X } from "lucide-react";
import {
  assignProjectCategory,
  categoryForPath,
  createCategory,
  deleteCategory,
  renameCategory,
  useProjectCategories,
  type ProjectCategory,
} from "../../lib/project-categories";
import { PressButton } from "../ui/button";
import { cn } from "../../lib/utils";

const MENU_CONTENT = "z-50 min-w-44 overflow-hidden rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg";
const MENU_ITEM = "flex min-h-8 cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] outline-none data-[highlighted]:bg-accent";

/** Champ court (création / renommage) : Entrée valide, Échap ou clic ailleurs annule si vide. */
function NameInput({ initial = "", placeholder, onSubmit, onCancel }: { initial?: string; placeholder: string; onSubmit: (name: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  const submit = () => (value.trim() ? onSubmit(value) : onCancel());
  return (
    <input
      ref={ref}
      value={value}
      maxLength={40}
      placeholder={placeholder}
      aria-label={placeholder}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") { event.preventDefault(); submit(); }
        else if (event.key === "Escape") { event.preventDefault(); onCancel(); }
      }}
      onBlur={submit}
      className="h-7 w-28 rounded-full border border-border bg-background px-2.5 text-[11px] text-foreground outline-none focus:ring-1 focus:ring-ring"
    />
  );
}

/**
 * Onglets de catégories de la sidebar Dev : « Tous » + les catégories de l'utilisateur, « + » pour en créer une,
 * clic droit sur une catégorie pour la renommer ou la supprimer. Aucune catégorie par défaut.
 */
export function CategoryTabs({ filter, onFilterChange }: { filter: string; onFilterChange: (filter: string) => void }) {
  const { config, update } = useProjectCategories();
  const [creating, setCreating] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const hasCategories = config.categories.length > 0;

  // Catégorie filtrée supprimée entre-temps : retour à « Tous ».
  useEffect(() => {
    if (filter !== "all" && !config.categories.some((category) => category.id === filter)) onFilterChange("all");
  }, [config.categories, filter, onFilterChange]);

  const chip = (active: boolean) => cn(
    "inline-flex min-h-7 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium cursor-pointer transition-colors touch-manipulation",
    active ? "bg-foreground/10 text-foreground" : "text-muted-foreground hover:text-foreground",
  );

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border/40 px-3 py-2" role="tablist" aria-label="Catégories de projets">
      {hasCategories && (
        <PressButton role="tab" aria-selected={filter === "all"} onPress={() => onFilterChange("all")} className={chip(filter === "all")}>
          Tous
        </PressButton>
      )}
      {config.categories.map((category) =>
        renamingId === category.id ? (
          <NameInput
            key={category.id}
            initial={category.name}
            placeholder="Nom de la catégorie"
            onSubmit={(name) => { update((current) => renameCategory(current, category.id, name)); setRenamingId(null); }}
            onCancel={() => setRenamingId(null)}
          />
        ) : (
          <ContextMenu.Root key={category.id}>
            <ContextMenu.Trigger asChild>
              <PressButton
                role="tab"
                aria-selected={filter === category.id}
                onPress={() => onFilterChange(category.id)}
                className={chip(filter === category.id)}
                title="Clic droit : renommer ou supprimer"
              >
                <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: category.color }} aria-hidden />
                {category.name}
              </PressButton>
            </ContextMenu.Trigger>
            <ContextMenu.Portal>
              <ContextMenu.Content className={MENU_CONTENT}>
                <ContextMenu.Item className={MENU_ITEM} onSelect={() => setRenamingId(category.id)}>
                  <Pencil className="h-3.5 w-3.5 opacity-80" /> Renommer
                </ContextMenu.Item>
                <ContextMenu.Separator className="my-1 h-px bg-border" />
                <ContextMenu.Item
                  className={cn(MENU_ITEM, "text-destructive data-[highlighted]:bg-destructive/10")}
                  onSelect={() => update((current) => deleteCategory(current, category.id))}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Supprimer la catégorie
                </ContextMenu.Item>
              </ContextMenu.Content>
            </ContextMenu.Portal>
          </ContextMenu.Root>
        ),
      )}
      {creating ? (
        <NameInput
          placeholder="Nouvelle catégorie"
          onSubmit={(name) => { update((current) => createCategory(current, name).config); setCreating(false); }}
          onCancel={() => setCreating(false)}
        />
      ) : (
        <PressButton
          type="button"
          onPress={() => setCreating(true)}
          className={cn(chip(false), !hasCategories && "px-2")}
          title="Créer une catégorie de projets"
          aria-label="Créer une catégorie de projets"
        >
          <Plus className="h-3 w-3 pointer-events-none" />
          {!hasCategories && <span>Catégorie</span>}
        </PressButton>
      )}
    </div>
  );
}

/** Section « Catégorie » du menu d'un projet : ranger le projet, ou créer une catégorie et l'y ranger. */
export function ProjectCategoryPicker({ rootPath, onDone }: { rootPath?: string; onDone?: () => void }) {
  const { config, update } = useProjectCategories();
  const [creating, setCreating] = useState(false);
  if (!rootPath) return null;
  const current = categoryForPath(config, rootPath);
  const item = "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-foreground transition-colors hover:bg-accent cursor-pointer min-h-8";
  const choose = (category: ProjectCategory | null) => {
    update((value) => assignProjectCategory(value, rootPath, category?.id ?? null));
    onDone?.();
  };
  return (
    <div className="mt-1 border-t border-border/60 pt-1">
      <div className="flex items-center gap-2 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
        <Tag className="h-3 w-3" /> Catégorie
      </div>
      {config.categories.map((category) => (
        <PressButton key={category.id} type="button" onPress={() => choose(category)} className={item}>
          <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: category.color }} aria-hidden />
          <span className="min-w-0 flex-1 truncate">{category.name}</span>
          {current?.id === category.id && <Check className="h-3.5 w-3.5 text-muted-foreground" />}
        </PressButton>
      ))}
      {current && (
        <PressButton type="button" onPress={() => choose(null)} className={cn(item, "text-muted-foreground")}>
          <X className="h-3.5 w-3.5" /> Sans catégorie
        </PressButton>
      )}
      {creating ? (
        <div className="px-2.5 py-1">
          <NameInput
            placeholder="Nouvelle catégorie"
            onSubmit={(name) => {
              update((value) => {
                const created = createCategory(value, name);
                return created.category ? assignProjectCategory(created.config, rootPath, created.category.id) : created.config;
              });
              setCreating(false);
              onDone?.();
            }}
            onCancel={() => setCreating(false)}
          />
        </div>
      ) : (
        <PressButton type="button" onPress={() => setCreating(true)} className={cn(item, "text-muted-foreground")}>
          <Plus className="h-3.5 w-3.5" /> Nouvelle catégorie…
        </PressButton>
      )}
    </div>
  );
}
