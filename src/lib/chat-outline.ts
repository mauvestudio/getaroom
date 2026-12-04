// « Chat outline » de Paseo (ChatOutlineRail) : constantes et calculs purs, testés.

/** Largeur de la barre et décalage depuis le bord gauche (Paseo : 36 px, SPACING[2] = 8 px). */
export const OUTLINE_RAIL_WIDTH = 36;
export const OUTLINE_RAIL_LEFT = 8;
/** Décalage de la conversation quand la barre est visible, pour ne pas la chevaucher. */
export const OUTLINE_GUTTER_INSET = OUTLINE_RAIL_LEFT + OUTLINE_RAIL_WIDTH;
/**
 * En dessous de cette largeur de panneau, la barre est masquée. Paseo utilise 918 px pour sa propre colonne ;
 * dans getaroom (sidebar + panneau de droite), la conversation fait souvent ~800 px : seuil abaissé à 600 px.
 */
export const OUTLINE_MIN_PANEL_WIDTH = 600;
/** Rayon de l'effet loupe (en nombre de traits). */
export const OUTLINE_MAGNIFY_RADIUS = 3;
/** Délai avant d'activer le survol (évite les aperçus quand la souris ne fait que passer). */
export const OUTLINE_HOVER_DELAY_MS = 150;

/** Effet loupe façon Dock : 1 sur le trait survolé, décroît en cosinus jusqu'à 0 à 3 traits. */
export function promptTickMagnification(distance: number): number {
  const d = Math.abs(distance);
  if (!Number.isFinite(d) || d >= OUTLINE_MAGNIFY_RADIUS) return 0;
  return (1 + Math.cos((Math.PI * d) / OUTLINE_MAGNIFY_RADIUS)) / 2;
}

/** Taille d'un trait (px) : 10 de large (18 s'il est actif), jusqu'à 26 × 4 sous la loupe. */
export function promptTickSize(isActive: boolean, magnification: number): { width: number; height: number } {
  const base = isActive ? 18 : 10;
  return { width: base + magnification * (26 - base), height: 2 + 2 * magnification };
}

/** Message actif : le dernier dont le haut a passé la ligne de lecture. */
export function resolveActivePrompt(tops: readonly number[], readingLine: number): number {
  let active = 0;
  for (let i = 0; i < tops.length; i += 1) if (tops[i]! <= readingLine) active = i;
  return active;
}
