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

const searchProducts: IbxTool = {
  name: "search.products",
  label: "Recherche de produits",
  kind: "read",
  description:
    "Cherche des produits ACTIFS du catalogue IBXpress. À utiliser pour « trouve-moi… », " +
    "« combien coûte… », une suggestion d'achat.",
  fields: { query: "string", max_price: "number", category: "string" },
  required: ["query"],
  async run(ctx, input): Promise<ToolResult> {
    const query = boundedText(input.query, 80);
    const maxPrice = boundedInt(input.max_price, 0, 0, 100_000_000);
    const category = boundedText(input.category, 60);

    let request = ctx.supabase
      .from("products")
      .select("id, name, price, stock, category, rating")
      .eq("is_active", true)
      .limit(8);

    const safe = query.replace(/[%,()]/g, " ").trim();
    if (safe) request = request.or(`name.ilike.%${safe}%,category.ilike.%${safe}%`);
    if (maxPrice > 0) request = request.lte("price", maxPrice);
    if (category) request = request.eq("category", category);

    const { data } = await request;
    const rows = (data ?? []) as Array<Record<string, unknown>>;

    if (rows.length === 0) {
      return {
        text: `Aucun produit actif ne correspond à « ${query} ».`,
        payload: { kind: "products", items: [] },
      };
    }

    const items = rows.map((row) => ({
      id: String(row.id),
      name: String(row.name ?? ""),
      price: money(row.price),
      priceLabel: formatXof(row.price),
      stock: money(row.stock),
      category: (row.category as string | null) ?? null,
      rating: Number(row.rating ?? 0),
    }));

    return {
      text:
        `${items.length} produit(s) trouvé(s) :\n` +
        items
          .map(
            (item) =>
              `- ${item.name} — ${item.priceLabel} — stock ${item.stock} — ${item.category ?? "sans catégorie"}`,
          )
          .join("\n"),
      payload: { kind: "products", items },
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
      .from("products")
      .select("id, name, price, stock, category, rating")
      .in("id", ids);

    const rows = (data ?? []) as Array<Record<string, unknown>>;
    if (rows.length < 2) return { text: "Produits introuvables : comparaison impossible." };

    const items = rows.map((row) => ({
      id: String(row.id),
      name: String(row.name ?? ""),
      price: money(row.price),
      priceLabel: formatXof(row.price),
      stock: money(row.stock),
      rating: Number(row.rating ?? 0),
      category: (row.category as string | null) ?? null,
    }));

    const cheapest = [...items].sort((a, b) => a.price - b.price)[0];

    return {
      text:
        items
          .map(
            (item) =>
              `- ${item.name} : ${item.priceLabel}, stock ${item.stock}, note ${item.rating.toFixed(1)}/5`,
          )
          .join("\n") + `\nLe moins cher : ${cheapest.name}.`,
      payload: { kind: "products", items },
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

    const items = rows.map((row) => ({
      id: String(row.id),
      reference: String(row.id).slice(0, 8).toUpperCase(),
      status: String(row.status ?? ""),
      total: money(row.total_amount),
      totalLabel: formatXof(row.total_amount),
      createdAt: (row.created_at as string | null) ?? null,
      isOwnPurchase: String(row.user_id) === ctx.userId,
    }));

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
  listOrders,
  analyzeOrders,
];

