/**
 * IBXpress – FORMATS et TAILLES des bannières (règles pures).
 *
 * POURQUOI CE FICHIER
 *   Personne ne peut deviner « 1200 × 400 ». L'administration choisit donc un
 *   FORMAT NOMMÉ (avec son usage), et une TAILLE D'AFFICHAGE par boutons (XS → XL).
 *   Les valeurs restent de vrais pixels, mais elles ne sont jamais à inventer.
 *
 * Les formats proposés sont les proportions réellement utilisées par les
 * marketplaces : un bandeau très large (6:1) pour « entre deux sections », un
 * format plus haut (3:1) pour une bannière principale.
 */

export interface BannerFormat {
  id: string;
  label: string;
  width: number;
  height: number;
  /** Où ce format est prévu : affiché dans l'écran d'administration. */
  usage: string;
}

export const BANNER_FORMATS: BannerFormat[] = [
  { id: "hero", label: "Bannière principale", width: 1200, height: 400, usage: "Accueil — le grand bandeau du haut" },
  { id: "wide", label: "Bannière large", width: 1600, height: 300, usage: "Grands écrans — bandeau pleine largeur" },
  { id: "secondary", label: "Bannière secondaire", width: 1200, height: 300, usage: "Accueil — sous les catégories" },
  { id: "compact", label: "Bandeau compact", width: 1200, height: 200, usage: "Entre deux sections de produits" },
  { id: "category", label: "Bannière de catégorie", width: 1200, height: 250, usage: "Page d'une catégorie" },
  { id: "product", label: "Bandeau de fiche produit", width: 1000, height: 250, usage: "Sous les informations d'achat" },
  { id: "shop", label: "Bandeau de boutique", width: 1000, height: 300, usage: "En tête d'une boutique vendeur" },
  { id: "mobile_hero", label: "Mobile — bannière principale", width: 750, height: 400, usage: "Téléphone — plein largeur" },
  { id: "mobile_compact", label: "Mobile — bandeau compact", width: 750, height: 250, usage: "Téléphone — bandeau court" },
  { id: "square", label: "Encart carré", width: 600, height: 600, usage: "Bloc latéral ou encart" },
];

/** Tailles d'affichage proposées par boutons (hauteur réelle en pixels). */
export const DISPLAY_SCALES = [
  { id: "xs", label: "XS", height: 120 },
  { id: "s", label: "S", height: 160 },
  { id: "m", label: "M", height: 220 },
  { id: "l", label: "L", height: 300 },
  { id: "xl", label: "XL", height: 380 },
];

/** Bornes réelles acceptées (miroir de la contrainte SQL : 100–4000 / 60–4000). */
export const FORMAT_LIMITS = {
  width: { min: 200, max: 2400 },
  height: { min: 100, max: 1200 },
};

export function formatPreset(id: string): BannerFormat | null {
  return BANNER_FORMATS.find((format) => format.id === id) ?? null;
}

/** Format correspondant EXACTEMENT à ces dimensions (sinon null). */
export function matchingFormat(width: unknown, height: unknown): BannerFormat | null {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isFinite(w) || !Number.isFinite(h)) return null;
  return BANNER_FORMATS.find((format) => format.width === w && format.height === h) ?? null;
}

/** Étiquette de proportion : « 3:1 », « 6:1 »… (lisible par tout le monde). */
export function ratioLabel(width: unknown, height: unknown): string {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return "—";
  const ratio = w / h;
  // Un rapport entier (3:1) se lit mieux qu'un nombre à virgule.
  for (const value of [1, 2, 3, 4, 5, 6, 8]) {
    if (Math.abs(ratio - value) < 0.05) return `${value}:1`;
  }
  return `${ratio.toFixed(2)}:1`;
}

/** Hauteur d'affichage de la taille la plus proche (pour les boutons XS…XL). */
export function scaleForHeight(height: unknown): string {
  const value = Number(height);
  if (!Number.isFinite(value)) return "m";
  let best = DISPLAY_SCALES[2];
  for (const scale of DISPLAY_SCALES) {
    if (Math.abs(scale.height - value) < Math.abs(best.height - value)) best = scale;
  }
  return best.id;
}

export function heightForScale(id: unknown): number {
  const scale = DISPLAY_SCALES.find((entry) => entry.id === id);
  return scale ? scale.height : DISPLAY_SCALES[2].height;
}

/**
 * Dimensionne une image au format demandé, sans jamais la déformer ni la rogner :
 * on renvoie la taille du CONTENEUR (largeur disponible × hauteur d'affichage)
 * et le comportement de l'image (`contain`). Sert aux aperçus.
 */
export function previewBox(availableWidth: number, maxHeight: number) {
  const width = Math.max(1, Math.round(Number(availableWidth) || 1));
  const height = Math.max(1, Math.round(Number(maxHeight) || 1));
  return { width, height };
}
