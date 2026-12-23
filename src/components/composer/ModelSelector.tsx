import { brandBadge } from "../../lib/catalog";
import React, { useState, useMemo } from "react";
import { useWorkspace } from "../../context/WorkspaceContext";
import { Popover, PopoverTrigger, PopoverContent } from "../ui/popover";
import { ScrollArea } from "../ui/scroll-area";
import { Input } from "../ui/input";
import { Sparkles, ChevronDown, Check, Brain, Search, Eye } from "lucide-react";
import { formatTokens } from "../../lib/utils";
import { PressButton } from "../ui/button";

export function ModelSelector({ providerFilter, value, onSelect, quiet = false }: { providerFilter?: string; value?: string; onSelect?: (model: string) => void; quiet?: boolean }) {
  const { models, selectedModel, setSelectedModel } = useWorkspace();
  const providerKey = providerFilter?.toLocaleLowerCase();
  const availableModels = providerKey ? models.filter((m) => m.agentProvider?.toLocaleLowerCase() === providerKey) : models;
  const effectiveModel = value || (providerFilter ? availableModels[0]?.id || "" : selectedModel);
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const current =
    availableModels.find((m) => m.id === effectiveModel) ||
    (effectiveModel ? availableModels.find((m) => m.id.endsWith(`/${effectiveModel}`)) : undefined) ||
    availableModels[0] || {
      id: effectiveModel,
      name: effectiveModel.replace(/^plexus\//, ""),
      displayName: effectiveModel.replace(/^plexus\//, ""),
      provider: "custom",
      providerName: "Plexus",
    };

  const filteredModels = useMemo(() => {
    const normalize = (text: string) => text.toLowerCase().replace(/(\d)[-_](?=\d)/g, "$1.").replace(/[-_/]+/g, " ").trim();
    const query = normalize(searchQuery);
    if (!query) return availableModels;
    const terms = query.split(/\s+/);
    return availableModels.filter((model) => {
      const fields = normalize([model.displayName, model.name, model.id, model.providerName,
        model.provider, brandBadge(model.provider, model.providerName || model.provider).label, model.agentProvider].join(" "));
      return terms.every((term) => fields.includes(term));
    });
  }, [availableModels, searchQuery]);

  if (providerFilter && availableModels.length === 0 && !effectiveModel) {
    return null;
  }

  return (
    <Popover open={isOpen} onOpenChange={(open) => { setIsOpen(open); if (!open) setSearchQuery(""); }}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-foreground transition-colors hover:bg-muted/60 touch-manipulation sm:max-w-[320px] ${quiet ? "bg-transparent" : "border border-border/40 bg-muted/60"}`}
          title={`Choisir le modèle : ${current.displayName || current.name}`}
          aria-label={`Modèle : ${current.displayName || current.name}`}
        >
          <Sparkles className="w-4 h-4 text-muted-foreground shrink-0" />
          <span className="min-w-0 max-w-40 truncate text-left">{current.displayName || current.name}</span>
          <ChevronDown className="w-3 h-3 text-muted-foreground shrink-0" />
        </button>
      </PopoverTrigger>

      <PopoverContent
        side="top"
        align="start"
        sideOffset={6}
        className="w-80 max-w-[calc(100vw-1rem)] sm:w-96 p-2"
      >
        {/* Header & Search */}
        <div className="p-1 pb-2 space-y-1.5">
          <div className="flex items-center justify-between px-1">
            <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
              Modèles disponibles (<span className="font-mono">{filteredModels.length}</span>)
            </span>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher un modèle…"
              className="pl-8 h-8 text-xs font-normal"
              autoFocus
            />
          </div>
        </div>

        {/* Model List in Shadcn ScrollArea */}
        <ScrollArea className="max-h-72" viewportClassName="max-h-72">
          <div className="space-y-1 pt-1 pr-2">
            {filteredModels.length === 0 ? (
              <div className="p-4 text-center text-xs text-muted-foreground">
                Aucun modèle ne correspond à « {searchQuery} »
              </div>
            ) : (
              filteredModels.map((model) => {
                const isSelected = model === current;
                const badge = brandBadge(model.provider, model.providerName || model.provider);
                return (
                  <PressButton
                    key={JSON.stringify([model.hostId, model.agentProvider, model.id])}
                    type="button"
                    onPress={() => {
                      (onSelect || setSelectedModel)(model.id);
                      setSearchQuery("");
                      setIsOpen(false);
                    }}
                    className={`w-full flex items-center justify-between p-2 rounded-lg text-left cursor-pointer transition-colors ${
                      isSelected
                        ? "bg-primary/10 text-primary border border-primary/20 font-medium"
                        : "text-foreground hover:bg-accent border border-transparent"
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold truncate text-foreground">
                          {model.displayName || model.name}
                        </span>
                        {model.reasoningSupported && (
                          <span title="Raisonnement pris en charge">
                            <Brain className="w-3 h-3 text-muted-foreground shrink-0" />
                          </span>
                        )}
                        {model.supportsVision && (
                          <span title="Images prises en charge">
                            <Eye className="w-3 h-3 text-muted-foreground shrink-0" />
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground flex-wrap">
                        <span
                          className={"px-1.5 py-0.5 rounded-full font-medium uppercase font-mono " + badge.className}
                        >
                          {badge.label}
                        </span>
                        {model.unconfirmed && <span>Disponibilité non confirmée par Paseo</span>}

                        {model.contextWindow && (
                          <span className="font-mono bg-muted/60 px-1 py-0.2 rounded-xs">
                            {formatTokens(model.contextWindow)} ctx
                          </span>
                        )}

                        {model.cost && (
                          <span className="font-mono text-muted-foreground/80">
                            ${model.cost.input}/${model.cost.output}
                          </span>
                        )}
                      </div>
                    </div>

                    {isSelected && <Check className="w-4 h-4 text-primary shrink-0 ml-2" />}
                  </PressButton>
                );
              })
            )}
          </div>
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
}
