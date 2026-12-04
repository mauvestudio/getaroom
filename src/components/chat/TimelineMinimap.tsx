import { memo, useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  OUTLINE_HOVER_DELAY_MS,
  OUTLINE_RAIL_LEFT,
  OUTLINE_RAIL_WIDTH,
  promptTickMagnification,
  promptTickSize,
  resolveActivePrompt,
} from "../../lib/chat-outline";

interface Anchor { top: number; text: string }

/** Repère de lecture : le message actif est le dernier dont le haut a passé ce point de la fenêtre. */
const READING_LINE = 0.35;

const cleanPreview = (value: string) => value.replace(/[*_`#>]+/g, "").replace(/\s+/g, " ").trim();

interface Props {
  viewportRef: RefObject<HTMLDivElement | null>;
  contentRef: RefObject<HTMLDivElement | null>;
  /** Change quand la timeline change (longueur, mode résumé…) : déclenche une nouvelle mesure. */
  revision: unknown;
  /** Appelé avant un saut : le suivi automatique ne doit pas ramener la conversation en bas. */
  onJump?: () => void;
}

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Historique visuel — le « Chat outline » de Paseo (ChatOutlineRail) : une barre verticale à gauche (8 px du bord,
 * 36 px de large, 10 %–90 % de la hauteur), un trait par message envoyé (ils se resserrent quand il y en a beaucoup),
 * le message en cours de lecture plus long, effet loupe façon Dock au survol, aperçu du message, saut au clic.
 */
export const TimelineMinimap = memo(function TimelineMinimap({ viewportRef, contentRef, revision, onJump }: Props) {
  const [anchors, setAnchors] = useState<Anchor[]>([]);
  const [active, setActive] = useState(0);
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const anchorsRef = useRef<Anchor[]>([]);
  const frame = useRef<number | null>(null);
  const hoverTimer = useRef<number | null>(null);
  const hoverArmed = useRef(false);
  const reducedMotion = prefersReducedMotion();

  const measure = useCallback(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;
    const origin = viewport.getBoundingClientRect().top - viewport.scrollTop;
    const next = [...content.querySelectorAll<HTMLElement>("[data-user-message]")].map((element) => ({
      top: element.getBoundingClientRect().top - origin,
      text: cleanPreview(element.dataset.preview || ""),
    }));
    anchorsRef.current = next;
    setAnchors((current) => current.length === next.length && current.every((entry, index) => entry.top === next[index]!.top && entry.text === next[index]!.text) ? current : next);
  }, [viewportRef, contentRef]);

  const updateActive = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const list = anchorsRef.current;
    let index = resolveActivePrompt(list.map((anchor) => anchor.top), viewport.scrollTop + viewport.clientHeight * READING_LINE);
    // En bas de la conversation, le dernier message est toujours le message actif.
    if (viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 4) index = Math.max(0, list.length - 1);
    setActive(index);
  }, [viewportRef]);

  useEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;
    const schedule = () => {
      if (frame.current !== null) return;
      frame.current = requestAnimationFrame(() => { frame.current = null; measure(); updateActive(); });
    };
    schedule();
    const resize = new ResizeObserver(schedule);
    resize.observe(content);
    const onScroll = () => updateActive();
    viewport.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      resize.disconnect();
      viewport.removeEventListener("scroll", onScroll);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [viewportRef, contentRef, measure, updateActive, revision]);

  useEffect(() => () => { if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current); }, []);

  // Intention de survol (Paseo) : 150 ms avant le premier aperçu, puis suivi immédiat tant que la souris reste sur la barre.
  const pointAt = (index: number) => {
    if (hoverArmed.current) { setHovered(index); return; }
    if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => {
      hoverTimer.current = null;
      hoverArmed.current = true;
      setHovered(index);
    }, OUTLINE_HOVER_DELAY_MS);
  };
  const leave = () => {
    if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
    hoverArmed.current = false;
    setHovered(null);
  };

  if (anchors.length === 0) return null;

  const attention = hovered ?? focused;

  const jump = (index: number) => {
    const viewport = viewportRef.current;
    const anchor = anchors[index];
    if (!viewport || !anchor) return;
    onJump?.();
    viewport.scrollTo({ top: Math.max(0, anchor.top - 24), behavior: "auto" });
  };

  return (
    <nav
      aria-label="Historique visuel de la conversation"
      role="tablist"
      onPointerLeave={leave}
      className="absolute bottom-[10%] top-[10%] z-20 hidden flex-col items-center justify-center md:flex"
      style={{ left: OUTLINE_RAIL_LEFT, width: OUTLINE_RAIL_WIDTH }}
    >
      {anchors.map((anchor, index) => {
        const isActive = index === active;
        const hasAttention = index === attention;
        const magnification = reducedMotion || attention === null ? 0 : promptTickMagnification(index - attention);
        const size = promptTickSize(isActive, magnification);
        return (
          <div
            key={index}
            className="relative flex shrink basis-2 items-center justify-center"
            style={{ width: OUTLINE_RAIL_WIDTH }}
            onPointerEnter={() => pointAt(index)}
          >
            <button
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-label={`${index + 1} sur ${anchors.length} : ${anchor.text}`}
              onClick={() => { jump(index); setFocused(null); }}
              onFocus={() => setFocused(index)}
              onBlur={() => setFocused((current) => (current === index ? null : current))}
              className="flex h-full w-full cursor-pointer items-center justify-start rounded-md pl-1 outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <span
                className="block rounded-full ease-out [transition-duration:140ms] [transition-property:width,height,background-color]"
                style={{
                  width: size.width,
                  height: size.height,
                  backgroundColor: hasAttention ? "var(--foreground)" : isActive ? "var(--foreground-extra-muted)" : "var(--input)",
                }}
              />
            </button>
            {hasAttention && anchor.text && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 z-30 flex h-12 w-[260px] -translate-y-1/2 items-center rounded-lg border border-border bg-muted px-3 shadow-md"
                style={{ left: OUTLINE_RAIL_WIDTH + 4 }}
              >
                <span className="line-clamp-2 text-[13px] leading-snug text-foreground">{anchor.text}</span>
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
});
