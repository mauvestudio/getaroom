import { useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import type { AgentPermissionResponse, PendingPermission } from "../../lib/paseo/types";
import { PendingPermissionCard } from "../chat/PendingPermissionCard";
import { PressButton } from "../ui/button";
import { cn } from "../../lib/utils";
import { describeApproval, permissionOptions, toResponse, type PermissionOption } from "./approval-utils";

interface Props {
  permission: PendingPermission;
  onRespond: (response: AgentPermissionResponse) => Promise<void>;
  /** Nom de l'agent concerné, affiché quand la carte est hors de son espace. */
  agentLabel?: string;
}

/**
 * Demande de permission, comme la carte de Paseo : carte neutre (fond du fil, fine bordure), titre, description,
 * détail (commande, fichier, aperçu), « Comment veux-tu continuer ? », puis une rangée de boutons bordés —
 * une action proposée par l'agent par bouton, ✓ pour autoriser, ✕ pour refuser, l'action principale en clair.
 * Les questions à choix gardent le formulaire dédié.
 */
export function ApprovalCard({ permission, onRespond, agentLabel }: Props) {
  const { request } = permission;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (request.kind === "question" || request.name === "question") {
    return <PendingPermissionCard permission={permission} onRespond={onRespond} />;
  }

  const view = describeApproval(request);
  const options = permissionOptions(request.actions);

  const respond = async (option: PermissionOption) => {
    if (busy) return;
    setBusy(option.action.id);
    setError(null);
    try {
      await onRespond(toResponse(option.action));
    } catch (e) {
      setError(e instanceof Error ? e.message : "La réponse n'a pas pu être envoyée");
      setBusy(null);
    }
  };

  return (
    <section
      role="group"
      aria-label={view.title}
      className="my-3 flex flex-col gap-2 rounded-lg border border-border bg-background p-3 text-foreground"
    >
      {agentLabel && <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{agentLabel}</p>}
      <h3 className="text-[15px] leading-[22px] text-foreground">{view.title}</h3>
      {view.description && <p className="text-[15px] leading-5 text-muted-foreground">{view.description}</p>}

      {view.subject && (
        <pre className="max-h-[200px] overflow-auto rounded-md bg-muted px-3 py-2 font-mono text-[13px] leading-relaxed text-foreground whitespace-pre-wrap break-all">
          {view.subject}
        </pre>
      )}
      {view.preview && (
        <pre className="max-h-[200px] overflow-auto rounded-md bg-muted px-3 py-2 font-mono text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap break-all">
          {view.preview}
        </pre>
      )}

      <p className="my-1 text-[15px] text-muted-foreground">Comment veux-tu continuer ?</p>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        {options.map((option) => {
          const Icon = option.action.behavior === "allow" ? Check : X;
          return (
            <PressButton
              key={option.action.id}
              onPress={() => respond(option)}
              disabled={!!busy}
              className={cn(
                "flex min-h-9 items-center justify-center gap-2 rounded-md border border-input bg-background px-3 py-2 text-[15px] transition-colors hover:bg-muted cursor-pointer touch-manipulation active:opacity-90",
                option.primary ? "text-foreground" : "text-muted-foreground",
                busy && busy !== option.action.id && "opacity-60",
              )}
            >
              {busy === option.action.id ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Icon className="h-3.5 w-3.5 pointer-events-none" />
              )}
              {option.label}
            </PressButton>
          );
        })}
      </div>
    </section>
  );
}
