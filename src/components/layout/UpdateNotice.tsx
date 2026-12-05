import { useEffect } from "react";
import { Download, ExternalLink, Loader2, RefreshCw, X } from "lucide-react";
import pkg from "../../../package.json" with { type: "json" };
import { dismissUpdate, downloadPercent, installUpdate, isDismissed, startUpdateChecks, useLiveUpdate } from "../../lib/live-update";
import { PressButton } from "../ui/button";

/**
 * Notification de mise à jour (comme Paseo) : en bas à droite, quand une nouvelle version est publiée.
 * « Mettre à jour » télécharge, installe et redémarre getaroom ; « Plus tard » la masque jusqu'à la version suivante.
 */
export function UpdateNotice() {
  const update = useLiveUpdate();

  useEffect(() => startUpdateChecks(pkg.version), []);

  const busy = update.phase === "downloading" || update.phase === "installing";
  const showError = update.phase === "error" && update.version !== null;
  if (!(update.phase === "available" && !isDismissed(update.version)) && !busy && !showError) return null;

  const percent = downloadPercent(update);

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[60] w-[min(92vw,340px)] rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-xl"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">
            {update.phase === "installing"
              ? "Installation… getaroom va redémarrer"
              : update.phase === "downloading"
                ? `Téléchargement de la v${update.version}…`
                : showError
                  ? "La mise à jour a échoué"
                  : `getaroom v${update.version} est disponible`}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {showError
              ? update.error
              : busy
                ? "Ne ferme pas l'app pendant l'installation."
                : update.live
                  ? `Tu as la v${update.current}. Installe-la en un clic : l'app redémarre toute seule.`
                  : `Tu as la v${update.current}. Télécharge le nouveau DMG depuis GitHub.`}
          </p>
          {update.phase === "downloading" && (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className={percent === null ? "h-full w-1/3 animate-pulse rounded-full bg-primary" : "h-full rounded-full bg-primary transition-[width]"}
                style={percent === null ? undefined : { width: `${percent}%` }}
              />
            </div>
          )}
          {!busy && (
            <div className="mt-3 flex flex-wrap gap-2">
              <PressButton
                onPress={() => void installUpdate()}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 cursor-pointer"
              >
                {update.live && !showError ? <RefreshCw className="h-3.5 w-3.5" /> : <ExternalLink className="h-3.5 w-3.5" />}
                {showError ? "Télécharger depuis GitHub" : update.live ? "Mettre à jour" : "Télécharger"}
              </PressButton>
              <PressButton onPress={dismissUpdate} className="inline-flex min-h-8 items-center rounded-lg border border-border px-3 text-xs hover:bg-muted cursor-pointer">
                Plus tard
              </PressButton>
            </div>
          )}
        </div>
        {!busy && (
          <PressButton onPress={dismissUpdate} aria-label="Masquer" className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </PressButton>
        )}
      </div>
    </div>
  );
}
