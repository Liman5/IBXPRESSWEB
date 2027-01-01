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
  if (!isBuyer && !isSeller) return null;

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
  fields: {section:"string"},
  async run(ctx,args={}): Promise<ToolResult> {
    if(args.section){
      const section=args.section
      let label="",value=""
      if(section==="coins"){
        const balance=await ctx.supabase.rpc("ibx_coin_balance",{actor:ctx.userId})
        if(balance.data!=null&&!balance.error&&Number.isSafeInteger(Number(balance.data))){
          label="Mes pièces";value=String(balance.data)+" IBX Coins"
        }
      }else if(section==="coupons"){
        const tickets=await ctx.supabase.from("ibx_collect").select("promo",{count:"exact",head:true}).eq("buyer",ctx.userId)
        if(tickets.count!=null&&!tickets.error){label="Coupons collectés, expirés inclus";value=String(tickets.count)}
      }else if(section==="affiliation"){
        const member=await ctx.supabase.from("ibx_aff_members").select("state").eq("uid",ctx.userId).maybeSingle()
        if(member.data?.state){label="Affiliation";value=String(member.data.state)}
      }
      if(!label)throw new Error("Information indisponible.")
      return {text:label+" · "+value,payload:{kind:"benefit",section,label,value}}
    }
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
    "récentes. Pour rechercher un nom de client, utilise search. Pour la suite, utilise offset. À utiliser avant de proposer une réponse.",
  fields: { conversation_id: "string", limit: "number", offset:"number", search:"string" },
  requiredRole: "seller",
  async run(ctx, input): Promise<ToolResult> {
    const sellerId = requireSellerContext(ctx);
    const conversationId = boundedText(input.conversation_id, 60);
    const limit = boundedInt(input.limit, 6, 1, 15);

    if (!conversationId) {
      const offset = boundedInt(input.offset,0,0,1000000);
      const search = boundedText(input.search,60).trim();
      const pageSize = search ? 50 : 6;
      const { data,error } = await ctx.supabase
        .from("conversations")
        .select("id, buyer_id, order_id, product_id, last_message_at, status")
        .eq("seller_id", sellerId)
        .neq("status","closed")
        .order("last_message_at", { ascending: false })
        .order("id",{ascending:true})
        .range(offset,offset+pageSize);
      if(error) throw new Error("Liste des clients indisponible.");
      const hasNext=(data?.length??0)>pageSize;

      let rows = [...new Map(((data??[]).slice(0,pageSize) as Array<Record<string,unknown>>).filter(x=>x.status!=="closed").map(x=>[x.id,x])).values()];
      if (!rows.length && !offset) return { text: "Aucune conversation client pour cette boutique." };

      /* Acheteur + dernier message : deux requêtes groupées, aucun N+1. */
      const conversationIds = rows.map((row) => String(row.id));
      const buyerIds = [...new Set(rows.map((row) => String(row.buyer_id ?? "")))].filter(Boolean);

      const [{ data: buyerRows }, { data: messageRows }] = await Promise.all([
        buyerIds.length > 0
          ? ctx.supabase.from("profiles").select("id, full_name").in("id", buyerIds)
          : Promise.resolve({ data: [] as Record<string, unknown>[] }),
        ctx.supabase
          .from("messages")
          .select("conversation_id, body, created_at")
          .in("conversation_id", conversationIds)
          .order("created_at", { ascending: false })
          .limit(60),
      ]);

      const clientNameById = new Map<string, string>();
      for (const buyer of (buyerRows ?? []) as Array<Record<string, unknown>>) {
        const name = String(buyer.full_name || "").trim();
        if (name) clientNameById.set(String(buyer.id), name);
      }

      const fold=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
      if(search)rows=rows.filter(r=>fold(clientNameById.get(String(r.buyer_id))||"").includes(fold(search)));
      const more=hasNext||rows.length>6;
      const nextOffset=rows.length>6?offset+data!.findIndex(r=>r.id===rows[6].id):offset+pageSize;
      rows=rows.slice(0,6);
      /* Dernier message connu par conversation (le flux est trié décroissant). */
      const previewById = new Map<string, string>();
      for (const message of (messageRows ?? []) as Array<Record<string, unknown>>) {
        const key = String(message.conversation_id);
        if (previewById.has(key)) continue;
        previewById.set(key, String(message.body ?? "").slice(0, 160));
      }

      return {
        text:
          `${rows.length} conversation(s) récente(s) :\n` +
          rows
            .map(
              (row) =>
                `- [conversation_id: ${String(row.id)}] ${clientNameById.get(String(row.buyer_id ?? "")) ?? "Client"} — ${String(row.status ?? "")} ` +
                `— ${row.order_id ? "liée à une commande" : "sans commande"} — MAJ ${String(row.last_message_at ?? "").slice(0, 10)}` +
                (previewById.get(String(row.id))
                  ? ` — dernier message : ${quoteUntrusted("message client", previewById.get(String(row.id)), 160)}`
                  : ""),
            )
            .join("\n"),
        payload: {
          kind: "conversations", search, offset, nextOffset:more?nextOffset:null,
          items: rows.map((row) => ({
            id: String(row.id),
            reference: String(row.id).slice(0, 8),
            clientName: clientNameById.get(String(row.buyer_id ?? "")) ?? null,
            preview: previewById.get(String(row.id)) ?? null,
            status: String(row.status ?? ""),
            orderId: (row.order_id as string | null) ?? null,
            lastMessageAt: (row.last_message_at as string | null) ?? null,
            dateLabel: String(row.last_message_at ?? "").slice(0, 10),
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

/**
 * Comparaison TOLÉRANTE (accents, majuscules, pluriels simples, mot partiel).
 * Permet de retrouver « iphone » → « iPhone 13 », « meuble » → « Meuble Salon »,
 * « informatique » → catégorie correspondante, sans exiger le nom exact.
 */
function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function queryTokens(query: string): string[] {
  return normalizeText(query)
    .split(" ")
    .map((word) => (word.length > 4 && word.endsWith("s") ? word.slice(0, -1) : word))
    .filter((word) => word.length >= 2);
}

// Une lettre omise, inversée ou remplacée. Réservé à la recherche en lecture seule.
function closeWord(word:string, token:string) {
  if(token.length<5 || /\d/.test(token+word) || Math.abs(word.length-token.length)>1) return false;
  let i=0;
  while(i<token.length && word[i]===token[i]) i++;
  if(word.length!==token.length) return word.length>token.length
    ? word.slice(i+1)===token.slice(i) : word.slice(i)===token.slice(i+1);
  return word.slice(i+1)===token.slice(i+1) ||
    (word[i]===token[i+1] && word[i+1]===token[i] && word.slice(i+2)===token.slice(i+2));
}

/** Score 0 = aucun rapport. Plus haut = plus pertinent. */
function productScore(row: Record<string, unknown>, tokens: readonly string[]): number {
  const name = normalizeText(String(row.name ?? ""));
  const category = normalizeText(String(row.category ?? ""));
  const description = normalizeText(String(row.description ?? ""));
  const id = String(row.id ?? "");

  let score = 0;
  for (const token of tokens) {
    if (name === token) score += 100;
    else if (name.startsWith(token)) score += 70;
    else if (name.includes(token)) score += 60;
    else if (name.split(/\s+/).some(word=>closeWord(word,token))) score += 45;
    else if (category.includes(token)) score += 35;
    else if (description.includes(token)) score += 20;
  }
  if (tokens.length > 0 && tokens.every((token) => name.includes(token))) score += 25;
  if (id && normalizeText(id).includes(normalizeText(tokens.join(" ")))) score += 90;
  return score;
}

/** Date courte lisible (jj/mm hh:mm), jamais de fuseau technique affiché. */
function shortDate(value: string | null): string {
  if (!value) return "date inconnue";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "date inconnue";
  return date.toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const myProducts: IbxTool = {
  name: "products.mine",
  label: "Mes produits",
  kind: "read",
  description:
    "Liste et RETROUVE les produits du vendeur connecté (par nom, identifiant ou description). " +
    "Renvoie prix, prix barré, stock, catégorie, images et état. À utiliser pour « mes produits », " +
    "« quel est le stock de X », « modifie le produit X », « ce produit est en rupture ».",
  fields: { query: "string", limit: "number" },
  requiredRole: "seller",
  async run(ctx, input): Promise<ToolResult> {
    const sellerId = requireSellerContext(ctx);
    const query = boundedText(input.query, 60);
    const limit = boundedInt(input.limit, 10, 1, 30);

    const columns =
      "id, name, description, price, old_price, stock, category, is_active, image_url, images, created_at";
    const safe = query.replace(/[%,()]/g, " ").trim();
    const words = queryTokens(safe);
    const qualifiers = new Set(["smartphone","telephone","portable","mobile","produit","article","mon","ma"]);
    const specific = words.filter((word) => !qualifiers.has(word));
    const tokens = specific.length ? specific : words;

    /*
     * RECHERCHE TOLÉRANTE : on récupère les produits du vendeur (borné) puis on
     * CLASSE localement — accents, majuscules, pluriels et mots partiels sont
     * donc acceptés, sans exiger le nom exact ni l'identifiant.
     */
    const loadCatalog = () => ctx.supabase.from("products").select(columns).eq("seller_id", sellerId);
    const catalog = loadCatalog();
    const terms = tokens.filter((token) => /^[a-z0-9]+$/.test(token)).slice(0, 6);
    const filtered = terms.length ? catalog.or(terms.flatMap((token) => ["name", "description", "category"].map((column) => column + ".ilike.%" + token + "%")).join(",")) : catalog;
    let result = await filtered.order("created_at", { ascending: false }).limit(tokens.length ? 100 : limit);
    if (!result.error && terms.length && !result.data?.length) {
      result = await loadCatalog().order("created_at", { ascending: false }).limit(100);
    }
    if (result.error) throw new Error("Catalogue de votre boutique indisponible.");

    const allRows = (result.data ?? []) as Array<Record<string, unknown>>;
    const rows =
      tokens.length > 0
        ? allRows
            .map((row) => ({ row, score: productScore(row, tokens) }))
            .filter((entry) => entry.score > 0)
            .sort((a, b) => b.score - a.score)
            .slice(0, limit)
            .map((entry) => entry.row)
        : allRows;

    if (rows.length === 0) {
      return {
        text: safe
          ? `Aucun produit de votre boutique ne correspond à « ${safe} ».`
          : "Votre boutique ne contient aucun produit.",
        payload: { kind: "products", items: [] },
      };
    }

    const items = rows.map((row) => {
      const images = Array.isArray(row.images)
        ? (row.images as unknown[]).filter((entry): entry is string => typeof entry === "string")
        : [];
      const main = typeof row.image_url === "string" && row.image_url ? row.image_url : images[0] ?? "";
      const price = Math.round(Number(row.price ?? 0));
      const oldPrice = row.old_price === null || row.old_price === undefined ? 0 : Math.round(Number(row.old_price));
      return {
        id: String(row.id),
        name: String(row.name ?? ""),
        description: (row.description as string | null) ?? null,
        price,
        priceLabel: formatXof(price),
        oldPrice: oldPrice > price ? oldPrice : 0,
        oldPriceLabel: oldPrice > price ? formatXof(oldPrice) : "",
        stock: Math.round(Number(row.stock ?? 0)),
        category: (row.category as string | null) ?? null,
        isActive: row.is_active === true,
        image: main || null,
        images: images.length > 0 ? images : main ? [main] : [],
      };
    });

    return {
      text:
        `${items.length} produit(s) :\n` +
        items
          .map(
            (item) =>
              `- ${item.name} — ${item.priceLabel}` +
              `${item.oldPriceLabel ? ` (barré ${item.oldPriceLabel})` : ""}` +
              ` — stock ${item.stock}${item.stock <= 0 ? " (RUPTURE)" : ""}` +
              ` — ${item.isActive ? "en ligne" : "hors ligne"}` +
              `${item.images.length > 0 ? ` — ${item.images.length} image(s)` : " — sans image"}`,
          )
          .join("\n"),
      payload: { kind: "products", items, mine: true },
    };
  },
};

/**
 * HISTORIQUE DES ACTIONS IBX AI — ce que l'assistant a RÉELLEMENT préparé,
 * exécuté ou refusé. Permet de répondre à « qu'est-ce que tu viens de
 * modifier ? » à partir de la base, jamais d'une supposition.
 */
const recentActions: IbxTool = {
  name: "actions.recent",
  label: "Historique de mes actions IBX AI",
  kind: "read",
  description:
    "Liste les dernières actions d'IBX AI sur ce compte (préparées, exécutées, refusées, " +
    "échouées) avec leur contenu. À utiliser pour « qu'est-ce que tu viens de modifier ? », " +
    "« la dernière action », « l'historique de mes modifications ».",
  fields: { limit: "number", status: "string" },
  async run(ctx, input): Promise<ToolResult> {
    const limit = boundedInt(input.limit, 8, 1, 20);
    const status = boundedText(input.status, 20);

    let request = ctx.supabase
      .from("ibx_ai_actions")
      .select("id, tool, status, payload, result, created_at, executed_at")
      .neq("tool","campaigns.saveDraft")
      .eq("user_id", ctx.userId)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (status) request = request.eq("status", status);

    const { data } = await request;
    const rows = (data ?? []) as Array<Record<string, unknown>>;

    if (rows.length === 0) {
      return {
        text: "Aucune action IBX AI enregistrée sur ce compte pour le moment.",
        payload: { kind: "actions", items: [] },
      };
    }

    const label: Record<string, string> = {
      prepared: "préparée (en attente de confirmation)",
      approved: "approuvée",
      executed: "exécutée",
      rejected: "refusée",
      expired: "expirée",
      failed: "échouée",
    };

    const items = rows.map((row) => {
      const payload = (row.payload ?? {}) as Record<string, unknown>;
      const result = (row.result ?? {}) as Record<string, unknown>;
      const name =
        typeof payload.name === "string"
          ? payload.name
          : typeof result.productName === "string"
            ? result.productName
            : null;
      const price = payload.price ?? result.price ?? null;
      const stock = payload.stock ?? payload.stock_add ?? result.stock ?? null;
      const tool = String(row.tool ?? "");

      const summary =
        tool === "products.publish"
          ? `Produit ${payload.productId ? "modifié" : "publié"}${name ? ` : « ${name} »` : ""}` +
            `${price !== null ? ` · ${Math.round(Number(price))} FCFA` : ""}` +
            `${payload.stock_add !== undefined ? ` · stock +${payload.stock_add}` : ""}` +
            `${payload.stock !== undefined && payload.stock_add === undefined ? ` · stock ${stock}` : ""}`
          : tool === "chat.send"
            ? "Message envoyé à un client"
            : tool === "invoices.create"
              ? "Facture créée"
              : tool;

      return {
        id: String(row.id),
        tool,
        status: String(row.status ?? ""),
        statusLabel: label[String(row.status ?? "")] ?? String(row.status ?? ""),
        summary,
        productName: name,
        createdAt: (row.created_at as string | null) ?? null,
        executedAt: (row.executed_at as string | null) ?? null,
      };
    });

    return {
      text:
        `${items.length} action(s) IBX AI (de la plus récente à la plus ancienne) :\n` +
        items
          .map(
            (item) =>
              `- ${item.summary} — ${item.statusLabel}` +
              ` — ${shortDate(item.executedAt ?? item.createdAt)}`,
          )
          .join("\n"),
      payload: { kind: "actions", items },
    };
  },
};

export const CONTEXT_TOOLS: readonly IbxTool[] = [
  accountMe,
  chatContext,
  myProducts,
  recentActions,
];

