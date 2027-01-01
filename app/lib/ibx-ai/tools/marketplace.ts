/**
 * IBXpress – IBX AI : OUTILS DE LECTURE sur la marketplace (serveur).
 *
 * Chaque outil interroge la base avec l'IDENTIFIANT DE SESSION contenu dans
 * `ctx` : aucun identifiant de compte ne vient du modèle ni du navigateur.
 * Les montants présentés sont TOUJOURS calculés ici, jamais par le modèle.
 */

import {
  boundedInt,
  boundedText,
  formatXof,
  type IbxTool,
  type SessionContext,
  type ToolResult,
} from "./types";

function money(value: unknown): number {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount) : 0;
}

function shortDate(value: unknown): string {
  if (typeof value !== "string") return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

/**
 * Toutes les images RÉELLES d'un produit (`images[]` + `image_url`), sans
 * doublon, limitées à 4. Aucune image n'est inventée ni remplacée.
 */
function productImages(row: Record<string, unknown>): string[] {
  const out: string[] = [];
  const push = (value: unknown) => {
    if (typeof value === "string") {
      const url = value.trim();
      if (url && !out.includes(url) && out.length < 4) out.push(url);
    }
  };

  push(row.image_url);
  if (Array.isArray(row.images)) (row.images as unknown[]).forEach(push);

  return out;
}

/** Première image réellement disponible (compatibilité interne). */
function firstImage(row: Record<string, unknown>): string | null {
  return productImages(row)[0] ?? null;
}

/**
 * Remise RÉELLE calculée à partir de `price` et `old_price` du catalogue.
 * Renvoie 0 si le produit n'est pas en promotion (jamais de faux « -20 % »).
 */
function discountPercent(price: unknown, oldPrice: unknown): number {
  const now = Number(price);
  const before = Number(oldPrice);
  if (!Number.isFinite(now) || !Number.isFinite(before)) return 0;
  if (before <= 0 || now <= 0 || before <= now) return 0;
  return Math.round(((before - now) / before) * 100);
}

/** Colonnes produit réellement lues (aucune autre). */
const PRODUCT_COLUMNS =
  "id, name, price, old_price, stock:public_stock, category, image_url, images, seller_id";
async function withPublicRatings(ctx:SessionContext,rows:Array<Record<string,unknown>>):Promise<Array<Record<string,unknown>>>{
  if(!rows.length)return rows;
  const {data}=await ctx.supabase.from("products").select("id,rating").in("id",rows.map(x=>String(x.id))).eq("is_active",true);
  const scores=new Map((data??[]).map(x=>[String(x.id),x.rating]));
  return rows.map(row=>({...row,rating:scores.get(String(row.id))??null}));
}

/**
 * CARTE PRODUIT unique, construite à partir d'une ligne du CATALOGUE.
 * Tous les champs affichés existent en base : prix, prix barré, remise réelle,
 * disponibilité, images, boutique. Aucune valeur n'est inventée.
 */
function productCard(row: Record<string, unknown>, shopNames: Map<string, string>) {
  const sellerId = String(row.seller_id ?? "");
  const price = money(row.price);
  const oldPrice = row.old_price === null || row.old_price === undefined ? 0 : money(row.old_price);
  const stock = money(row.stock);
  const discount = discountPercent(price, oldPrice);
  const images = productImages(row);

  return {
    id: String(row.id),
    name: String(row.name ?? ""),
    price,
    priceLabel: formatXof(price),
    /* Promotion : uniquement si `old_price` existe VRAIMENT en base. */
    oldPrice: discount > 0 ? oldPrice : 0,
    oldPriceLabel: discount > 0 ? formatXof(oldPrice) : "",
    discountPercent: discount,
    onSale: discount > 0,
    stock,
    available: stock > 0,
    category: (row.category as string | null) ?? null,
    rating: Number(row.rating ?? 0),
    image: images[0] ?? null,
    images,
    seller: shopNames.get(sellerId) ?? null,
    /* Route réelle du site : `app/marketplace/product/[id]/page.jsx`. */
    url: `/marketplace/product/${String(row.id)}`,
  };
}

/** Ligne « texte » d'une carte produit, lisible dans le prompt de formulation. */
function productLine(item: ReturnType<typeof productCard>): string {
  const stock = item.available ? `stock ${item.stock}` : "rupture";
  const promo = item.onSale
    ? ` (PROMO : ${item.priceLabel} au lieu de ${item.oldPriceLabel}, -${item.discountPercent}%)`
    : ` à ${item.priceLabel}`;
  return `- ${item.name}${promo} — ${stock}${item.seller ? ` — ${item.seller}` : ""}`;
}

/** Noms de boutiques pour une liste d'identifiants (UNE requête, pas N). */
async function sellerNames(
  ctx: SessionContext,
  sellerIds: readonly string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(sellerIds.filter((id) => id.length > 0))];
  if (ids.length === 0) return new Map();

  const { data } = await ctx.supabase
    .from("seller_profiles")
    .select("id, shop_name")
    .in("id", ids);

  return new Map(
    ((data ?? []) as Array<Record<string, unknown>>).map((shop) => [
      String(shop.id),
      String(shop.shop_name ?? ""),
    ]),
  );
}

