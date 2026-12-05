import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Bot,
  Check,
  Circle,
  Code2,
  ExternalLink,
  FolderPlus,
  LayoutGrid,
  MessageSquarePlus,
  MousePointerClick,
  RefreshCw,
  Server,
  Sparkles,
  Tag,
} from "lucide-react";
import { usePaseo } from "../../context/PaseoContext";
import { useWorkspace } from "../../context/WorkspaceContext";
import { useMode } from "../../context/ModeContext";
import { getInitialProfileStatus } from "../../lib/profile-storage";
import { onOpenGuide, openRegisterProject, openSettings, providerHelpUrl } from "../../lib/app-events";
import { openExternalUrl } from "../../lib/open-external";
import { isHermesProvider } from "../../config/agents";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { PressButton } from "../ui/button";
import { cn } from "../../lib/utils";

const PRIMARY = "inline-flex min-h-9 items-center gap-2 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 cursor-pointer";
const SECONDARY = "inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs text-foreground hover:bg-muted cursor-pointer";

function Step({ index, done, optional, title, children }: { index: number; done: boolean; optional?: boolean; title: string; children: ReactNode }) {
  return (
    <section className="flex gap-3 rounded-xl border border-border bg-card/40 p-4">
      <div
        className={cn(
          "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold",
          done ? "bg-emerald-500/15 text-emerald-500" : "bg-muted text-muted-foreground",
        )}
        aria-label={done ? "Étape faite" : "Étape à faire"}
      >
        {done ? <Check className="h-3.5 w-3.5" /> : index}
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          {title}
          {optional && <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">facultatif</span>}
          {done && !optional && <span className="text-[11px] font-normal text-emerald-500">c'est fait</span>}
        </h3>
        <div className="space-y-2 text-[13px] leading-relaxed text-muted-foreground">{children}</div>
      </div>
    </section>
  );
}

/**
 * Guide de démarrage : ce qu'il faut pour utiliser getaroom avec ses propres IA, étape par étape, avec l'état réel
 * (Paseo connecté, IA détectées, projets, sessions) et un bouton pour chaque action. Ouvert au premier lancement,
 * puis à tout moment depuis l'aide (?) en bas de la barre latérale.
 */
export function GettingStartedGuide() {
  const { connectionState } = usePaseo();
  const { providers, refreshProviders, projects, allAgents, workspaces, activeWorkspaceId, createSession } = useWorkspace();
  const { setMode } = useMode();
  const firstRun = useMemo(() => getInitialProfileStatus()?.firstRun === true, []);
  const [open, setOpen] = useState(firstRun);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => onOpenGuide(() => setOpen(true)), []);

  const close = () => {
    setOpen(false);
    if (firstRun) void fetch("/api/profile/onboarding", { method: "POST" }).catch(() => {});
  };

  const connected = connectionState === "connected";
  const codingProviders = providers.filter((provider) => (!provider.hostId || provider.hostId === "local") && !isHermesProvider(provider));
  const availableAis = codingProviders.filter((provider) => provider.enabled && provider.status === "available");
  const missingAis = codingProviders.filter((provider) => !(provider.enabled && provider.status === "available"));
  const hasProject = projects.length > 0;
  const hasSession = allAgents.length > 0;
  const required = [connected, availableAis.length > 0, hasProject, hasSession];
  const doneCount = required.filter(Boolean).length;

  const startSession = async () => {
    setMode("studio");
    close();
    await createSession(undefined, activeWorkspaceId || workspaces[0]?.id);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <DialogContent className="max-h-[88vh] w-[min(95vw,640px)] max-w-[640px] overflow-y-auto rounded-2xl border-border bg-background p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl"><Sparkles className="h-5 w-5" /> Bien démarrer avec getaroom</DialogTitle>
          <DialogDescription className="text-[13px] leading-relaxed">
            getaroom est une interface pour piloter tes agents IA (Claude Code, Codex, Gemini, Mistral…) sur tes projets.
            Elle s'appuie sur <strong className="text-foreground">Paseo</strong>, une app gratuite qui fait tourner les agents sur ton Mac.
            Les 4 premières étapes suffisent pour commencer.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-1 flex items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${(doneCount / required.length) * 100}%` }} />
          </div>
          <span className="text-xs tabular-nums text-muted-foreground">{doneCount} / {required.length}</span>
        </div>

        <div className="mt-3 space-y-3">
          <Step index={1} done={connected} title="Installer Paseo">
            {connected ? (
              <p>Paseo est installé et connecté. getaroom le démarre tout seul à chaque lancement.</p>
            ) : (
              <>
                <p>Paseo n'est pas joignable. Installe-le (gratuit), ouvre-le une fois, puis relance getaroom.</p>
                <div className="flex flex-wrap gap-2">
                  <PressButton onPress={() => void openExternalUrl("https://paseo.sh/download")} className={PRIMARY}>
                    <ExternalLink className="h-3.5 w-3.5" /> Télécharger Paseo
                  </PressButton>
                  <PressButton onPress={() => openSettings("hosts")} className={SECONDARY}>
                    <Server className="h-3.5 w-3.5" /> Vérifier la connexion
                  </PressButton>
                </div>
              </>
            )}
          </Step>

          <Step index={2} done={availableAis.length > 0} title="Brancher tes IA">
            <p>
              Chaque IA s'installe en ligne de commande (par exemple <code className="rounded bg-muted px-1 font-mono text-[12px]">claude</code> pour Claude Code,
              <code className="mx-1 rounded bg-muted px-1 font-mono text-[12px]">codex</code> pour Codex), puis on s'y connecte une fois dans le Terminal avec son compte.
              Paseo les détecte ensuite tout seul : rien à configurer dans getaroom.
            </p>
            {availableAis.length > 0 && (
              <p className="text-foreground">Prêtes : {availableAis.map((provider) => provider.label || provider.id).join(", ")}.</p>
            )}
            {missingAis.length > 0 && (
              <ul className="space-y-1">
                {missingAis.map((provider) => {
                  const help = providerHelpUrl(provider.id);
                  return (
                    <li key={`${provider.hostId || "local"}:${provider.id}`} className="flex items-center gap-2">
                      <Circle className="h-2.5 w-2.5 shrink-0" />
                      <span>{provider.label || provider.id} : {provider.enabled ? "pas encore installée ou connectée" : "désactivée"}</span>
                      {help && (
                        <button type="button" onClick={() => void openExternalUrl(help)} className="text-[var(--link)] hover:underline cursor-pointer">
                          comment l'installer
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <PressButton
              onPress={async () => { setRefreshing(true); try { await refreshProviders(); } finally { setRefreshing(false); } }}
              className={SECONDARY}
            >
              <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} /> J'en ai installé une, revérifier
            </PressButton>
          </Step>

          <Step index={3} done={hasProject} title="Ajouter un projet">
            <p>
              Un projet, c'est un dossier de ton Mac (un site, une app, des documents…). Les agents travaillent dans ce dossier.
              Tu peux en choisir un existant, en créer un nouveau ou cloner un dépôt GitHub.
            </p>
            <PressButton onPress={() => { setMode("studio"); openRegisterProject(); }} className={PRIMARY}>
              <FolderPlus className="h-3.5 w-3.5" /> Ajouter un projet
            </PressButton>
            <p className="text-xs">Plus tard, l'icône dossier en bas de la barre latérale fait la même chose.</p>
          </Step>

          <Step index={4} done={hasSession} title="Lancer ta première session">
            <p>
              Une session, c'est une conversation avec une IA dans un projet. Choisis l'IA et son modèle sous la zone de saisie,
              écris ta demande, puis valide les actions que l'agent propose (lancer une commande, modifier un fichier…).
            </p>
            <PressButton onPress={() => void startSession()} disabled={!hasProject} className={cn(PRIMARY, !hasProject && "opacity-50")}>
              <MessageSquarePlus className="h-3.5 w-3.5" /> Nouvelle session
            </PressButton>
          </Step>

          <Step index={5} done={false} optional title="Robots de la Room (avancé)">
            <p>
              La Room montre des agents « robots » qui tournent sur un autre ordinateur ou un serveur (par exemple des agents Hermes).
              Pour les voir, ajoute l'adresse de cet hôte Paseo dans les réglages. Si tu n'en as pas, ignore cette étape.
            </p>
            <PressButton onPress={() => openSettings("hosts")} className={SECONDARY}>
              <Server className="h-3.5 w-3.5" /> Ajouter un hôte
            </PressButton>
          </Step>
        </div>

        <div className="mt-5 space-y-2">
          <h3 className="text-sm font-semibold text-foreground">Pour s'y retrouver</h3>
          <ul className="grid gap-2 text-[13px] leading-relaxed text-muted-foreground sm:grid-cols-2">
            <li className="flex gap-2"><LayoutGrid className="mt-0.5 h-4 w-4 shrink-0" /><span><strong className="text-foreground">Open Space</strong> : vue d'ensemble de tous tes projets et agents.</span></li>
            <li className="flex gap-2"><Code2 className="mt-0.5 h-4 w-4 shrink-0" /><span><strong className="text-foreground">Dev</strong> : tes projets et leurs sessions, pour travailler avec une IA.</span></li>
            <li className="flex gap-2"><Bot className="mt-0.5 h-4 w-4 shrink-0" /><span><strong className="text-foreground">Room</strong> : tes robots (agents sur un autre hôte).</span></li>
            <li className="flex gap-2"><Tag className="mt-0.5 h-4 w-4 shrink-0" /><span><strong className="text-foreground">Catégories</strong> : « + Catégorie » en haut de Dev, puis le menu ⋮ d'un projet pour le ranger.</span></li>
            <li className="flex gap-2"><MousePointerClick className="mt-0.5 h-4 w-4 shrink-0" /><span><strong className="text-foreground">Clic droit</strong> sur une session : renommer, copier le chemin, archiver…</span></li>
            <li className="flex gap-2"><Sparkles className="mt-0.5 h-4 w-4 shrink-0" /><span>Ce guide reste accessible via le <strong className="text-foreground">?</strong> en bas de la barre latérale.</span></li>
          </ul>
        </div>

        <div className="mt-5 flex justify-end">
          <PressButton onPress={close} className={PRIMARY}>{doneCount === required.length ? "C'est parti" : "Fermer, je finirai plus tard"}</PressButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}
