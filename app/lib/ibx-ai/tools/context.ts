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

/**
 * IDENTITÉ DU COMPTE CONNECTÉ — outil gratuit, toujours disponible.
 *
 * Répond à « Qui suis-je ? », « Quel type de compte ai-je ? », « Quel est le nom
 * de ma boutique ? », « Combien de produits ai-je ? » à partir des données
 * RÉELLES du serveur (session + `profiles` + `seller_profiles` + catalogue).
 *
 * Aucune donnée d'un autre compte n'est lisible : toutes les requêtes sont
 * filtrées par `ctx.userId` / `ctx.sellerId`. Aucun crédit n'est débité.
 */
const accountMe: IbxTool = {
  name: "account.me",
  label: "Mon compte",
  kind: "read",
  description:
    "Identité du compte CONNECTÉ : rôle réel (vendeur/acheteur), nom, boutique, nombre de " +
    "produits, stock, commandes. À utiliser pour « qui suis-je ? », « quel type de compte ? », " +
    "« le nom de ma boutique ? », « combien de produits ai-je ? ».",
  fields: {},
  async run(ctx): Promise<ToolResult> {
    /* Profil public du compte connecté (une seule ligne : la sienne). */
    const { data: profile } = await ctx.supabase
      .from("profiles")
      .select("id, display_name, email, phone, role, created_at")
      .eq("id", ctx.userId)
      .maybeSingle();

    const row = (profile ?? {}) as Record<string, unknown>;
    const displayName = String(row.display_name ?? "").trim();
    const roleLabel = ctx.sellerId
      ? "vendeur"
      : ctx.role === "admin"
        ? "administrateur"
        : ctx.role === "delivery_driver"
          ? "livreur"
          : "acheteur";

    const lines: string[] = [
      `Type de compte : ${roleLabel}.`,
      displayName ? `Nom : ${displayName}.` : "",
      row.email ? `E-mail du compte : ${String(row.email)}.` : "",
    ];

    const payload: Record<string, unknown> = {
      kind: "account",
      role: roleLabel,
      isSeller: ctx.sellerId !== null,
      displayName: displayName || null,
      email: row.email ? String(row.email) : null,
      /* Identifiant court : jamais l'UUID complet dans une réponse affichée. */
      accountRef: ctx.userId.slice(0, 8).toUpperCase(),
      shopName: null,
      products: null,
      stockUnits: null,
      orders: null,
      revenueLabel: null,
    };

    if (ctx.sellerId) {
      /* Boutique : SES données uniquement (`ctx.sellerId` vient de la session). */
      const { data: shop } = await ctx.supabase
        .from("seller_profiles")
        .select("shop_name, description, is_verified, rating, total_sales, country")
        .eq("id", ctx.sellerId)
        .maybeSingle();

      const shopRow = (shop ?? {}) as Record<string, unknown>;
      const shopName = String(shopRow.shop_name ?? "").trim();
      lines.push(`Boutique : ${shopName || "(nom non renseigné)"}.`);
      payload.shopName = shopName || null;

      /* Catalogue du vendeur : comptage + stock cumulé (une requête). */
      const { data: products } = await ctx.supabase
        .from("products")
        .select("id, stock, is_active")
        .eq("seller_id", ctx.sellerId)
        .limit(1000);

      const rows = (products ?? []) as Array<Record<string, unknown>>;
      const active = rows.filter((item) => item.is_active !== false);
      const stockUnits = active.reduce((sum, item) => sum + Number(item.stock ?? 0), 0);
      const outOfStock = active.filter((item) => Number(item.stock ?? 0) <= 0).length;

      lines.push(
        `Produits : ${active.length} actif(s)` +
          `${outOfStock > 0 ? `, dont ${outOfStock} en rupture` : ""}` +
          ` · ${stockUnits} unité(s) en stock.`,
      );
      payload.products = active.length;
      payload.stockUnits = stockUnits;

      if (Number(shopRow.total_sales ?? 0) > 0) {
        lines.push(`Ventes cumulées : ${Number(shopRow.total_sales)}.`);
        payload.revenueLabel = `${Number(shopRow.total_sales)} vente(s)`;
      }
    }

    /* Commandes RÉELLEMENT liées au compte (achats + ventes du vendeur). */
    const { count: buyerOrders } = await ctx.supabase
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("user_id", ctx.userId);

    payload.orders = Number(buyerOrders ?? 0);

    return {
      text: lines.filter(Boolean).join("\n"),
      payload,
    };
  },
};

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

export const CONTEXT_TOOLS: readonly IbxTool[] = [accountMe, chatContext, myProducts];