/** Produits du vendeur connecté (aucun autre vendeur n'est lisible). */
async function ownProductIds(ctx: SessionContext): Promise<string[]> {
  if (!ctx.sellerId) return [];
  const { data } = await ctx.supabase
    .from("products")
    .select("id")
    .eq("seller_id", ctx.sellerId)
    .limit(500);
  return (data ?? []).map((row) => String((row as { id: string }).id));
}

/** Commande lisible par la session : acheteur OU vendeur de la commande. */
export async function canAccessOrder(ctx: SessionContext, orderId: string): Promise<boolean> {
  if (ctx.isAdmin) return true;

  const { data: order } = await ctx.supabase
    .from("orders")
    .select("id, user_id")
    .eq("id", orderId)
    .maybeSingle();

  if (!order) return false;
  if (String((order as { user_id: string }).user_id) === ctx.userId) return true;
  if (!ctx.sellerId) return false;

  const { data: items } = await ctx.supabase
    .from("order_items")
    .select("product_id")
    .eq("order_id", orderId)
    .limit(50);

  const productIds = (items ?? []).map((row) => String((row as { product_id: string }).product_id));
  if (productIds.length === 0) return false;

  const { data: owned } = await ctx.supabase
    .from("products")
    .select("id")
    .in("id", productIds)
    .eq("seller_id", ctx.sellerId)
    .limit(1);

  return (owned ?? []).length > 0;
}

/* ───────────────────────────── Recherche ────────────────────────────────── */

/**
 * Mots utiles d'une demande (« montre-moi des téléphones pas chers » →
 * ["telephone", "chers"]). Sans accents et sans pluriel trivial : la recherche
 * par sous-chaîne doit pouvoir matcher « iPhone » ou « Téléphone ».
 */
function searchTokens(query: string): string[] {
  const stop = new Set([
    "le", "la", "les", "un", "une", "des", "du", "de", "pour", "avec", "et", "en",
    "sur", "dans", "moi", "mon", "ma", "mes", "je", "tu", "il", "cherche", "trouve",
    "trouver", "montre", "affiche", "afficher", "produit", "produits", "article",
    "articles", "disponible", "disponibles", "pas", "plus", "moins", "que", "qui",
    "quel", "quelle", "aux", "au", "ce", "cette", "ces", "veux", "voudrais", "voir",
    "svp", "stp", "merci",
  ]);

  return query
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .map((word) => (word.length > 4 && word.endsWith("s") ? word.slice(0, -1) : word))
    .filter((word) => word.length >= 3 && !stop.has(word))
    .slice(0, 4);
}

