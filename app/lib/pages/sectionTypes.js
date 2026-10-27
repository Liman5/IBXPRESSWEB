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

/**
 * OÙ TOMBE CHAQUE EMPLACEMENT DE LA RÉGIE.
 *
 * Miroir EXACT du `CASE` de `banner_campaigns_tick` (migration 82) : quand une
 * campagne payée est publiée, elle atterrit dans l'un des emplacements de page
 * ci-dessus. C'est ce lien qui unit :
 *   * les annonces de l'administration (migration 42) ;
 *   * les parrainages de vendeurs validés (migration 42) ;
 *   * les campagnes payées de la régie (migration 82).
 * Les trois alimentent LES MÊMES emplacements : une seule mise en page suffit.
 *
 * Si ce tableau change, changez aussi le CASE correspondant dans le SQL.
 */
export const PLACEMENT_TO_SECTION = {
  HOME_HERO: "top",
  HOME_SECONDARY: "mid",
  PRODUCT_BANNER: "sponsored",
  SHOP_BANNER: "top",
  MOBILE_HERO: "top",
  // Page CATÉGORIES (migration 87) : elle n'avait aucun emplacement.
  CATEGORY_BANNER: "top",
  CATEGORY_INLINE: "mid",
};

/** Emplacement de page où tombe un code de la régie (repli : bas de page). */
export function sectionForPlacementCode(code) {
  return PLACEMENT_TO_SECTION[String(code ?? "")] ?? "bottom";
}

/** Codes de la régie qui alimentent un emplacement de page donné. */
export function regieCodesForSection(sectionKey) {
  return Object.entries(PLACEMENT_TO_SECTION)
    .filter(([, target]) => target === sectionKey)
    .map(([code]) => code);
}

/** Nature du contenu d'une section. */
export const SECTION_KINDS = [
  "hero",
  "banner",
  "promo",
  "deals",
  "products",
  "categories",
  "shops",
  "category_rows",
];

export const SECTION_KIND_LABELS = {
  hero: "Composition vedette (1 grande + 1 moyenne + 2 petites)",
  banner: "Bannière",
  promo: "Bloc mixte (bannière + promotions)",
  deals: "Promotions avec compte à rebours",
  products: "Grille de produits",
  categories: "Catégories",
  shops: "Boutiques",
  category_rows: "Rayons par catégorie",
};

/**
 * COMPOSITION VEDETTE (« bento ») : une grande bannière à gauche, une moyenne en
 * haut à droite, deux petites en bas à droite — la disposition des grands
 * marketplaces. Chaque case lit un EMPLACEMENT de la régie : c'est
 * l'administration qui décide ce qui va où, sans toucher au code.
 */
export const HERO_SLOTS = ["main", "side", "smallA", "smallB"];

export const HERO_SLOT_LABELS = {
  main: "Grande bannière (carrousel, à gauche)",
  side: "Bannière moyenne (haut à droite)",
  smallA: "Petite bannière (bas à droite, 1)",
  smallB: "Petite bannière (bas à droite, 2)",
};

/** Emplacement de la régie attribué par défaut à chaque case de la vedette. */
export const HERO_SLOT_DEFAULT_PLACEMENT = {
  main: "top",
  side: "sponsored",
  smallA: "trending",
  smallB: "new_products",
};

/** Style des tuiles de catégories. */
export const TILE_STYLES = ["card", "circle"];

export const TILE_STYLE_LABELS = {
  card: "Carte photo (grande image, nom dessous)",
  circle: "Pastille ronde (icône ou photo)",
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
  // Mélange de PLUSIEURS catégories : un produit de chaque, à tour de rôle.
  "mixed",
  "category",
  "auto",
  "manual",
];

export const PRODUCT_SOURCE_LABELS = {
  top_rated: "Les mieux notés",
  new: "Nouveautés (plus récents)",
  trending: "Meilleures ventes",
  promo: "En promotion (remise réelle)",
  sponsored: "Produits sponsorisés",
  mixed: "Mélange de catégories (mixte)",
  category: "D'une catégorie précise",
  auto: "Sélection automatique (critères)",
  manual: "Sélection manuelle",
};

