/**
 * IBXpress – Organisation des pages : règles pures.
 *
 * Ces tests protègent la règle la plus importante pour le vendeur et l'acheteur :
 *   * l'ORDRE enregistré par l'administration est celui qui s'affiche ;
 *   * une section désactivée ne s'affiche jamais ;
 *   * une REMISE affichée vient toujours des prix réels du produit — jamais d'un
 *     pourcentage inventé ;
 *   * une source vide ne produit pas de section vide.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_HOME_SECTIONS,
  defaultSections,
  moveSection,
  normalizeSections,
  regieCodesForSection,
  sanitizeSettings,
  sectionForPlacementCode,
  sectionHasContent,
  toggleSection,
  updateSection,
  visibleSections,
  withPositions,
} from "../../app/lib/pages/sectionTypes";

import {
  discountLabel,
  discountPercent,
  pickCategoryRows,
  pickProducts,
} from "../../app/lib/pages/sectionProducts";

/** Forme minimale d'une section, côté test (les modules testés sont en JS). */
type SectionRow = {
  id: string;
  key?: string;
  label?: string;
  isEnabled?: boolean;
  position?: number;
  kind?: string;
  settings?: Record<string, unknown>;
};

type IdRow = { id: string };

const product = (over: Record<string, unknown>) => ({
  id: "p1",
  name: "Produit",
  price: 1000,
  originalPrice: null,
  discount: 0,
  rating: 0,
  sold: 0,
  stock: 10,
  category: "Electronics",
  createdAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

/* ───────────────────────────── Composition ────────────────────────────────── */

test("l'ordre par défaut suit exactement la migration 84", () => {
  assert.deepEqual(
    DEFAULT_HOME_SECTIONS.map((section) => section.key),
    [
      "main_banner",
      "recommended",
      "trending_deals",
      "top_categories",
      "mid_banner",
      "new_arrivals",
      "sponsored_products",
      "shops",
      "category_rows",
      "bottom_banner",
    ],
  );
});

test("normalizeSections : tri par position et renumérotation 1..n", () => {
  const sections = normalizeSections([
    { id: "b", section_key: "mid_banner", label: "Mi", kind: "banner", position: 9, settings: {} },
    { id: "a", section_key: "main_banner", label: "Haut", kind: "banner", position: 2, settings: {} },
  ]) as SectionRow[];
  assert.deepEqual(
    sections.map((section) => section.id),
    ["a", "b"],
  );
  assert.deepEqual(
    sections.map((section) => section.position),
    [1, 2],
  );
});

test("moveSection : monter, descendre, et rien hors limites", () => {
  const list = withPositions([
    { id: "1", label: "Un" },
    { id: "2", label: "Deux" },
    { id: "3", label: "Trois" },
  ]) as SectionRow[];

  assert.deepEqual(
    (moveSection(list, "2", -1) as SectionRow[]).map((section) => section.id),
    ["2", "1", "3"],
  );
  assert.deepEqual(
    (moveSection(list, "2", 1) as SectionRow[]).map((section) => section.id),
    ["1", "3", "2"],
  );
  // Hors limites : la liste ne bouge pas.
  assert.deepEqual(
    (moveSection(list, "1", -1) as SectionRow[]).map((section) => section.id),
    ["1", "2", "3"],
  );
  assert.deepEqual(
    (moveSection(list, "3", 1) as SectionRow[]).map((section) => section.id),
    ["1", "2", "3"],
  );
});

test("une section désactivée est invisible sur la page", () => {
  const list = withPositions([
    { id: "1", isEnabled: true, label: "A" },
    { id: "2", isEnabled: false, label: "B" },
  ]) as SectionRow[];
  assert.deepEqual(
    (visibleSections(list) as SectionRow[]).map((section) => section.label),
    ["A"],
  );
  const toggled = (toggleSection(list, "2") as SectionRow[]).find((section) => section.id === "2");
  assert.equal(toggled?.isEnabled, true);
});

test("updateSection : le nom vide ne remplace pas un nom existant", () => {
  const list = withPositions([{ id: "1", label: "Promotions", kind: "products", settings: {} }]) as SectionRow[];
  const same = updateSection(list, "1", { label: "   " }) as SectionRow[];
  assert.equal(same[0].label, "Promotions");
});

/* ────────────────────────── Bornes de configuration ──────────────────────── */

test("une configuration incohérente est ramenée dans les bornes", () => {
  const settings = sanitizeSettings("products", {
    productSource: "inconnue",
    productLimit: 9999,
    layout: "diagonale",
    columns: -5,
  });
  assert.equal(settings.productSource, "new");
  assert.equal(settings.productLimit, 40);
  assert.equal(settings.layout, "grid");
  assert.equal(settings.columns, 2);
});

test("un emplacement inconnu retombe sur l'emplacement principal", () => {
  assert.equal(sanitizeSettings("banner", { placement: "n_importe_quoi" }).placement, "top");
  assert.equal(sanitizeSettings("banner", { placement: "mid" }).placement, "mid");
});

test("animations et délais : bornés, avec des valeurs sûres", () => {
  const defaults = sanitizeSettings("banner", {});
  assert.equal(defaults.animation, "slide");
  assert.equal(defaults.rotationMs, 6000);

  assert.equal(sanitizeSettings("banner", { animation: "fade" }).animation, "fade");
  assert.equal(sanitizeSettings("banner", { animation: "explosion" }).animation, "slide");
  // 500 ms serait illisible : on ramène au minimum de 2 s.
  assert.equal(sanitizeSettings("banner", { rotationMs: 500 }).rotationMs, 2000);
  assert.equal(sanitizeSettings("banner", { rotationMs: 99999 }).rotationMs, 30000);
});

test("espacement : nombre de produits avant une section, borné", () => {
  assert.equal(sanitizeSettings("banner", {}).productsBefore, 8);
  assert.equal(sanitizeSettings("banner", { productsBefore: 1 }).productsBefore, 2);
  assert.equal(sanitizeSettings("banner", { productsBefore: 100 }).productsBefore, 24);
  assert.equal(sanitizeSettings("banner", { productsBefore: 12 }).productsBefore, 12);
});

test("LE LIEN régie → page : miroir du CASE de banner_campaigns_tick", () => {
  // Si ce test tombe, le SQL et l'écran d'administration ne disent plus la même
  // chose : une bannière payée pourrait être publiée dans un emplacement que
  // la page n'affiche pas (c'était le cas avant la migration 84).
  assert.equal(sectionForPlacementCode("HOME_HERO"), "top");
  assert.equal(sectionForPlacementCode("HOME_SECONDARY"), "mid");
  assert.equal(sectionForPlacementCode("PRODUCT_BANNER"), "sponsored");
  assert.equal(sectionForPlacementCode("SHOP_BANNER"), "top");
  // Tout emplacement inconnu finit en bas de page (règle SQL `ELSE 'bottom'`).
  assert.equal(sectionForPlacementCode("AUTRE"), "bottom");

  assert.deepEqual(regieCodesForSection("top"), ["HOME_HERO", "SHOP_BANNER", "MOBILE_HERO", "CATEGORY_BANNER"]);
  assert.deepEqual(regieCodesForSection("mid"), ["HOME_SECONDARY", "CATEGORY_INLINE"]);
  assert.deepEqual(regieCodesForSection("sponsored"), ["PRODUCT_BANNER"]);
  // Les catégories ont enfin un emplacement (migration 87).
  assert.equal(sectionForPlacementCode("CATEGORY_BANNER"), "top");
  assert.equal(sectionForPlacementCode("CATEGORY_INLINE"), "mid");
  assert.deepEqual(regieCodesForSection("bottom"), []);
});

test("defaultSections('home') : identifiants stables et configuration nettoyée", () => {
  const sections = defaultSections("home") as SectionRow[];
  assert.equal(sections.length, DEFAULT_HOME_SECTIONS.length);
  assert.equal(sections[0].id, "default-main_banner");
  assert.equal(sections[0].settings?.placement, "top");
});

test("pages catégorie et fiche produit : composition par défaut et points d'insertion", () => {
  const category = defaultSections("category") as SectionRow[];
  assert.deepEqual(
    category.map((section) => section.key),
    ["category_top_banner", "category_between_banner", "category_sponsored"],
  );
  // Deux bannières et un rayon : avant la grille, ENTRE deux grilles, après.
  assert.equal(category[0].settings?.slot, "before");
  assert.equal(category[1].settings?.slot, "between");
  assert.equal(category[2].settings?.slot, "after");

  const product = defaultSections("product") as SectionRow[];
  assert.equal(product.length, 1);
  assert.equal(product[0].key, "product_banner");

  // Boutique vendeur : une bannière au-dessus des produits, une promotion après.
  const shop = defaultSections("shop") as SectionRow[];
  assert.deepEqual(
    shop.map((section) => section.key),
    ["shop_top_banner", "shop_deals"],
  );
  assert.equal(shop[0].settings?.slot, "before");
  assert.equal(shop[1].settings?.slot, "after");
  assert.equal(shop[1].kind, "deals");

  // Une page encore non prévue ne reçoit aucune section (jamais de contenu inventé).
  assert.deepEqual(defaultSections("vendors"), []);
});

/* ──────────────────────────── Remises réelles ────────────────────────────── */

test("remise : calculée uniquement à partir des prix réels", () => {
  assert.equal(discountPercent(product({ price: 800, originalPrice: 1000 })), 20);
  assert.equal(discountPercent(product({ price: 1000, originalPrice: null })), 0);
  // Prix barré inférieur au prix : aucune « remise » affichée.
  assert.equal(discountPercent(product({ price: 1000, originalPrice: 900 })), 0);
  assert.equal(discountPercent(product({ discount: 15 })), 15);
  assert.equal(discountLabel(product({ price: 800, originalPrice: 1000 })), "-20 %");
  assert.equal(discountLabel(product({ price: 1000, originalPrice: null })), null);
});

/* ─────────────────────────── Sources de produits ─────────────────────────── */

const catalog = [
  product({ id: "a", sold: 5, rating: 3, createdAt: "2026-01-01T00:00:00.000Z" }),
  product({ id: "b", sold: 50, rating: 5, createdAt: "2026-05-01T00:00:00.000Z", price: 800, originalPrice: 1000 }),
  product({ id: "c", sold: 20, rating: 4, createdAt: "2026-03-01T00:00:00.000Z", price: 500, originalPrice: 1000, category: "Fashion" }),
];

const sectionOf = (setting: Record<string, unknown>) => ({ settings: { productLimit: 10, ...setting } });

test("source « promo » : uniquement des remises réelles, de la plus forte à la plus faible", () => {
  const items = pickProducts(sectionOf({ productSource: "promo" }), catalog) as IdRow[];
  assert.deepEqual(
    items.map((item) => item.id),
    ["c", "b"],
  );
});

test("source « trending » : tri par ventes réelles", () => {
  assert.deepEqual(
    (pickProducts(sectionOf({ productSource: "trending" }), catalog) as IdRow[]).map((item) => item.id),
    ["b", "c", "a"],
  );
});

test("source « top_rated » : tri par note", () => {
  assert.deepEqual(
    (pickProducts(sectionOf({ productSource: "top_rated" }), catalog) as IdRow[]).map((item) => item.id),
    ["b", "c", "a"],
  );
});

test("source « new » : du plus récent au plus ancien", () => {
  assert.deepEqual(
    (pickProducts(sectionOf({ productSource: "new" }), catalog) as IdRow[]).map((item) => item.id),
    ["b", "c", "a"],
  );
});

test("source « sponsored » : seulement les identifiants marqués par l'administration", () => {
  const items = pickProducts(sectionOf({ productSource: "sponsored" }), catalog, {
    sponsoredIds: ["c"],
  }) as IdRow[];
  assert.deepEqual(
    items.map((item) => item.id),
    ["c"],
  );
  // Sans marquage : aucun produit (donc aucune section vide affichée).
  assert.deepEqual(pickProducts(sectionOf({ productSource: "sponsored" }), catalog), []);
});

test("source « category » : filtre strict, aucune catégorie choisie = aucun produit", () => {
  assert.deepEqual(
    (pickProducts(sectionOf({ productSource: "category", category: "Fashion" }), catalog) as IdRow[]).map((item) => item.id),
    ["c"],
  );
  assert.deepEqual(pickProducts(sectionOf({ productSource: "category", category: "" }), catalog), []);
});

test("source « manual » : l'ordre choisi est respecté, un identifiant inconnu est ignoré", () => {
  const items = pickProducts(
    sectionOf({ productSource: "manual", productIds: ["c", "zzz", "a"] }),
    catalog,
  ) as IdRow[];
  assert.deepEqual(
    items.map((item) => item.id),
    ["c", "a"],
  );
});

test("source « auto » : chaque critère filtre réellement", () => {
  const ids = (settings: Record<string, unknown>) =>
    (pickProducts(sectionOf(settings), catalog) as IdRow[]).map((item) => item.id);

  // Aucun critère : aucune restriction (les 3 produits restent éligibles).
  assert.equal(ids({ productSource: "auto" }).length, 3);

  // Note minimale : seul « b » (5) et « c » (4) passent avec 4.
  assert.deepEqual(ids({ productSource: "auto", criteria: { minRating: 4 } }), ["b", "c"]);

  // Remise minimale : les deux produits à remise passent, du plus vendu au moins vendu.
  assert.deepEqual(ids({ productSource: "auto", criteria: { minDiscount: 10 } }), ["b", "c"]);

  // Prix plafond : seul « c » (500) passe sous 600.
  assert.deepEqual(ids({ productSource: "auto", criteria: { maxPrice: 600 } }), ["c"]);
});

test("source « auto » : un produit hors stock est écarté, sauf si on le demande", () => {
  const outOfStock = [product({ id: "x", stock: 0, sold: 1 })];
  assert.deepEqual(pickProducts(sectionOf({ productSource: "auto" }), outOfStock), []);
  assert.deepEqual(
    (pickProducts(
      sectionOf({ productSource: "auto", criteria: { onlyInStock: false } }),
      outOfStock,
    ) as IdRow[]).map((item) => item.id),
    ["x"],
  );
});

test("le nombre de produits demandé est respecté", () => {
  assert.equal(pickProducts(sectionOf({ productSource: "new", productLimit: 2 }), catalog).length, 2);
});

test("rayons par catégorie : aucune catégorie vide, nombre de rayons respecté", () => {
  const rows = pickCategoryRows(
    { settings: { rowCount: 3, productLimit: 5 } },
    catalog,
    [
      { value: "Electronics", label: "Électronique", slug: "electronics", count: 2 },
      { value: "Fashion", label: "Mode", slug: "fashion", count: 1 },
      { value: "Vide", label: "Vide", slug: "vide", count: 0 },
    ],
  ) as { category: { value: string }; products: unknown[] }[];
  assert.deepEqual(
    rows.map((row) => row.category.value),
    ["Electronics", "Fashion"],
  );
  assert.equal(rows[1].products.length, 1);
});

test("une section sans contenu est masquée (jamais de titre vide)", () => {
  const build = (kind: string) => ({ kind, settings: {} });
  assert.equal(sectionHasContent(build("banner"), { banners: [] }), false);
  assert.equal(sectionHasContent(build("banner"), { banners: [{ id: "x" }] }), true);
  assert.equal(sectionHasContent(build("products"), { products: [] }), false);
  assert.equal(sectionHasContent(build("promo"), { banners: [], products: [product({})] }), true);
  assert.equal(sectionHasContent(build("categories"), { categories: [] }), false);
  assert.equal(sectionHasContent(build("shops"), { shops: [] }), false);
  assert.equal(sectionHasContent(build("category_rows"), { rows: [] }), false);
});