/** Recherche → renvoie les lignes du catalogue (aucune autre colonne). */
async function queryProducts(
  ctx: SessionContext,
  terms: readonly string[],
  options: { maxPrice: number; category: string; from: number; limit: number },
) {
  let request = ctx.supabase
    .from("public_products")
    .select(PRODUCT_COLUMNS)
    /*
     * RUPTURE DE STOCK : un produit à 0 ne doit PAS apparaître dans une
     * recherche. Les ruptures restent visibles dans `inventory.list` (espace
     * vendeur), où elles servent justement à réapprovisionner.
     */
    .gt("public_stock", 0);

  if (terms.length > 0) {
    const filters = terms.flatMap((term) => [
      `name.ilike.%${term}%`,
      `category.ilike.%${term}%`,
    ]);
    request = request.or(filters.join(","));
  }
  if (options.maxPrice > 0) request = request.lte("price", options.maxPrice);
  if (options.category) request = request.eq("category", options.category);

  const {data,error}=await request.order("id").range(options.from,options.from+options.limit-1);
  if(error)throw new Error("Catalogue indisponible.");
  return withPublicRatings(ctx,(data??[]) as Array<Record<string, unknown>>);
}

const searchProducts: IbxTool = {
  name: "search.products",
  label: "Recherche de produits",
  kind: "read",
  description:
    "Cherche des produits ACTIFS du catalogue IBXpress. À utiliser pour « trouve-moi… », " +
    "« combien coûte… », une suggestion d'achat.",
  fields: { query: "string", max_price: "number", category: "string", limit: "number", page: "number" },
  /*
   * `query` n'est PAS obligatoire : « montre-moi des produits » (sans mot-clé)
   * doit renvoyer le catalogue réel. Un `query` vide déclenche le repli
   * catalogue (6 produits), jamais une erreur d'arguments.
   */
  async run(ctx, input): Promise<ToolResult> {
    const query = boundedText(input.query, 80);
    const maxPrice = boundedInt(input.max_price, 0, 0, 100_000_000);
    const category = boundedText(input.category, 60);
    /* 6 résultats par défaut (jamais tout le catalogue) ; page 2 = « afficher plus ». */
    const limit = boundedInt(input.limit, 6, 1, 10);
    const page = boundedInt(input.page, 1, 1, 20);
    const from = (page - 1) * limit;

    const tokens = searchTokens(query);
    const options = { maxPrice, category, from, limit };

    /*
     * RECHERCHE EN 3 TEMPS (pertinence d'abord, jamais de page vide) :
     *   1) tous les mots utiles (« telephones pas cher » → telephone + cher) ;
     *   2) repli sur le premier mot (le plus discriminant) ;
     *   3) repli catalogue : les meilleures offres disponibles, annoncées
     *      honnêtement comme des suggestions (« aucun résultat exact »).
     * Aucune donnée n'est inventée : seules les lignes réelles sont renvoyées.
     */
    let rows = await queryProducts(ctx, tokens, options);
    let note = "";

    if (rows.length === 0 && tokens.length > 1) {
      rows = await queryProducts(ctx, tokens.slice(0, 1), options);
    }

    if (rows.length === 0) {
      rows = await queryProducts(ctx, [], options);
      note =
        `Aucun produit ne correspond exactement à « ${query} ». ` +
        `Voici ce qui est réellement disponible en ce moment`;
    }

    if (rows.length === 0) {
      return {
        text:
          page > 1
            ? `Aucun autre produit au-delà de la page ${page - 1} pour « ${query} ».`
            : `Aucun produit actif ne correspond à « ${query} ».`,
        payload: { kind: "products", items: [], page, hasMore: false },
      };
    }

    /* Noms de boutiques : une seule requête, jamais une par produit. */
    const shopNames = await sellerNames(ctx, rows.map((row) => String(row.seller_id ?? "")));

    /* PROMOTIONS d'abord : l'agent doit signaler spontanément les bonnes offres. */
    const items = rows
      .map((row) => productCard(row, shopNames))
      .sort((a, b) => Number(b.onSale) - Number(a.onSale) || a.price - b.price);

    const saleCount = items.filter((item) => item.onSale).length;
    const best = items.find((item) => item.onSale);

    return {
      text:
        (note ? `${note} :\n` : "") +
        `${items.length} produit(s) trouvé(s)` +
        `${saleCount > 0 ? ` dont ${saleCount} en promotion` : ""}` +
        `${page > 1 ? ` (page ${page})` : ""} :\n` +
        items.map(productLine).join("\n") +
        (best
          ? `\nMeilleure offre : ${best.name} à ${best.priceLabel} (-${best.discountPercent}% au lieu de ${best.oldPriceLabel}).`
          : "") +
        (items.length === limit
          ? `\nD'autres produits existent : utilise search.products avec page ${page + 1} si l'utilisateur en veut plus.`
          : ""),
      payload: {
        kind: "products",
        items,
        page,
        hasMore: items.length === limit,
        /* Vrai quand la réponse est une suggestion et non un résultat exact. */
        fallback: note !== "",
      },
    };
  },
};

