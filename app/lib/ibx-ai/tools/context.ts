/**
 * IBXpress – IBX AI : OUTILS DE CONTEXTE (conversations clients, mes produits).
 *
 * L'accès est vérifié à chaque appel : un vendeur ne voit QUE les fils de sa
 * fiche vendeur, un acheteur QUE ses propres fils. Aucun identifiant fourni par
 * le modèle ne peut ouvrir un fil étranger.
 */

import {
  boundedInt,
  boundedText,
  formatXof,
  type IbxTool,
  type SessionContext,
  type ToolResult,
} from "./types";
import { quoteUntrusted, requireSellerContext } from "./guards";

/** Le fil appartient-il à la session ? (acheteur OU vendeur du fil) */
export async function loadConversationForSession(
  ctx: SessionContext,
  conversationId: string,
): Promise<Record<string, unknown> | null> {
  const { data } = await ctx.supabase
    .from("conversations")
    .select("id, buyer_id, seller_id, product_id, order_id, status, last_message_at")
    .eq("id", conversationId)
    .maybeSingle();

  if (!data) return null;

  const row = data as Record<string, unknown>;
  const isBuyer = String(row.buyer_id) === ctx.userId;
  const isSeller = ctx.sellerId !== null && String(row.seller_id) === ctx.sellerId;
  if (!isBuyer && !isSeller && !ctx.isAdmin) return null;

  return row;
}

const chatContext: IbxTool = {
  name: "chat.context",
  label: "Lecture d'une conversation client",
  kind: "read",
  description:
    "Lit les derniers messages d'une conversation client autorisée, ou liste les conversations " +
    "récentes. À utiliser avant de proposer une réponse.",
  fields: { conversation_id: "string", limit: "number" },
  requiredRole: "seller",
  async run(ctx, input): Promise<ToolResult> {
    const sellerId = requireSellerContext(ctx);
    const conversationId = boundedText(input.conversation_id, 60);
    const limit = boundedInt(input.limit, 6, 1, 15);

    if (!conversationId) {
      const { data } = await ctx.supabase
        .from("conversations")
        .select("id, buyer_id, order_id, product_id, last_message_at, status")
        .eq("seller_id", sellerId)
        .order("last_message_at", { ascending: false })
        .limit(5);

      const rows = (data ?? []) as Array<Record<string, unknown>>;
      if (rows.length === 0) return { text: "Aucune conversation client pour cette boutique." };

      return {
        text:
          `${rows.length} conversation(s) récente(s) :\n` +
          rows
            .map(
              (row) =>
                `- ${String(row.id).slice(0, 8)} — ${row.order_id ? "liée à une commande" : "sans commande"} — MAJ ${String(row.last_message_at ?? "").slice(0, 10)}`,
            )
            .join("\n"),
        payload: {
          kind: "conversations",
          items: rows.map((row) => ({
            id: String(row.id),
            reference: String(row.id).slice(0, 8),
            orderId: (row.order_id as string | null) ?? null,
            lastMessageAt: (row.last_message_at as string | null) ?? null,
          })),
        },
      };
    }

    const conversation = await loadConversationForSession(ctx, conversationId);
    if (!conversation) return { text: "Conversation introuvable ou non autorisée." };

    const { data: messages } = await ctx.supabase
      .from("messages")
      .select("sender_role, body, created_at, type")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: false })
      .limit(limit);

    const rows = ((messages ?? []) as Array<Record<string, unknown>>).reverse();
    if (rows.length === 0) {
      return {
        text: "Cette conversation ne contient encore aucun message.",
        payload: { kind: "chat", conversationId, messages: [] },
      };
    }

    return {
      text:
        `Conversation ${conversationId.slice(0, 8)} :\n` +
        rows
          .map(
            (row) =>
              `- ${row.sender_role === "seller" ? "Vendeur" : row.sender_role === "buyer" ? "Client" : "Système"} : ` +
              quoteUntrusted("message client", row.body ?? "", 400),
          )
          .join("\n"),
      payload: {
        kind: "chat",
        conversationId,
        messages: rows.map((row) => ({
          role: String(row.sender_role ?? ""),
          body: String(row.body ?? "").slice(0, 500),
          createdAt: (row.created_at as string | null) ?? null,
        })),
      },
    };
  },
};

const myProducts: IbxTool = {
  name: "products.mine",
  label: "Mes produits",
  kind: "read",
  description:
    "Liste les produits du vendeur connecté (prix, stock, état). À utiliser pour « mes produits », " +
    "« modifie mon produit », « prépare une fiche comme celui-ci ».",
  fields: { query: "string", limit: "number" },
  requiredRole: "seller",
  async run(ctx, input): Promise<ToolResult> {
    const sellerId = requireSellerContext(ctx);
    const query = boundedText(input.query, 60);
    const limit = boundedInt(input.limit, 10, 1, 30);

    let request = ctx.supabase
      .from("products")
      .select("id, name, price, stock, category, is_active")
      .eq("seller_id", sellerId)
      .order("created_at", { ascending: false })
      .limit(limit);

    const safe = query.replace(/[%,()]/g, " ").trim();
    if (safe) request = request.ilike("name", `%${safe}%`);

    const { data } = await request;
    const rows = (data ?? []) as Array<Record<string, unknown>>;

    if (rows.length === 0) {
      return {
        text: "Aucun produit correspondant dans cette boutique.",
        payload: { kind: "products", items: [] },
      };
    }

    const items = rows.map((row) => ({
      id: String(row.id),
      name: String(row.name ?? ""),
      price: Math.round(Number(row.price ?? 0)),
      priceLabel: formatXof(row.price),
      stock: Math.round(Number(row.stock ?? 0)),
      category: (row.category as string | null) ?? null,
      isActive: row.is_active === true,
    }));

    return {
      text:
        `${items.length} produit(s) :\n` +
        items
          .map(
            (item) =>
              `- ${item.name} — ${item.priceLabel} — stock ${item.stock} — ${item.isActive ? "en ligne" : "hors ligne"}`,
          )
          .join("\n"),
      payload: { kind: "products", items },
    };
  },
};

export const CONTEXT_TOOLS: readonly IbxTool[] = [chatContext, myProducts];