/** Durées de rotation proposées (ms). */
export const ROTATION_MS = { min: 2000, max: 30000, fallback: 6000 };

/** Animations de rotation d'une bannière. */
export const BANNER_ANIMATIONS = ["slide", "fade", "none"];

export const BANNER_ANIMATION_LABELS = {
  slide: "Glissement (défilement latéral)",
  fade: "Fondu (superposition)",
  none: "Aucune (bannière fixe)",
};

/** Bornes des critères de la sélection automatique. */
export const CRITERIA_LIMITS = {
  minRating: { min: 0, max: 5, fallback: 0 },
  minDiscount: { min: 0, max: 90, fallback: 0 },
  maxPrice: { min: 0, max: 100000000, fallback: 0 },
};

/** Valeurs possibles pour « sélection automatique », bornées. */
export function sanitizeCriteria(source) {
  return {
    minRating: clamp(source.minRating, CRITERIA_LIMITS.minRating),
    minDiscount: clamp(source.minDiscount, CRITERIA_LIMITS.minDiscount),
    maxPrice: clamp(source.maxPrice, CRITERIA_LIMITS.maxPrice),
    onlyInStock: source.onlyInStock !== false,
  };
}


export const SECTION_LAYOUTS = ["grid", "row", "carousel"];

export const SECTION_LAYOUT_LABELS = {
  grid: "Grille",
  row: "Rangée (défilement horizontal)",
  carousel: "Carrousel",
};

/**
 * Où la section s'insère dans une page qui contient déjà une grille de produits
 * (catégorie, boutique) : c'est ce qui permet « une bannière ENTRE deux grilles ».
 * Sur l'accueil, les sections s'enchaînent dans l'ordre et ce réglage est ignoré.
 */
export const SECTION_SLOTS = ["before", "between", "after"];