const compareProducts: IbxTool = {
  name: "products.compare",
  label: "Comparaison de produits",
  kind: "read",
  description:
    "Compare deux à quatre produits (prix, stock, note). Fournir les identifiants obtenus " +
    "par search.products.",
  fields: { product_ids: "string_array" },
  required: ["product_ids"],
  async run(ctx, input): Promise<ToolResult> {
    const ids = (input.product_ids as string[] | undefined)?.slice(0, 4) ?? [];
    if (ids.length < 2) return { text: "Il faut au moins deux produits pour comparer." };

    const { data } = await ctx.supabase
      .from("public_products")
      .select(PRODUCT_COLUMNS)
      .in("id", ids);

    const rows = await withPublicRatings(ctx,(data??[]) as Array<Record<string, unknown>>);
    if (rows.length < 2) return { text: "Produits introuvables : comparaison impossible." };

    const shopNames = await sellerNames(ctx, rows.map((row) => String(row.seller_id ?? "")));

    const items = rows.map((row) => productCard(row, shopNames));

    const cheapest = [...items].sort((a, b) => a.price - b.price)[0];
    const bestRated = [...items].sort((a, b) => b.rating - a.rating)[0];
    const inStock = items.filter((item) => item.available).length;
    const onSale = items.filter((item) => item.onSale);

    return {
      text:
        items.map((item) => `${productLine(item)}${item.rating>0?" — note "+item.rating.toFixed(1)+"/5":""}`).join("\n") +
        `\nLe moins cher : ${cheapest.name} (${cheapest.priceLabel}).` +
        `${bestRated.rating > 0 ? ` Mieux noté : ${bestRated.name} (${bestRated.rating.toFixed(1)}/5).` : ""}` +
        ` ${inStock}/${items.length} disponible(s).` +
        (onSale.length > 0
          ? ` En promotion : ${onSale.map((item) => `${item.name} (-${item.discountPercent}%)`).join(", ")}.`
          : ""),
      payload: { kind: "products", items, comparison: true },
    };
  },
};


/* ────────────────────── Boutiques & catégories (public) ──────────────────── */

const SHOP_COLUMNS =
  "id, shop_name, description, logo_url, is_verified, rating, total_sales, country";

