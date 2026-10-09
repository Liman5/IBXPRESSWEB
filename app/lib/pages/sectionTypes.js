/**
 * IBXpress – Organisation des pages : règles PURES et partagées.
 *
 * Ce module ne touche ni au réseau ni à la base : il décrit ce qu'est une
 * section de page, ce qu'elle peut contenir, et il normalise ce que renvoie le
 * serveur. Il est utilisé par la page d'accueil ET par l'administration : les
 * deux ne peuvent donc pas diverger.
 *
 * Régle de conception : `settings.placement` référence un emplacement
 * publicitaire EXISTANT du marketplace (`top`, `mid`, `sponsored`, …) — ce sont
 * exactement les valeurs écrites par le moteur de la régie. On ne reconstruit
 * donc pas la régie : on décide simplement où la page lit chaque emplacement.
 */

/** Nature du contenu d'une section. */
export const SECTION_KINDS = ["banner", "promo", "products", "categories", "shops", "category_rows"];

export const SECTION_KIND_LABELS = {
  banner: "Bannière",
  promo: "Bloc mixte (bannière + promotions)",
  products: "Grille de produits",
  categories: "Catégories",
  shops: "Boutiques",
  category_rows: "Rayons par catégorie",
};

/**
 * Emplacements publicitaires déjà produits par le moteur de la régie
 * (`banner_campaigns_tick`). L'administration choisit celui que la section
 * affiche : une bannière payée devient donc visible sans toucher au code.
 */
export const BANNER_PLACEMENTS = [
  "top",
  "sponsored",
  "trending",
  "new_products",
  "top_categories",
  "mid",
  "random_category",
  "bottom",
];

export const BANNER_PLACEMENT_LABELS = {
  top: "Haut de page (bannière principale)",
  sponsored: "Produits sponsorisés",
  trending: "Tendances",
  new_products: "Nouveautés",
  top_categories: "Top catégories",
  mid: "Milieu de page (bannière intermédiaire)",
  random_category: "Rayons par catégorie",
  bottom: "Bas de page",
};

/** Sur quoi le contenu d'une section est choisi (jamais inventé). */
export const PRODUCT_SOURCES = [
  "top_rated",
  "new",
  "trending",
  "promo",
  "sponsored",
  "category",
  "manual",
];

export const PRODUCT_SOURCE_LABELS = {
  top_rated: "Les mieux notés",
  new: "Nouveautés (plus récents)",
  trending: "Meilleures ventes",
  promo: "En promotion (remise réelle)",
  sponsored: "Produits sponsorisés",
  category: "D'une catégorie précise",
  manual: "Sélection manuelle",
};

export const SECTION_LAYOUTS = ["grid", "row", "carousel"];

export const SECTION_LAYOUT_LABELS = {
  grid: "Grille",
  row: "Rangée (défilement horizontal)",
  carousel: "Carrousel",
};

/** Bornes de sécurité : une mauvaise saisie ne peut pas casser une page. */
export const LIMITS = {
  productLimit: { min: 1, max: 40, fallback: 10 },
  categoryLimit: { min: 1, max: 24, fallback: 8 },
  shopLimit: { min: 1, max: 24, fallback: 8 },
  columns: { min: 2, max: 6, fallback: 5 },
  rowCount: { min: 1, max: 6, fallback: 3 },
  maxHeight: { min: 120, max: 520, fallback: 260 },
};

/** Pages que l'administration peut organiser. */
export const SECTION_PAGES = ["home", "category", "product", "shop", "vendors"];

export const SECTION_PAGE_LABELS = {
  home: "Accueil",
  category: "Catégories",
  product: "Fiche produit",
  shop: "Boutique vendeur",
  vendors: "Annuaire des boutiques",
};

function clamp(value, { min, max, fallback }) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

const oneOf = (value, allowed, fallback) =>
  typeof value === "string" && allowed.includes(value) ? value : fallback;

/**
 * Nettoie la configuration d'une section : on ne conserve QUE les clés utiles au
 * type, avec des valeurs bornées. Une configuration incohérente ne peut donc pas
 * produire une page cassée.
 */
