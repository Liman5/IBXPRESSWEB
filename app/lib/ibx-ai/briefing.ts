/**
 * IBXpress – IBX AI : ÉTAT DE LA BOUTIQUE au démarrage d'une conversation.
 *
 * Lit, avec les MÊMES outils de lecture et les MÊMES droits que le vendeur
 * (aucun accès supplémentaire), de quoi signaler spontanément : ruptures,
 * stocks faibles, conversations ouvertes, commandes récentes.
 *
 * COÛT : aucun crédit n'est débité (lecture interne), et le résultat est gardé
 * 5 minutes par vendeur pour ne pas solliciter la base à chaque message. Toute
 * erreur est ignorée : l'état est un bonus, il ne doit jamais bloquer le chat.
 */

import { formatBriefing, type BriefingFacts } from "./agentChain";
import type { IbxAiSession } from "./context/session";
import { runTool } from "./tools/registry";

const TTL_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 500;
const cache = new Map<string, { at: number; text: string }>();

function items(payload: unknown): Array<Record<string, unknown>> {
  const list = (payload as { items?: unknown } | null | undefined)?.items;
  return Array.isArray(list)
    ? list.filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
    : [];
}

async function safeRun(ctx: IbxAiSession, name: string, input: Record<string, unknown>) {
  try {
    const outcome = await runTool(ctx, name, input, ctx.pricing, ctx.planOrder);
    return outcome.result.payload ?? null;
  } catch {
    return null;
  }
}

/** Bloc de contexte prêt à injecter (chaîne vide si rien d'utile ou non vendeur). */
export async function loadShopBriefing(ctx: IbxAiSession): Promise<string> {
  if (!ctx.sellerId) return "";

  const key = `${ctx.userId}:${ctx.sellerId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.text;

  const [inventory, conversations, orders] = await Promise.all([
    safeRun(ctx, "inventory.list", { max_stock: 5, limit: 12 }),
    safeRun(ctx, "chat.context", { limit: 10 }),
    safeRun(ctx, "orders.list", { limit: 10 }),
  ]);

  const facts: BriefingFacts = {
    outOfStock: [],
    lowStock: [],
    openConversations: null,
    conversationsWithOrder: null,
    recentOrders: null,
    ordersByStatus: {},
  };

  for (const item of items(inventory)) {
    const name = typeof item.name === "string" ? item.name : "";
    const stock = Number(item.stock);
    if (!name || !Number.isFinite(stock)) continue;
    if (stock <= 0) facts.outOfStock.push(name);
    else if (item.low === true) facts.lowStock.push(`${name} (${stock})`);
  }

  const convs = items(conversations);
  if (convs.length > 0) {
    const open = convs.filter((entry) => String(entry.status ?? "") === "open");
    facts.openConversations = open.length;
    facts.conversationsWithOrder = open.filter((entry) => Boolean(entry.orderId)).length;
  }

  const orderRows = items(orders);
  if (orderRows.length > 0) {
    facts.recentOrders = orderRows.length;
    for (const row of orderRows) {
      const status = String(row.status ?? "").trim();
      if (status) facts.ordersByStatus[status] = (facts.ordersByStatus[status] ?? 0) + 1;
    }
  }

  const text = formatBriefing(facts);

  if (cache.size >= MAX_ENTRIES) cache.clear();
  cache.set(key, { at: Date.now(), text });
  return text;
}