const searchSellers: IbxTool = {
  name: "sellers.search",
  label: "Recherche de boutiques",
  kind: "read",
  description:
    "Retrouve une BOUTIQUE / un VENDEUR du marketplace par son nom (ou ce qu'il vend). " +
    "À utiliser pour « trouve la boutique X », « qui vend des chaussures ? ».",
  fields: { query: "string" },
  required: ["query"],
  async run(ctx, input): Promise<ToolResult> {
    const query = boundedText(input.query, 80);
    if (!query) return { text: "Précisez le nom de la boutique recherchée." };

    const safe = query.replace(/[%,()]/g, " ").trim();

    /* 1) Boutiques dont le NOM correspond (données publiques uniquement). */
    const { data } = await ctx.supabase
      .from("seller_profiles")
      .select(SHOP_COLUMNS)
      .eq("application_status","approved").or("is_banned.is.null,is_banned.eq.false")
      .ilike("shop_name", `%${safe}%`)
      .limit(6);

    let rows = (data ?? []) as Array<Record<string, unknown>>;

    /* 2) Sinon : boutiques qui VENDENT ce mot (via le catalogue public). */
    if (rows.length === 0) {
      const { data: products } = await ctx.supabase
        .from("public_products")
        .select("seller_id")
        .or(`name.ilike.%${safe}%,category.ilike.%${safe}%`)
        .limit(40);

      const sellerIds = [
        ...new Set(
          ((products ?? []) as Array<Record<string, unknown>>)
            .map((row) => String(row.seller_id ?? ""))
            .filter(Boolean),
        ),
      ].slice(0, 6);

      if (sellerIds.length > 0) {
        const { data: shops } = await ctx.supabase
          .from("seller_profiles")
          .select(SHOP_COLUMNS)
          .eq("application_status","approved").or("is_banned.is.null,is_banned.eq.false")
          .in("id", sellerIds);
        rows = (shops ?? []) as Array<Record<string, unknown>>;
      }
    }

    if (rows.length === 0) {
      return {
        text: `Aucune boutique ne correspond à « ${query} » sur IBXpress.`,
        payload: { kind: "shops", items: [] },
      };
    }

    /* Nombre de produits ACTIFS par boutique (une seule requête groupée). */
    const ids = rows.map((row) => String(row.id));
    const counts = new Map<string, number>();
    const { data: ownProducts } = await ctx.supabase
      .from("public_products")
        .select("seller_id")
      .in("seller_id", ids)
      .limit(500);
    for (const row of (ownProducts ?? []) as Array<Record<string, unknown>>) {
      const id = String(row.seller_id ?? "");
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }

    const items = rows.map((row) => ({
      id: String(row.id),
      name: String(row.shop_name ?? "Boutique"),
      description: (row.description as string | null) ?? null,
      logo: (row.logo_url as string | null) ?? null,
      verified: row.is_verified === true,
      rating: Number(row.rating ?? 0),
      sales: Number(row.total_sales ?? 0),
      country: (row.country as string | null) ?? null,
      products: counts.get(String(row.id)) ?? 0,
      /* Route réelle du site : `app/boutique/[sellerId]/page.jsx`. */
      url: `/boutique/${String(row.id)}`,
    }));

    return {
      text:
        `${items.length} boutique(s) trouvée(s) :\n` +
        items
          .map(
            (item) =>
              `- ${item.name}${item.verified ? " (vérifiée)" : ""} — ${item.products} produit(s) actif(s)` +
              `, note ${item.rating.toFixed(1)}/5, ${item.sales} vente(s)`,
          )
          .join("\n"),
      payload: { kind: "shops", items },
    };
  },
};

const listCategories: IbxTool = {
  name: "categories.list",
  label: "Catégories du catalogue",
  kind: "read",
  description:
    "Liste les CATÉGORIES réellement présentes dans le catalogue actif, avec le nombre de " +
    "produits. À utiliser pour « quelles catégories avez-vous ? », « que vend-on ici ? ».",
  fields: {},
  async run(ctx): Promise<ToolResult> {
    const { data } = await ctx.supabase
      .from("products")
      .select("category")
      .eq("is_active", true)
      .limit(1000);

    const counts = new Map<string, number>();
    for (const row of (data ?? []) as Array<Record<string, unknown>>) {
      const name = String(row.category ?? "").trim();
      if (!name) continue;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }

    const items = [...counts.entries()]
      .map(([name, products]) => ({ name, products }))
      .sort((a, b) => b.products - a.products)
      .slice(0, 24);

    if (items.length === 0) {
      return {
        text: "Le catalogue ne contient aucune catégorie active pour le moment.",
        payload: { kind: "categories", items: [] },
      };
    }

    return {
      text:
        `${items.length} catégorie(s) disponible(s) :\n` +
        items.map((item) => `- ${item.name} (${item.products} produit(s))`).join("\n"),
      payload: { kind: "categories", items },
    };
  },
};

/* ───────────────────────────── Commandes ────────────────────────────────── */

