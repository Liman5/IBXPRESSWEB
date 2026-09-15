/**
 * IBXpress – Catalogue des bandeaux dynamiques (badges produit).
 *
 * SOURCE DE VÉRITÉ UNIQUE, partagée par le site web, l'application mobile et
 * l'API : un vendeur choisit un modèle, peut le personnaliser (texte, couleur,
 * emoji, animation) et l'appliquer à tous ses produits ou à un produit précis.
 *
 * Certains bandeaux s'ACTIVENT AUTOMATIQUEMENT, sans intervention du vendeur :
 *   * un produit en promotion reçoit « Vente flash » ;
 *   * un produit en livraison gratuite reçoit « Livraison offerte » ;
 *   * un stock faible reçoit « Plus que N » ;
 *   * une nouveauté reçoit « Nouveau ».
 * Le vendeur peut toujours désactiver ce qu'il n'aime pas, ou écrire son propre
 * texte à la place de celui proposé par défaut.
 */

export type BadgeAnimation = "none" | "pulse" | "shine" | "bounce" | "countdown";

export interface BadgePreset {
  /** Identifiant stable, utilisé en base et par les deux applications. */
  id: string;
  /** Texte par défaut. `{n}` est remplacé par le stock restant. */
  defaultText: string;
  /** Emoji affiché avant le texte (peut être retiré par le vendeur). */
  emoji: string;
  /** Icône Material utilisée quand l'emoji est désactivé. */
  icon: string;
  /** Classes de couleur (fond + texte) côté web. */
  colorClass: string;
  /** Code couleur principal, utilisé par le mobile. */
  hex: string;
  animation: BadgeAnimation;
  /** Priorité d'affichage : le plus petit passe en premier. */
  priority: number;
  /** Règle d'activation automatique (null = le vendeur l'active lui-même). */
  auto: BadgeAutoRule | null;
  /** Libellé lisible dans l'interface de gestion. */
  title: string;
  /** Explication courte pour le vendeur. */
  description: string;
}

export type BadgeAutoRule =
  | "active_promo"
  | "free_shipping"
  | "low_stock"
  | "new_product"
  | "out_of_stock";

export const BADGE_PRESETS: BadgePreset[] = [
  {
    id: "flash_sale",
    title: "Vente flash",
    description: "S'active automatiquement dès qu'une promotion est active sur le produit.",
    defaultText: "Vente flash -{discount}%",
    emoji: "⚡",
    icon: "bolt",
    colorClass: "bg-red-500 text-white",
    hex: "#EF4444",
    animation: "shine",
    priority: 10,
    auto: "active_promo",
  },
  {
    id: "free_delivery",
    title: "Livraison offerte",
    description: "S'active automatiquement sur les produits en livraison gratuite.",
    defaultText: "Livraison offerte",
    emoji: "🚚",
    icon: "local_shipping",
    colorClass: "bg-green-600 text-white",
    hex: "#16A34A",
    animation: "none",
    priority: 20,
    auto: "free_shipping",
  },
  {
    id: "limited_time",
    title: "Offre limitée",
    description: "Affiche un compte à rebours quand la promotion a une date de fin.",
    defaultText: "Offre limitée",
    emoji: "⏳",
    icon: "timer",
    colorClass: "bg-orange-500 text-white",
    hex: "#F97316",
    animation: "countdown",
    priority: 15,
    auto: "active_promo",
  },
  {
    id: "low_stock",
    title: "Stock faible",
    description: "S'active automatiquement quand il reste peu d'unités.",
    defaultText: "Plus que {n}",
    emoji: "🔥",
    icon: "local_fire_department",
    colorClass: "bg-amber-500 text-white",
    hex: "#F59E0B",
    animation: "pulse",
    priority: 30,
    auto: "low_stock",
  },
  {
    id: "new_arrival",
    title: "Nouveauté",
    description: "S'active automatiquement sur les produits récemment publiés.",
    defaultText: "Nouveau",
    emoji: "✨",
    icon: "auto_awesome",
    colorClass: "bg-blue-600 text-white",
    hex: "#2563EB",
    animation: "bounce",
    priority: 40,
    auto: "new_product",
  },
  {
    id: "top_pick",
    title: "Coup de cœur",
    description: "Mis en avant manuellement par le vendeur.",
    defaultText: "Coup de cœur IBXpress",
    emoji: "⭐",
    icon: "star",
    colorClass: "bg-purple-600 text-white",
    hex: "#9333EA",
    animation: "shine",
    priority: 50,
    auto: null,
  },
  {
    id: "local_product",
    title: "Produit local",
    description: "Fabriqué ou produit localement.",
    defaultText: "Produit local",
    emoji: "🇹🇬",
    icon: "public",
    colorClass: "bg-emerald-600 text-white",
    hex: "#059669",
    animation: "none",
    priority: 60,
    auto: null,
  },
  {
    id: "best_price",
    title: "Meilleur prix",
    description: "Prix le plus bas garanti par le vendeur.",
    defaultText: "Meilleur prix",
    emoji: "💰",
    icon: "sell",
    colorClass: "bg-teal-600 text-white",
    hex: "#0D9488",
    animation: "pulse",
    priority: 55,
    auto: null,
  },
  {
    id: "handmade",
    title: "Fait main",
    description: "Article fabriqué à la main.",
    defaultText: "Fait main",
    emoji: "🧵",
    icon: "handyman",
    colorClass: "bg-rose-500 text-white",
    hex: "#F43F5E",
    animation: "none",
    priority: 65,
    auto: null,
  },
  {
    id: "eco_friendly",
    title: "Éco-responsable",
    description: "Produit durable ou recyclable.",
    defaultText: "Éco-responsable",
    emoji: "🌱",
    icon: "eco",
    colorClass: "bg-lime-600 text-white",
    hex: "#65A30D",
    animation: "none",
    priority: 70,
    auto: null,
  },
];

export const BADGE_PRESET_IDS = BADGE_PRESETS.map((preset) => preset.id);

export function findBadgePreset(id: unknown): BadgePreset | null {
  if (typeof id !== "string") return null;
  return BADGE_PRESETS.find((preset) => preset.id === id) ?? null;
}

/** Seuil (en unités) au-dessous duquel le bandeau « stock faible » s'active. */
export const LOW_STOCK_THRESHOLD = 5;

/** Ancienneté (en jours) au-dessous de laquelle un produit est « nouveau ». */
export const NEW_PRODUCT_DAYS = 14;

export const BADGE_ANIMATIONS: BadgeAnimation[] = ["none", "pulse", "shine", "bounce", "countdown"];