export function sanitizeSettings(kind, raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const settings = {};

  if (kind === "banner" || kind === "promo") {
    settings.placement = oneOf(source.placement, BANNER_PLACEMENTS, "top");
    if (kind === "banner") {
      settings.maxHeight = clamp(source.maxHeight, LIMITS.maxHeight);
    } else {
      settings.maxHeight = clamp(source.maxHeight ?? 260, LIMITS.maxHeight);
    }
  }

  if (kind === "products" || kind === "promo") {
    settings.productSource = oneOf(source.productSource, PRODUCT_SOURCES, "new");
    settings.productLimit = clamp(source.productLimit, LIMITS.productLimit);
    settings.layout = oneOf(source.layout, SECTION_LAYOUTS, "grid");
    if (settings.layout === "grid") {
      settings.columns = clamp(source.columns, LIMITS.columns);
    }
    if (settings.productSource === "category") {
      settings.category = typeof source.category === "string" ? source.category.slice(0, 80) : "";
    }
    if (settings.productSource === "manual") {
      settings.productIds = Array.isArray(source.productIds)
        ? source.productIds.filter((id) => typeof id === "string").slice(0, 40)
        : [];
    }
  }

  if (kind === "categories") {
    settings.categoryLimit = clamp(source.categoryLimit, LIMITS.categoryLimit);
    settings.showImages = source.showImages !== false;
  }

  if (kind === "shops") {
    settings.shopLimit = clamp(source.shopLimit, LIMITS.shopLimit);
  }

  if (kind === "category_rows") {
    settings.rowCount = clamp(source.rowCount, LIMITS.rowCount);
    settings.productLimit = clamp(source.productLimit, LIMITS.productLimit);
  }

  return settings;
}

/* ───────────────────────── Sections : lecture / écriture ───────────────────── */

/** Ligne `page_sections` (base) → forme utilisée par l'interface. */
export function normalizeSection(row) {
  if (!row || typeof row !== "object") return null;
  const kind = oneOf(row.kind, SECTION_KINDS, "banner");
  return {
    id: String(row.id ?? ""),
    page: oneOf(row.page, SECTION_PAGES, "home"),
    pageRef: typeof row.page_ref === "string" ? row.page_ref : "",
    key:
      typeof row.section_key === "string"
        ? row.section_key
        : typeof row.key === "string"
          ? row.key
          : "",
    label: typeof row.label === "string" && row.label.trim() ? row.label.trim() : "Section",
    kind,
    position: Number.isFinite(Number(row.position)) ? Math.trunc(Number(row.position)) : 0,
    isEnabled: row.is_enabled !== false,
    settings: sanitizeSettings(kind, row.settings),
  };
}

/** Liste de lignes → sections triées par ordre d'affichage. */
export function normalizeSections(rows) {
  const list = Array.isArray(rows) ? rows.map(normalizeSection).filter(Boolean) : [];
  return withPositions(list.sort((a, b) => a.position - b.position));
}

/** Renumérote les positions de 1..n (l'affichage ne dépend jamais de trous). */
export function withPositions(sections) {
  return sections.map((section, index) => ({ ...section, position: index + 1 }));
}

/** Déplace une section d'un rang (delta=-1 monte, +1 descend). */
export function moveSection(sections, id, delta) {
  const list = [...sections];
  const index = list.findIndex((section) => section.id === id);
  if (index < 0) return sections;
  const target = index + delta;
  if (target < 0 || target >= list.length) return sections;
  const [moved] = list.splice(index, 1);
  list.splice(target, 0, moved);
  return withPositions(list);
}

/** Active / désactive une section (elle reste configurable, mais invisible). */
export function toggleSection(sections, id, isEnabled) {
  return sections.map((section) =>
    section.id === id
      ? { ...section, isEnabled: typeof isEnabled === "boolean" ? isEnabled : !section.isEnabled }
      : section,
  );
}