/** Identifiants de commandes liées au compte (achats + ventes du vendeur). */
async function relatedOrderIds(ctx: SessionContext, limit: number): Promise<string[]> {
  const ids = new Set<string>();

  const { data: buyerOrders } = await ctx.supabase
    .from("orders")
    .select("id")
    .eq("user_id", ctx.userId)
    .limit(limit);
  for (const row of buyerOrders ?? []) ids.add(String((row as { id: string }).id));

  if (ctx.sellerId) {
    const productIds = await ownProductIds(ctx);
    if (productIds.length > 0) {
      const { data: items } = await ctx.supabase
        .from("order_items")
        .select("order_id")
        .in("product_id", productIds)
        .limit(300);
      for (const row of items ?? []) ids.add(String((row as { order_id: string }).order_id));
    }
  }

  return [...ids];
}

const listOrders: IbxTool = {
  name: "orders.list",
  label: "Consultation des commandes",
  kind: "read",
  description:
    "Liste les commandes du compte : achats de l'utilisateur et, pour un vendeur, commandes " +
    "contenant ses produits. Utiliser pour « mes commandes », « où en est ma commande ».",
  fields: { status: "string", limit: "number" },
  async run(ctx, input): Promise<ToolResult> {
    const limit = boundedInt(input.limit, 10, 1, 25);
    const status = boundedText(input.status, 30);

    const orderIds = await relatedOrderIds(ctx, 40);
    if (orderIds.length === 0) {
      return { text: "Aucune commande liée à ce compte.", payload: { kind: "orders", items: [] } };
    }

    let request = ctx.supabase
      .from("orders")
      .select("id, status, total_amount, created_at, user_id")
      .in("id", orderIds)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (status) request = request.eq("status", status);

    const { data } = await request;
    const rows = (data ?? []) as Array<Record<string, unknown>>;

    if (rows.length === 0) {
      return {
        text: "Aucune commande ne correspond à ce filtre.",
        payload: { kind: "orders", items: [] },
      };
    }

    const ids = rows.map((row) => String(row.id));
    const buyerIds = [...new Set(rows.map((row) => String(row.user_id)))];

    /*
     * ENRICHISSEMENT (une seule requête par famille → aucun N+1) :
     * acheteur, lignes d'articles (avec variante figée) et état de livraison.
     * Les colonnes de variante sont l'INSTANTANÉ de la commande : jamais le
     * catalogue actuel.
     */
    const [{ data: lineRows }, { data: buyerRows }, { data: deliveryRows }] = await Promise.all([
      ctx.supabase
        .from("order_items")
        .select("order_id, product_id, quantity, unit_price, variant_label, variant_sku")
        .in("order_id", ids),
      buyerIds.length > 0
        ? ctx.supabase.from("profiles").select("id, full_name").in("id", buyerIds)
        : Promise.resolve({ data: [] as Record<string, unknown>[] }),
      ctx.supabase.from("order_deliveries").select("order_id, status").in("order_id", ids),
    ]);

    const buyerNameById = new Map<string, string>();
    for (const buyer of (buyerRows ?? []) as Array<Record<string, unknown>>) {
      const name = String(buyer.full_name ?? "").trim();
      if (name) buyerNameById.set(String(buyer.id), name);
    }

    const deliveryById = new Map<string, string>();
    for (const delivery of (deliveryRows ?? []) as Array<Record<string, unknown>>) {
      deliveryById.set(String(delivery.order_id), String(delivery.status ?? ""));
    }

    const lines = (lineRows ?? []) as Array<Record<string, unknown>>;
    const productIds = [...new Set(lines.map((line) => String(line.product_id ?? "")))].filter(
      (value) => value.length > 0,
    );

    const { data: productRows } = productIds.length
      ? await ctx.supabase.from("products").select("id, name").in("id", productIds)
      : { data: [] as Record<string, unknown>[] };

    const productNameById = new Map<string, string>();
    for (const product of (productRows ?? []) as Array<Record<string, unknown>>) {
      productNameById.set(String(product.id), String(product.name ?? ""));
    }

    const items = rows.map((row) => {
      const id = String(row.id);
      const orderLines = lines
        .filter((line) => String(line.order_id) === id)
        .slice(0, 6)
        .map((line) => ({
          name: productNameById.get(String(line.product_id)) ?? "Produit",
          quantity: Number(line.quantity ?? 0),
          unitPriceLabel: formatXof(line.unit_price),
          /* Instantané de commande : libellé et SKU tels qu'achetés. */
          variant: (line.variant_label as string | null) ?? null,
          sku: (line.variant_sku as string | null) ?? null,
        }));

      return {
        id,
        reference: id.slice(0, 8).toUpperCase(),
        status: String(row.status ?? ""),
        total: money(row.total_amount),
        totalLabel: formatXof(row.total_amount),
        createdAt: (row.created_at as string | null) ?? null,
        dateLabel: shortDate(row.created_at),
        buyerName: buyerNameById.get(String(row.user_id)) ?? null,
        deliveryStatus: deliveryById.get(id) ?? null,
        lines: orderLines,
        isOwnPurchase: String(row.user_id) === ctx.userId,
      };
    });

    return {
      text:
        `${items.length} commande(s) :\n` +
        items
          .map(
            (item) =>
              `- #${item.reference} · ${item.status} · ${item.totalLabel} · ${shortDate(item.createdAt)}` +
              (item.isOwnPurchase ? " (achat)" : " (vente)"),
          )
          .join("\n"),
      payload: { kind: "orders", items },
    };
  },
};

