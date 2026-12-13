/**
 * IBXpress – IBX AI : OUTILS VENDEUR (stock et ventes).
 *
 * Tous les chiffres sont calculés ICI, à partir des lignes réelles
 * (`products`, `order_items`, `orders`), pour le vendeur de la session.
 * Le modèle ne fait que reformuler : il ne calcule jamais un montant.
 */

import { boundedInt, formatXof, type IbxTool, type ToolResult } from "./types";
import { requireSellerContext } from "./guards";

function money(value: unknown): number {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount) : 0;
}

const inventoryList: IbxTool = {
  name: "inventory.list",
  label: "Consultation du stock",
  kind: "read",
  description:
    "Donne le stock réel des produits du vendeur : ruptures et stocks faibles. " +
    "À utiliser pour « mon stock », « qu'est-ce qui est épuisé ».",
  fields: { max_stock: "number", limit: "number" },
  requiredRole: "seller",
  async run(ctx, input): Promise<ToolResult> {
    const sellerId = requireSellerContext(ctx);
    const maxStock = boundedInt(input.max_stock, 5, 0, 10_000);
    const limit = boundedInt(input.limit, 15, 1, 30);

    const { data } = await ctx.supabase
      .from("products")
      .select("id, name, stock, price, is_active")
      .eq("seller_id", sellerId)
      .order("stock", { ascending: true })
      .limit(limit);

    const rows = (data ?? []) as Array<Record<string, unknown>>;
    if (rows.length === 0) {
      return { text: "Aucun produit dans cette boutique.", payload: { kind: "inventory", items: [] } };
    }

    const items = rows.map((row) => ({
      id: String(row.id),
      name: String(row.name ?? ""),
      stock: money(row.stock),
      price: money(row.price),
      priceLabel: formatXof(row.price),
      isActive: row.is_active === true,
      low: money(row.stock) <= maxStock,
    }));

    const outOfStock = items.filter((item) => item.stock <= 0);
    const lowStock = items.filter((item) => item.stock > 0 && item.low);

    return {
      text:
        `Stock (${items.length} produit(s)) :\n` +
        items.map((item) => `- ${item.name} : ${item.stock} en stock`).join("\n") +
        (outOfStock.length > 0
          ? `\nRuptures : ${outOfStock.map((item) => item.name).join(", ")}.`
          : "") +
        (lowStock.length > 0
          ? `\nStocks faibles (≤ ${maxStock}) : ${lowStock
              .map((item) => `${item.name} (${item.stock})`)
              .join(", ")}.`
          : ""),
      payload: {
        kind: "inventory",
        items,
        outOfStock: outOfStock.length,
        lowStock: lowStock.length,
      },
    };
  },
};


const salesStats: IbxTool = {
  name: "sales.stats",
  label: "Analyse des ventes",
  kind: "read",
  description:
    "Chiffre d'affaires, nombre de commandes et produits les plus vendus du vendeur sur une " +
    "période (par défaut 30 jours).",
  fields: { days: "number" },
  requiredRole: "seller",
  async run(ctx, input): Promise<ToolResult> {
    const sellerId = requireSellerContext(ctx);
    const days = boundedInt(input.days, 30, 1, 365);
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

    const { data: products } = await ctx.supabase
      .from("products")
      .select("id, name")
      .eq("seller_id", sellerId)
      .limit(500);

    const productRows = (products ?? []) as Array<Record<string, unknown>>;
    if (productRows.length === 0) {
      return { text: "Aucun produit : pas encore de vente à analyser." };
    }

    const nameById = new Map(productRows.map((row) => [String(row.id), String(row.name ?? "")]));

    const { data: items } = await ctx.supabase
      .from("order_items")
      .select("order_id, product_id, quantity, total_price")
      .in("product_id", [...nameById.keys()])
      .limit(1000);

    const itemRows = (items ?? []) as Array<Record<string, unknown>>;
    const orderIds = [...new Set(itemRows.map((row) => String(row.order_id)))];

    if (orderIds.length === 0) {
      return {
        text: `Aucune vente enregistrée sur les ${days} derniers jours.`,
        payload: { kind: "sales", revenue: 0, orders: 0, top: [], days },
      };
    }

    const { data: orders } = await ctx.supabase
      .from("orders")
      .select("id, status, created_at")
      .in("id", orderIds.slice(0, 500))
      .gte("created_at", since);

    const billable = new Set(["paid","confirmed","preparing","processing","shipped","in_delivery","delivered","completed","picked_up","ready_for_pickup"]);
    const orderDays = new Map((orders??[]).filter((row:Record<string,unknown>)=>billable.has(String(row.status)))
      .map((row:Record<string,unknown>)=>[String(row.id),String(row.created_at).slice(0,10)] as const));
    const validOrderIds = new Set(orderDays.keys());
    const daily = new Map<string,number>();

    let revenue = 0;
    let units = 0;
    const byProduct = new Map<string, { name: string; units: number; revenue: number }>();

    for (const row of itemRows) {
      if (!validOrderIds.has(String(row.order_id))) continue;
      const amount = money(row.total_price);
      const quantity = money(row.quantity);
      revenue += amount;
      const day=orderDays.get(String(row.order_id));
      if(typeof day==="string"&&day) daily.set(day,(daily.get(day)??0)+amount);
      units += quantity;

      const key = String(row.product_id);
      const current = byProduct.get(key) ?? {
        name: nameById.get(key) ?? "Produit",
        units: 0,
        revenue: 0,
      };
      current.units += quantity;
      current.revenue += amount;
      byProduct.set(key, current);
    }

    const top = [...byProduct.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5);

    return {
      text:
        `Sur ${days} jours : ${validOrderIds.size} commande(s), ${units} article(s), ` +
        `chiffre d'affaires ${formatXof(revenue)}.\n` +
        (top.length > 0
          ? `Meilleures ventes :\n${top
              .map((entry) => `- ${entry.name} : ${entry.units} article(s), ${formatXof(entry.revenue)}`)
              .join("\n")}`
          : "Aucune vente sur la période."),
      payload: {
        kind: "sales",
        revenue,
        revenueLabel: formatXof(revenue),
        daily:[...daily].sort(([a],[b])=>a.localeCompare(b)).map(([date,revenue])=>({date,revenue})),
        partial: itemRows.length>=1000||orderIds.length>500,
        orders: validOrderIds.size,
        units,
        top: top.map((entry) => ({ ...entry, revenueLabel: formatXof(entry.revenue) })),
        days,
      },
    };
  },
};



export const SELLER_TOOLS: readonly IbxTool[] = [inventoryList, salesStats];
