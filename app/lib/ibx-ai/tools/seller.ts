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

    const { data,error } = await ctx.supabase
      .from("products")
      .select("id, name, stock, price, is_active, product_variants(stock,is_active)")
      .eq("seller_id", sellerId)
      .order("stock", { ascending: true })
      .limit(limit);

    if(error) throw new Error("Stock temporairement indisponible.");
    const rows = ((data ?? []) as Array<Record<string, unknown>>).map((row):Record<string,unknown>=>{
      const variants=(row.product_variants??[]) as Record<string,unknown>[];
      return variants.length?{...row,stock:variants.reduce((n,v)=>n+(v.is_active?money(v.stock):0),0)}:row;
    });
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
    "période (par défaut 30 jours). Pour les performances publicitaires, utiliser scope ads.",
  fields: { days: "number", scope:"string" },
  requiredRole: "seller",
  async run(ctx, input): Promise<ToolResult> {
    const sellerId = requireSellerContext(ctx);
    const days = boundedInt(input.days, 30, 1, 365);
    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);
    start.setUTCDate(start.getUTCDate() - days + 1);
    const since = start.toISOString();

    if(input.scope==="ads"){
      const daily=Array.from({length:days},(_,i)=>({date:new Date(start.getTime()+86400000*i).toISOString().slice(0,10),impressions:0,clicks:0,orders:0}));
      const byDay=new Map(daily.map(d=>[d.date,d]));
      let partial=true;
      for(let offset=0;offset<20000;offset+=500){
        const {data,error}=await ctx.supabase.from("banner_campaign_events")
          .select("id,kind,created_at,banner_campaigns!inner(seller_id,payer_id,is_sandbox)")
          .eq("banner_campaigns.seller_id",sellerId).eq("banner_campaigns.payer_id",ctx.userId)
          .eq("banner_campaigns.is_sandbox",false).gte("created_at",since)
          .in("kind",["impression","click","order"]).order("id").range(offset,offset+499);
        if(error) throw new Error("Statistiques publicitaires indisponibles.");
        for(const event of data??[]){
          const day=byDay.get(String(event.created_at).slice(0,10));
          if(!day) continue;
          if(event.kind==="impression") day.impressions++;
          if(event.kind==="click") day.clicks++;
          if(event.kind==="order") day.orders++;
        }
        if((data??[]).length<500){partial=false;break;}
      }
      const summary=daily.reduce((a,b)=>({impressions:a.impressions+b.impressions,clicks:a.clicks+b.clicks,orders:a.orders+b.orders}),{impressions:0,clicks:0,orders:0});
      return {text:(partial?"Résultat partiel. ":"")+days+" jours de publicité · "+summary.impressions+" impressions · "+summary.clicks+" clics · "+summary.orders+" commandes attribuées.",payload:{kind:"ads_stats",daily,days,partial,...summary}};
    }
    const billable = new Set(["paid", "confirmed", "preparing", "processing", "shipped", "in_delivery",
      "delivered", "completed", "picked_up", "ready_for_pickup"]);
    const itemRows: Record<string, unknown>[] = [];
    const chunk = 500;
    for (let from = 0; from < 20_000; from += chunk) {
      const { data, error } = await ctx.supabase.from("order_items")
        .select("id,order_id,product_id,product_name,quantity,total_price,orders!inner(created_at,status)")
        .eq("seller_id", sellerId)
        .gte("orders.created_at", since)
        .order("id", { ascending: true })
        .range(from, from + chunk - 1);
      if (error) throw new Error("Les ventes de cette boutique sont temporairement indisponibles.");
      itemRows.push(...(data ?? []));
      if ((data?.length ?? 0) < chunk) break;
    }
    const orderDays = new Map<string, string>();
    for (const row of itemRows) {
      const order = (Array.isArray(row.orders) ? row.orders[0] : row.orders) as { created_at?: string; status?: string } | undefined;
      if (order?.created_at && billable.has(String(order.status))) orderDays.set(String(row.order_id), order.created_at.slice(0, 10));
    }
    const counts = new Map<string,number>();
    for(const day of orderDays.values()) counts.set(day,(counts.get(day)??0)+1);
    const validOrderIds = new Set(orderDays.keys());
    const daily = new Map<string, number>();
    for (let day = 0; day < days; day += 1) {
      daily.set(new Date(start.getTime() + day * 86_400_000).toISOString().slice(0, 10), 0);
    }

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
        name: String(row.product_name ?? "Produit"),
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
        daily:[...daily].sort(([a],[b])=>a.localeCompare(b)).map(([date,revenue])=>({date,revenue,orders:counts.get(date)??0})),
        partial: itemRows.length >= 20_000,
        orders: validOrderIds.size,
        units,
        top: top.map((entry) => ({ ...entry, revenueLabel: formatXof(entry.revenue) })),
        days,
      },
    };
  },
};



export const SELLER_TOOLS: readonly IbxTool[] = [inventoryList, salesStats];