const analyzeOrders: IbxTool = {
  name: "orders.analyze",
  label: "Analyse des commandes",
  kind: "read",
  description:
    "Synthèse des commandes : nombre par statut, montants, commandes anciennes non terminées. " +
    "Les montants sont calculés à partir de la base.",
  fields: {},
  async run(ctx): Promise<ToolResult> {
    const orderIds = await relatedOrderIds(ctx, 200);
    if (orderIds.length === 0) {
      return { text: "Aucune commande à analyser pour ce compte." };
    }

    const { data } = await ctx.supabase
      .from("orders")
      .select("id, status, total_amount, created_at")
      .in("id", orderIds.slice(0, 200));

    const rows = (data ?? []) as Array<Record<string, unknown>>;
    const byStatus = new Map<string, { count: number; amount: number }>();
    let total = 0;
    const late: Array<{ reference: string; status: string; createdAt: string | null }> = [];
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;

    for (const row of rows) {
      const status = String(row.status ?? "inconnu");
      const amount = money(row.total_amount);
      const current = byStatus.get(status) ?? { count: 0, amount: 0 };
      byStatus.set(status, { count: current.count + 1, amount: current.amount + amount });
      total += amount;

      const createdAt = (row.created_at as string | null) ?? null;
      const stamp = createdAt ? Date.parse(createdAt) : Number.NaN;
      if (
        Number.isFinite(stamp) &&
        stamp < sevenDaysAgo &&
        ["pending", "confirmed", "paid", "processing"].includes(status)
      ) {
        late.push({
          reference: String(row.id).slice(0, 8).toUpperCase(),
          status,
          createdAt,
        });
      }
    }

    const lines = [...byStatus.entries()]
      .sort((a, b) => b[1].count - a[1].count)
      .map(([status, value]) => `- ${status} : ${value.count} commande(s), ${formatXof(value.amount)}`);

    return {
      text:
        `${rows.length} commande(s) analysée(s), montant cumulé ${formatXof(total)}.\n` +
        lines.join("\n") +
        (late.length > 0
          ? `\nEn attente depuis plus de 7 jours : ${late.map((item) => `#${item.reference} (${item.status})`).join(", ")}.`
          : ""),
      payload: {
        kind: "orders_summary",
        total,
        totalLabel: formatXof(total),
        byStatus: [...byStatus.entries()].map(([status, value]) => ({ status, ...value })),
        lateCount: late.length,
      },
    };
  },
};

export const MARKETPLACE_TOOLS: readonly IbxTool[] = [
  searchProducts,
  compareProducts,
  searchSellers,
  listCategories,
  listOrders,
  analyzeOrders,
];