/** Applique une modification partielle à une section (nom, type, réglages). */
export function updateSection(sections, id, patch) {
  return sections.map((section) => {
    if (section.id !== id) return section;
    const kind = oneOf(patch.kind, SECTION_KINDS, section.kind);
    return {
      ...section,
      label: typeof patch.label === "string" && patch.label.trim() ? patch.label.trim() : section.label,
      kind,
      isEnabled: typeof patch.isEnabled === "boolean" ? patch.isEnabled : section.isEnabled,
      settings: sanitizeSettings(kind, { ...section.settings, ...(patch.settings ?? {}) }),
    };
  });
}

/** Sections publiques uniquement (l'ordre est conservé). */
export function visibleSections(sections) {
  return sections.filter((section) => section.isEnabled);
}

/** Une section a-t-elle un contenu à montrer ? (évite les titres vides.) */
export function sectionHasContent(section, data) {
  const { banners = [], products = [], categories = [], shops = [], rows = [] } = data ?? {};
  switch (section.kind) {
    case "banner":
      return banners.length > 0;
    case "promo":
      return banners.length > 0 || products.length > 0;
    case "products":
      return products.length > 0;
    case "categories":
      return categories.length > 0;
    case "shops":
      return shops.length > 0;
    case "category_rows":
      return rows.length > 0;
    default:
      return false;
  }
}

/* ───────────────────── Composition par défaut de l'accueil ─────────────────── */

/**
 * Miroir EXACT de l'ordre enregistré par `84_page_sections.sql`. Il sert de
 * repli si la migration n'a pas encore été exécutée : la page d'accueil garde
 * ainsi sa composition au lieu de devenir vide.
 */
export const DEFAULT_HOME_SECTIONS = [
  { key: "main_banner", label: "Bannière principale", kind: "banner", settings: { placement: "top", maxHeight: 380 } },
  { key: "recommended", label: "Produits recommandés", kind: "products", settings: { productSource: "top_rated", productLimit: 10, layout: "grid", columns: 5 } },
  { key: "trending_deals", label: "Tendances et promotions", kind: "promo", settings: { placement: "trending", productSource: "promo", productLimit: 8, layout: "row" } },
  { key: "top_categories", label: "Top catégories", kind: "categories", settings: { categoryLimit: 8, showImages: true } },
  { key: "mid_banner", label: "Bannière intermédiaire", kind: "banner", settings: { placement: "mid", maxHeight: 220 } },
  { key: "new_arrivals", label: "Nouveautés", kind: "products", settings: { productSource: "new", productLimit: 10, layout: "grid", columns: 5 } },
  { key: "sponsored_products", label: "Produits sponsorisés", kind: "products", settings: { productSource: "sponsored", productLimit: 8, layout: "row" } },
  { key: "shops", label: "Boutiques officielles", kind: "shops", settings: { shopLimit: 8 } },
  { key: "category_rows", label: "Rayons par catégorie", kind: "category_rows", settings: { rowCount: 3, productLimit: 10 } },
  { key: "bottom_banner", label: "Bannière de bas de page", kind: "banner", settings: { placement: "bottom", maxHeight: 220 } },
];

/** Sections par défaut, avec identifiants stables (utilisables sans base). */
export function defaultSections(page = "home") {
  if (page !== "home") return [];
  return withPositions(
    DEFAULT_HOME_SECTIONS.map((section, index) => ({
      id: `default-${section.key}`,
      page,
      pageRef: "",
      key: section.key,
      label: section.label,
      kind: section.kind,
      position: index + 1,
      isEnabled: true,
      settings: sanitizeSettings(section.kind, section.settings),
    })),
  );
}

/** Modèles proposés à l'admin quand il ajoute une section. */
export const SECTION_TEMPLATES = [
  { kind: "banner", label: "Bannière", settings: { placement: "mid", maxHeight: 220 } },
  { kind: "promo", label: "Tendances et promotions", settings: { placement: "trending", productSource: "promo", productLimit: 8, layout: "row" } },
  { kind: "products", label: "Grille de produits", settings: { productSource: "new", productLimit: 10, layout: "grid", columns: 5 } },
  { kind: "categories", label: "Top catégories", settings: { categoryLimit: 8, showImages: true } },
  { kind: "shops", label: "Boutiques", settings: { shopLimit: 8 } },
  { kind: "category_rows", label: "Rayons par catégorie", settings: { rowCount: 3, productLimit: 10 } },
];