export const SECTION_SLOT_LABELS = {
  before: "Avant la grille de produits",
  between: "Entre deux grilles de produits",
  after: "Après la grille de produits",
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

  // Point d'insertion (utile sur une page qui contient déjà une grille).
  settings.slot = oneOf(source.slot, SECTION_SLOTS, "after");

  /*
   * ESPACEMENT : nombre de produits affichés AVANT cette section quand la page
   * contient déjà une grille (catégorie, boutique). C'est ce qui permet de dire
   * « la bannière arrive après 8 produits », puis 8 autres, etc.
   */
  settings.productsBefore = clamp(source.productsBefore ?? 8, {
    min: 2,
    max: 24,
    fallback: 8,
  });

  if (kind === "banner" || kind === "promo") {
    settings.placement = oneOf(source.placement, BANNER_PLACEMENTS, "top");
    if (kind === "banner") {
      settings.maxHeight = clamp(source.maxHeight, LIMITS.maxHeight);
    } else {
      settings.maxHeight = clamp(source.maxHeight ?? 260, LIMITS.maxHeight);
    }
    // ANIMATION : comment les bannières de cet emplacement se succèdent.
    settings.animation = oneOf(source.animation, BANNER_ANIMATIONS, "slide");
    settings.rotationMs = clamp(source.rotationMs ?? ROTATION_MS.fallback, {
      min: ROTATION_MS.min,
      max: ROTATION_MS.max,
      fallback: ROTATION_MS.fallback,
    });
  }

  /*
   * COMPOSITION VEDETTE : chacune des quatre cases lit un EMPLACEMENT de la
   * régie. `maxHeight` est la hauteur de la GRANDE bannière ; les autres cases
   * en dérivent, ce qui garantit des cases alignées sur une même ligne.
   */
  if (kind === "hero") {
    settings.maxHeight = clamp(source.maxHeight ?? 300, LIMITS.maxHeight);
    settings.animation = oneOf(source.animation, BANNER_ANIMATIONS, "slide");
    settings.rotationMs = clamp(source.rotationMs ?? ROTATION_MS.fallback, {
      min: ROTATION_MS.min,
      max: ROTATION_MS.max,
      fallback: ROTATION_MS.fallback,
    });
    for (const slot of HERO_SLOTS) {
      // "" = « Aucune » : la case reste VIDE (on ne réutilise pas de force une
      // bannière déjà affichée ailleurs dans la page).
      settings[slot] = oneOf(source[slot], ["", ...BANNER_PLACEMENTS], HERO_SLOT_DEFAULT_PLACEMENT[slot]);
    }
    /* Sur téléphone : afficher (ou non) une fiche produit carrée à côté du
       carrousel. Sans produit disponible, elle disparaît de toute façon. */
    settings.showProductTile = source.showProductTile !== false;
  }

  if (kind === "products" || kind === "promo" || kind === "deals") {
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
    if (settings.productSource === "auto") {
      // Critères de sélection automatique (note minimale, remise minimale, prix
      // plafond). Bornés : une saisie extrême ne peut pas vider une section.
      settings.criteria = sanitizeCriteria(source.criteria ?? {});
    }
    if (kind === "deals") {
      // Fin de la promotion : sert au COMPTE À REBOURS. Une date illisible est
      // ignorée (aucun décompte affiché) plutôt que d'afficher un faux minuteur.
      const endsAt = typeof source.endsAt === "string" ? source.endsAt.trim().slice(0, 40) : "";
      settings.endsAt =
        endsAt && !Number.isNaN(new Date(endsAt).getTime()) ? endsAt : null;
    }
  }

  if (kind === "categories") {
    settings.categoryLimit = clamp(source.categoryLimit, LIMITS.categoryLimit);
    settings.showImages = source.showImages !== false;
    settings.tileStyle = oneOf(source.tileStyle, TILE_STYLES, "card");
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

/**
 * BANNIÈRE « ENTRE LES PRODUITS » : où l'insérer, et après combien d'articles.
 *
 * C'est la règle qui ESPACE les bannières : « N produits, la bannière, le
 * reste ». Elle s'applique dès qu'une bannière indique un nombre de produits
 * avant elle — pas seulement quand on choisit explicitement « entre deux
 * grilles ». Autrement le nombre saisi était stocké puis IGNORÉ, et deux
 * bannières se retrouvaient collées l'une à l'autre.
 *
 * Hôte = la grille de produits la PLUS PROCHE : celle qui précède, sinon celle
 * qui suit. Une même grille peut accueillir plusieurs bannières : elles sont
 * alors découpées l'une après l'autre (N produits, bannière, N produits…).
 *
 * Retourne :
 *   * `injections` : [{ hostId, list: [{ banner, count }] }] ;
 *   * `consumed`   : identifiants des bannières déjà affichées à l'intérieur
 *     (leur section ne doit donc PAS être rendue une seconde fois).
 */
export function bannerInjections(sections) {
  const visible = (Array.isArray(sections) ? sections : []).filter(
    (section) => section && section.isEnabled !== false,
  );

  const byHost = new Map();
  const consumed = new Set();

  for (let index = 0; index < visible.length; index += 1) {
    const banner = visible[index];
    const config = banner?.settings ?? {};

    if (banner?.kind !== "banner") continue;
    // « Avant la grille » : la bannière reste en tête, rien à découper.
    if (config.slot === "before") continue;

    const count = Math.min(24, Math.max(2, Number(config.productsBefore) || 8));

    /*
     * Hôte = la grille de produits la PLUS PROCHE, en s'éloignant pas à pas :
     * la précédente est préférée, sinon la suivante, puis deux plus loin, etc.
     * Indispensable quand deux bannières se suivent : la seconde n'est pas une
     * grille, la recherche continue donc jusqu'aux produits.
     */
    let host = null;
    for (let distance = 1; distance < visible.length && !host; distance += 1) {
      const before = visible[index - distance];
      const after = visible[index + distance];
      host = (before?.kind === "products" ? before : null) ?? (after?.kind === "products" ? after : null);
    }
    // Aucune grille de produits sur la page : la bannière garde sa place.
    if (!host) continue;

    if (!byHost.has(host.id)) byHost.set(host.id, []);
    byHost.get(host.id).push({ banner, count });
    consumed.add(banner.id);
  }

  return {
    injections: [...byHost.entries()].map(([hostId, list]) => ({ hostId, list })),
    consumed,
  };
}

/* ───────────────────────────────── Sections : lecture / écriture ───────────── */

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
    case "hero":
      // La vedette n'a plus de contenu dès qu'AUCUNE de ses cases n'a de bannière.
      return Array.isArray(data?.heroCells) ? data.heroCells.length > 0 : banners.length > 0;
    case "promo":
      return banners.length > 0 || products.length > 0;
    case "products":
      return products.length > 0;
    case "deals":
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

/** Composition par défaut d'une page CATÉGORIE : deux emplacements de bannière
 *  (dont un ENTRE deux grilles de produits) et les produits sponsorisés. */
export const DEFAULT_CATEGORY_SECTIONS = [
  { key: "category_top_banner", label: "Bannière de la catégorie", kind: "banner", settings: { placement: "top", maxHeight: 260, slot: "before" } },
  { key: "category_between_banner", label: "Bannière entre les produits", kind: "banner", settings: { placement: "mid", maxHeight: 220, slot: "between" } },
  { key: "category_sponsored", label: "Produits sponsorisés", kind: "products", settings: { productSource: "sponsored", productLimit: 8, layout: "row", slot: "after" } },
];

/** Composition par défaut d'une FICHE PRODUIT : un seul emplacement, pour ne
 *  jamais gêner l'achat. */
export const DEFAULT_PRODUCT_SECTIONS = [
  { key: "product_banner", label: "Bannière de la fiche produit", kind: "banner", settings: { placement: "sponsored", maxHeight: 220, slot: "after" } },
];

/** Composition par défaut d'une BOUTIQUE vendeur : une bannière au-dessus des
 *  produits, puis une promotion de ses articles. */
export const DEFAULT_SHOP_SECTIONS = [
  { key: "shop_top_banner", label: "Bannière de la boutique", kind: "banner", settings: { placement: "top", maxHeight: 240, slot: "before" } },
  { key: "shop_deals", label: "Promotions de la boutique", kind: "deals", settings: { productSource: "promo", productLimit: 8, layout: "row", slot: "after" } },
];

/** Sections par défaut d'une page, avec identifiants stables (utilisables sans
 *  base : la page garde ainsi sa composition même sans migration). */
export function defaultSections(page = "home") {
  const source =
    page === "home"
      ? DEFAULT_HOME_SECTIONS
      : page === "category"
        ? DEFAULT_CATEGORY_SECTIONS
        : page === "product"
          ? DEFAULT_PRODUCT_SECTIONS
          : page === "shop"
            ? DEFAULT_SHOP_SECTIONS
            : [];

  return withPositions(
    source.map((section, index) => ({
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
  { kind: "hero", label: "Composition vedette (1 grande + 1 moyenne + 2 petites)", settings: { maxHeight: 300 } },
  { kind: "banner", label: "Bannière", settings: { placement: "mid", maxHeight: 220 } },
  { kind: "promo", label: "Tendances et promotions", settings: { placement: "trending", productSource: "promo", productLimit: 8, layout: "row" } },
  { kind: "deals", label: "Promotions avec compte à rebours", settings: { productSource: "promo", productLimit: 8, layout: "row" } },
  { kind: "products", label: "Grille de produits", settings: { productSource: "new", productLimit: 10, layout: "grid", columns: 5 } },
  { kind: "categories", label: "Top catégories", settings: { categoryLimit: 8, showImages: true, tileStyle: "card" } },
  { kind: "shops", label: "Boutiques", settings: { shopLimit: 8 } },
  { kind: "category_rows", label: "Rayons par catégorie", settings: { rowCount: 3, productLimit: 10 } },
];
