import { listProductMedia } from "../products/productMediaService";
/**
 * IBXpress – Chat marketplace : service serveur (SERVEUR UNIQUEMENT).
 *
 * Règles appliquées ici, sans exception :
 *   * l'identité vient de la SESSION (`userId`), jamais d'un identifiant envoyé
 *     par le client ;
 *   * l'appartenance à une conversation est revérifiée à CHAQUE lecture ou
 *     écriture (`loadConversationAccess`) : un vendeur ne voit jamais les fils
 *     d'un autre vendeur, un acheteur jamais ceux d'un autre acheteur ;
 *   * le côté de l'auteur (`buyer` / `seller`) est déduit de la conversation,
 *     pas du message reçu ;
 *   * une pièce jointe doit appartenir au dossier du fil ET exister réellement
 *     dans le stockage privé (taille et type revérifiés) ;
 *   * les images ne sont jamais exposées par un lien public : le serveur délivre
 *     une URL signée de courte durée, après contrôle d'accès.
 *
 * Rien ici ne déclenche de paiement ni de création de commande : les messages
 * `invoice` et `order_reference` sont seulement transportés et affichés.
 */

import { HttpError } from "../http";
import { STORAGE_BUCKETS, STORAGE_SCOPES, verifyUploadedFile } from "../storage";
import { presignGet } from "../storage/r2Client";
import { objectKeyBelongsTo } from "../storage/paths";
import type { ServiceClient } from "../delivery/missionService";
import type {
  ChatAttachment,
  ChatMessage,
  ChatMessageMetadata,
  ChatMessageType,
  ChatSenderRole,
  ConversationDetail,
  ConversationSummary,
} from "./types";
import { buildConversationPreview, buildMessagePreview, CHAT_MEDIA_LIMITS, MAX_ATTACHMENTS_PER_MESSAGE, MAX_MESSAGE_LENGTH } from "./validation";
import { messageRights } from "./permissions";
import { isRecipientActive, notifyChat } from "./notify";
import { cancelDue } from "../notifications/outbox";
import {
  clampConversationLimit,
  clampWindowDays,
  parseCursor,
  windowStartIso,
} from "./pagination";
import { dispatchToExternalChannel } from "./channels";
import type { ChatChannelName } from "./channels";

type DbRow = Record<string, unknown>;

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNullableString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asIso(value: unknown): string {
  if (typeof value === "string" && value.length > 0) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return new Date(0).toISOString();
}

function asMetadata(value: unknown): ChatMessageMetadata {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return value as ChatMessageMetadata;
}

/* ─────────────────────────── Lecture de base ─────────────────────────── */

export interface SellerIdentity {
  id: string;
  shopName: string;
}

/** Fiche vendeur de l'utilisateur connecté — null s'il n'est pas vendeur. */
export async function loadSellerIdentity(
  supabase: ServiceClient,
  userId: string,
): Promise<SellerIdentity | null> {
  const { data, error } = await supabase
    .from("seller_profiles")
    .select("id, shop_name")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw new HttpError(500, `Fiche vendeur illisible : ${error.message}`);
  if (!data) return null;
  return { id: String(data.id), shopName: asString(data.shop_name, "Boutique") };
}

/**
 * Identifiant du PROFIL derrière une fiche vendeur.
 *
 * Sert à prévenir le bon destinataire (une notification s'adresse à un profil,
 * pas à une boutique).
 */
export async function loadSellerUserId(
  supabase: ServiceClient,
  sellerId: string,
): Promise<string | null> {
  if (typeof sellerId !== "string" || sellerId.length === 0) return null;

  const { data } = await supabase
    .from("seller_profiles")
    .select("user_id")
    .eq("id", sellerId)
    .maybeSingle();

  return data?.user_id ? String(data.user_id) : null;
}

/** Message enregistré → objet du domaine. */
function mapMessageRow(row: DbRow): ChatMessage {
  /**
   * SUPPRESSION LOGIQUE : la ligne est conservée (traçabilité), mais son contenu
   * n'est plus exposé. L'interface affiche « Message supprimé » à sa place — on
   * ne fait pas disparaître l'échange comme s'il n'avait jamais eu lieu.
   */
  const deleted = Boolean(row.deleted_at);

  return {
    id: String(row.id),
    conversationId: String(row.conversation_id),
    senderId: asNullableString(row.sender_id),
    senderRole: asString(row.sender_role, "buyer") as ChatSenderRole,
    type: asString(row.type, "text") as ChatMessageType,
    body: deleted ? null : asNullableString(row.body),
    metadata: deleted ? {} : asMetadata(row.metadata),
    createdAt: asIso(row.created_at),
    listenedAt:asNullableString(row.listened_at),voiceNonce:asNullableString(row.voice_nonce),
    deliveredAt: asNullableString(row.delivered_at),
    readAt: asNullableString(row.read_at),
    editedAt: asNullableString(row.edited_at),
    deletedAt: asNullableString(row.deleted_at),
  };
}

export interface ConversationAccess {
  conversation: DbRow;
  /** Côté de l'appelant dans CE fil : `buyer` ou `seller`. */
  side: "buyer" | "seller";
}

/**
 * Charge une conversation SI l'appelant y participe.
 * Sinon : 404 (fil inexistant) ou 403 (fil d'un autre) — jamais de fuite.
 */
export async function loadConversationAccess(
  supabase: ServiceClient,
  conversationId: string,
  userId: string,
): Promise<ConversationAccess> {
  if (typeof conversationId !== "string" || conversationId.trim().length === 0) {
    throw new HttpError(400, "Conversation manquante.");
  }

  const { data, error } = await supabase
    .from("conversations")
    .select("*")
    .eq("id", conversationId)
    .maybeSingle();

  if (error) throw new HttpError(500, `Conversation illisible : ${error.message}`);
  if (!data) throw new HttpError(404, "Conversation introuvable.");

  const conversation = data as DbRow;
  if (asString(conversation.buyer_id) === userId) return { conversation, side: "buyer" };

  const seller = await loadSellerIdentity(supabase, userId);
  if (seller && asString(conversation.seller_id) === seller.id) {
    return { conversation, side: "seller" };
  }

  throw new HttpError(403, "Cette conversation ne vous appartient pas.");
}

/** Colonne d'état de lecture correspondant au côté de l'appelant. */
function readColumn(side: "buyer" | "seller"): string {
  return side === "buyer" ? "buyer_last_read_at" : "seller_last_read_at";
}

/**
 * Nombre RÉEL de messages non lus d'un destinataire dans un fil.
 *
 * SOURCE DE VÉRITÉ : la table `messages` (jamais un compteur incrémenté à la
 * main). C'est ce nombre qui est écrit dans la cloche et dans le digest, donc
 * l'écran Messages et la notification ne peuvent pas diverger.
 */
async function countUnreadForRecipient(
  supabase: ServiceClient,
  conversationId: string,
  recipientId: string,
  lastReadAt: string | null,
): Promise<number> {
  let query = supabase
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("conversation_id", conversationId)
    .neq("sender_id", recipientId);

  if (lastReadAt) query = query.gt("created_at", lastReadAt);

  const { count, error } = await query;
  if (error) return 1;
  return Math.max(0, count ?? 0);
}

/* ───────────────────── Création / récupération d'un fil ───────────────────── */

export interface FindConversationParams {
  userId: string;
  /** Flux acheteur → vendeur : identifiant de la fiche vendeur. */
  sellerId?: string | null;
  /** Produit concerné (facultatif : conversation générale). */
  productId?: string | null;
  /** Variante du produit concerné (couleur, taille…). */
  productVariantId?: string | null;
  /** Flux vendeur → acheteur : identifiant du client à contacter. */
  buyerId?: string | null;
  deliveryContact?: boolean;
}

/**
 * Retrouve la conversation ouverte (acheteur, vendeur, produit) ou la crée.
 * Aucun doublon : l'index unique partiel de la migration 52 garantit qu'un
 * second appel concurrent retombe sur la même ligne.
 */
export async function findOrCreateConversation(
  supabase: ServiceClient,
  params: FindConversationParams,
): Promise<DbRow> {
  const { userId } = params;
  const productId = params.productId?.trim() || null;
  const variantId = params.productVariantId?.trim() || null;

  let buyerId: string;
  let sellerId: string;

  if (params.buyerId && params.buyerId !== userId) {
    // Le vendeur ouvre un fil vers un client : il doit être LE vendeur.
    const seller = await loadSellerIdentity(supabase, userId);
    if (!seller) throw new HttpError(403, "Réservé aux vendeurs.");
    sellerId = seller.id;
    buyerId = params.buyerId;
  } else {
    buyerId = userId;
    sellerId = (params.sellerId ?? "").trim();
    if (sellerId.length === 0) throw new HttpError(400, "Vendeur manquant.");
  }

  // Le produit, s'il est fourni, doit appartenir au vendeur de la conversation.
  if (productId) {
    const { data: product, error } = await supabase
      .from("products")
      .select("id, seller_id")
      .eq("id", productId)
      .maybeSingle();
    if (error) throw new HttpError(500, `Produit illisible : ${error.message}`);
    if (!product) throw new HttpError(404, "Produit introuvable.");
    if (asString(product.seller_id) !== sellerId) {
      throw new HttpError(409, "Ce produit n'appartient pas à ce vendeur.");
    }
  }

  const findOpen = async (): Promise<DbRow | null> => {
    const query = supabase
      .from("conversations")
      .select("*")
      .eq("buyer_id", buyerId)
      .eq("seller_id", sellerId)
      .eq("status", "open");

    /* Le fil est UNIQUE par couple : le produit ne filtre plus rien. */
    const { data, error } = await query.limit(1).maybeSingle();
    if (error) throw new HttpError(500, `Conversation illisible : ${error.message}`);
    return (data as DbRow | null) ?? null;
  };

  async function protect(row:DbRow){
 if(params.deliveryContact&&!row.delivery_contact){
 const {error}=await supabase.from("conversations").update({delivery_contact:true}).eq("id",asString(row.id));
 if(error)throw new HttpError(409,"Discussion professionnelle indisponible.");
 }
 return row;
 }
 const existing = await findOpen();

  if (existing) {
    /*
     * Produit différent de celui du fil : on met à jour le POINTEUR produit
     * (carte affichée en tête du fil) au lieu d'ouvrir une nouvelle
     * conversation. C'est ce qui garantit « un seul chat par couple ».
     */
    if (productId && asString(existing.product_id) !== productId) {
      const { error: updateError } = await supabase
        .from("conversations")
        .update({ product_id: productId, product_variant_id: variantId })
        .eq("id", asString(existing.id));
      if (!updateError) {
        return { ...existing, product_id: productId, product_variant_id: variantId };
      }
    }
    return protect(existing);
  }

  const { data: created, error: insertError } = await supabase
    .from("conversations")
    .insert({
      buyer_id: buyerId,
      seller_id: sellerId,
      product_id: productId,
      product_variant_id: variantId,
      ...(params.deliveryContact?{delivery_contact:true}:{}),
      channel: "internal",
      status: "open",
    })
    .select("*")
    .maybeSingle();

  if (insertError) {
    // Course entre deux clics : la ligne vient d'être créée par le même
    // utilisateur — on la relit au lieu d'échouer.
    if (insertError.code === "23505" || /duplicate key/i.test(insertError.message)) {
      const raced = await findOpen();
      if (raced) return protect(raced);
    }
    throw new HttpError(500, `Création de la conversation impossible : ${insertError.message}`);
  }
  if (!created) throw new HttpError(500, "La conversation n'a pas pu être créée.");

  return created as DbRow;
}

/* ───────────────────────────── Liste des fils ───────────────────────────── */

/**
 * Conversations de l'appelant (côté acheteur ET côté vendeur), triées par
 * dernière activité, avec aperçu du dernier message et compteur de non lus.
 *
 * Trois requêtes au total, quelle que soit la taille de la liste : les fils,
 * leurs derniers messages, puis un comptage exact des non lus UNIQUEMENT pour
 * les fils dont le dernier message n'est pas encore lu.
 */
export interface ListConversationsOptions {
  /** Nombre de conversations par page (20 par défaut, 40 max). */
  limit?: number;
  /** Curseur `last_message_at|id` fourni par la page précédente. */
  cursor?: string | null;
  /** Inclure les conversations archivées (défaut : non). */
  includeArchived?: boolean;
}

export async function listConversations(
  supabase: ServiceClient,
  userId: string,
  options: ListConversationsOptions = {},
): Promise<ConversationSummary[]> {
  const seller = await loadSellerIdentity(supabase, userId);

  const filter = seller
    ? `buyer_id.eq.${userId},seller_id.eq.${seller.id}`
    : `buyer_id.eq.${userId}`;

  const limit = clampConversationLimit(options.limit);
  const cursor = parseCursor(options.cursor);

  let query = supabase
    .from("conversations")
    .select("*")
    .or(filter)
    .order("last_message_at", { ascending: false })
    .limit(limit);

  if (cursor) query = query.lt("last_message_at", cursor.at);

  const { data: rows, error } = await query;

  if (error) throw new HttpError(500, `Conversations illisibles : ${error.message}`);

  const allRows = (rows ?? []) as DbRow[];
  /* Archivage : filtrage applicatif (la colonne peut ne pas exister encore). */
  const conversations = options.includeArchived
    ? allRows
    : allRows.filter((row) => !row.archived_at);
  if (conversations.length === 0) return [];

  const ids = conversations.map((row) => String(row.id));

  // Derniers messages : une requête bornée, puis premier message par fil.
  const { data: latestRows, error: latestError } = await supabase
    .from("messages")
    .select("id, conversation_id, sender_id, sender_role, type, body, metadata, created_at")
    .in("conversation_id", ids)
    .order("created_at", { ascending: false })
    .limit(Math.min(ids.length * 8, 600));

  if (latestError) throw new HttpError(500, `Messages illisibles : ${latestError.message}`);

  const lastByConversation = new Map<string, DbRow>();
  for (const row of (latestRows ?? []) as DbRow[]) {
    const key = String(row.conversation_id);
    if (!lastByConversation.has(key)) lastByConversation.set(key, row);
  }

  // Produits concernés (nom + visuel), boutiques et clients : lectures groupées.
  const productIds = [...new Set(conversations.map((row) => asNullableString(row.product_id)).filter(Boolean))] as string[];
  const sellerIds = [...new Set(conversations.map((row) => String(row.seller_id)))];
  const buyerIds = [...new Set(conversations.map((row) => String(row.buyer_id)))];

  const emptyResult = { data: [] as DbRow[] };

  const [productsRes, sellersRes, buyersRes] = await Promise.all([
    productIds.length > 0
      ? supabase.from("products").select("id, name, image_url").in("id", productIds)
      : Promise.resolve(emptyResult),
    sellerIds.length > 0
      ? supabase.from("seller_profiles").select("id, shop_name, user_id, logo_url, country").in("id", sellerIds)
      : Promise.resolve(emptyResult),
    buyerIds.length > 0
      ? supabase.from("profiles").select("id, full_name, email, avatar_url, phone").in("id", buyerIds)
      : Promise.resolve(emptyResult),
  ]);

  /*
   * PHOTOS DES BOUTIQUES : beaucoup n'ont pas encore de logo, mais le COMPTE
   * vendeur a une photo. On lit donc aussi ces comptes pour ne jamais afficher
   * un avatar vide côté client.
   */
  const sellerUserIds = [
    ...new Set(
      ((sellersRes.data ?? []) as DbRow[])
        .map((row) => asNullableString(row.user_id))
        .filter(Boolean),
    ),
  ] as string[];

  const sellerAccountsRes =
    sellerUserIds.length > 0
      ? await supabase
          .from("profiles")
          .select("id, avatar_url, phone")
          .in("id", sellerUserIds)
      : emptyResult;

  const sellerAccountAvatar = new Map<string, string | null>(
    ((sellerAccountsRes.data ?? []) as DbRow[]).map((row) => [
      String(row.id),
      asNullableString(row.avatar_url),
    ]),
  );

  /** Téléphone du COMPTE vendeur : sert au bouton d'appel côté acheteur. */
  const sellerAccountPhone = new Map<string, string | null>(
    ((sellerAccountsRes.data ?? []) as DbRow[]).map((row) => [
      String(row.id),
      asNullableString(row.phone),
    ]),
  );

  const productById = new Map<string, DbRow>(
    ((productsRes.data ?? []) as DbRow[]).map((row) => [String(row.id), row]),
  );
  const sellerById = new Map<string, DbRow>(
    ((sellersRes.data ?? []) as DbRow[]).map((row) => [String(row.id), row]),
  );
  const buyerById = new Map<string, DbRow>(
    ((buyersRes.data ?? []) as DbRow[]).map((row) => [String(row.id), row]),
  );

  // Comptage exact des non lus, fil par fil, seulement si nécessaire.
  const summaries: ConversationSummary[] = [];

  for (const row of conversations) {
    const id = String(row.id);
    const side: "buyer" | "seller" = asString(row.buyer_id) === userId ? "buyer" : "seller";
    const lastReadAt = asNullableString(row[readColumn(side)]);
    const last = lastByConversation.get(id) ?? null;
    const lastAt = last ? asIso(last.created_at) : asIso(row.last_message_at);

    const fromOther = last !== null && asString(last.sender_id) !== userId;
    const pending =
      fromOther && (lastReadAt === null || new Date(lastAt).getTime() > new Date(lastReadAt).getTime());

    let unreadCount = 0;
    if (pending) {
      let countQuery = supabase
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("conversation_id", id)
        .not("sender_id", "is", null)
        .neq("sender_id", userId);

      if (lastReadAt) countQuery = countQuery.gt("created_at", lastReadAt);

      const { count } = await countQuery;
      unreadCount = typeof count === "number" ? count : 1;
    }

    const sellerRow = sellerById.get(asString(row.seller_id));
    const productRow = asNullableString(row.product_id)
      ? productById.get(asString(row.product_id))
      : null;

    // Nom affiché : la boutique côté acheteur, le client côté vendeur.
    const buyerRow = buyerById.get(asString(row.buyer_id));
    const counterpartName =
      side === "buyer"
        ? asString(sellerRow?.shop_name, "Boutique")
        : asNullableString(buyerRow?.full_name) ??
          (row.delivery_contact?"Livreur":asNullableString(buyerRow?.email)) ??
          "Client";

    summaries.push({
      id,
      buyerId: asString(row.buyer_id),
      sellerId: asString(row.seller_id),
      side,
      counterpartName,
      counterpartUserId: side === "buyer" ? asNullableString(sellerRow?.user_id) : asNullableString(row.buyer_id),
      /* Avatar de l'interlocuteur : logo de la boutique (sinon photo du compte) ou photo du client. */
      counterpartAvatarUrl:
        side === "buyer"
          ? asNullableString(sellerRow?.logo_url) ??
            sellerAccountAvatar.get(asNullableString(sellerRow?.user_id) ?? "") ??
            null
          : asNullableString(buyerRow?.avatar_url),
      productId: asNullableString(row.product_id),
      productName: productRow ? asString(productRow.name) : null,
      productImageUrl: productRow ? asNullableString(productRow.image_url) : null,
      /**
       * APPEL DIRECT : numéro de l'interlocuteur + pays de la boutique (ISO-2)
       * pour composer l'indicatif. Côté acheteur, on prend le téléphone du
       * COMPTE vendeur (la boutique n'a pas de colonne téléphone dédiée).
       */
      counterpartPhone:
        side === "buyer"
          ? sellerAccountPhone.get(asNullableString(sellerRow?.user_id) ?? "") ?? null
          : row.delivery_contact?null:asNullableString(buyerRow?.phone),
      counterpartCountry: asNullableString(sellerRow?.country),
      orderId: asNullableString(row.order_id),
      channel: asString(row.channel, "internal") as ConversationSummary["channel"],
      status: asString(row.status, "open") as ConversationSummary["status"],
      lastMessageAt: lastAt,
      lastMessage: buildConversationPreview(
        last ? mapMessageRow(last) : null,
        userId,
      ),
      unreadCount,
      /* Présence et accusés de réception : dernière lecture de l'AUTRE côté. */
      counterpartLastReadAt: asNullableString(
        row[readColumn(side === "buyer" ? "seller" : "buyer")],
      ),
      createdAt: asIso(row.created_at),
    });
  }

  return summaries;
}

/** Détail d'un fil (panneau d'informations). */
export async function loadConversationDetail(
  supabase: ServiceClient,
  conversationId: string,
  userId: string,
): Promise<ConversationDetail> {
  const { conversation, side } = await loadConversationAccess(supabase, conversationId, userId);
  const summaries = await listConversations(supabase, userId);
  const summary = summaries.find((item) => item.id === conversationId);

  const [sellerRes, buyerRes] = await Promise.all([
    supabase
      .from("seller_profiles")
      .select("shop_name, user_id, logo_url, country")
      .eq("id", asString(conversation.seller_id))
      .maybeSingle(),
    supabase
      .from("profiles")
      .select("full_name, email, avatar_url, phone")
      .eq("id", asString(conversation.buyer_id))
      .maybeSingle(),
  ]);

  /**
   * Photo du VENDEUR : la plupart des boutiques n'ont pas encore de logo
   * (`logo_url` vide) alors que le compte vendeur a bien une photo. On prend
   * donc le logo, sinon la photo du compte — sinon les initiales. C'est ce qui
   * faisait « le client ne voit pas la photo du vendeur ».
   */
  const sellerUserId = asNullableString(sellerRes.data?.user_id);
  const sellerAccount = sellerUserId
    ? await supabase
        .from("profiles")
        .select("avatar_url, phone")
        .eq("id", sellerUserId)
        .maybeSingle()
    : { data: null };

  const buyerAvatarUrl = asNullableString(buyerRes.data?.avatar_url);
  const sellerAvatarUrl =
    asNullableString(sellerRes.data?.logo_url) ??
    asNullableString((sellerAccount.data as { avatar_url?: string | null } | null)?.avatar_url);
  const counterpartAvatarUrl = side === "buyer" ? sellerAvatarUrl : buyerAvatarUrl;

  /**
   * APPEL DIRECT — téléphone de l'interlocuteur et pays de la boutique (ISO-2).
   *
   * Côté acheteur : le numéro du compte vendeur (la boutique n'a pas de colonne
   * téléphone dédiée). Côté vendeur : le numéro du client de CE fil, qu'il peut
   * légitimement joindre. Le pays sert à composer l'indicatif international.
   */
  const counterpartPhone =
    side === "buyer"
      ? asNullableString((sellerAccount.data as { phone?: string | null } | null)?.phone)
      : conversation.delivery_contact?null:asNullableString(buyerRes.data?.phone);
  const counterpartCountry = asNullableString(sellerRes.data?.country);

  /**
   * DERNIÈRE LECTURE DE L'INTERLOCUTEUR : c'est elle qui décide des accusés de
   * réception (une coche = envoyé, deux coches = lu), comme dans une messagerie.
   */
  const counterpartLastReadAt =
    side === "buyer"
      ? asNullableString(conversation.seller_last_read_at)
      : asNullableString(conversation.buyer_last_read_at);

  return {
    ...(summary ?? {
      id: conversationId,
      buyerId: asString(conversation.buyer_id),
      sellerId: asString(conversation.seller_id),
      side,
      counterpartName: "—",
      productId: asNullableString(conversation.product_id),
      productName: null,
      productImageUrl: null,
      orderId: asNullableString(conversation.order_id),
      channel: asString(conversation.channel, "internal") as ConversationSummary["channel"],
      status: asString(conversation.status, "open") as ConversationSummary["status"],
      lastMessageAt: asIso(conversation.last_message_at),
      lastMessage: null,
      unreadCount: 0,
      createdAt: asIso(conversation.created_at),
    }),
    side,
    buyerName: asNullableString(buyerRes.data?.full_name) ?? (conversation.delivery_contact?"Livreur":asNullableString(buyerRes.data?.email)),
    sellerName: asNullableString(sellerRes.data?.shop_name),
    sellerUserId: asNullableString(sellerRes.data?.user_id),
    buyerAvatarUrl,
    sellerAvatarUrl,
    counterpartUserId: side === "buyer" ? sellerUserId : asNullableString(conversation.buyer_id),
    counterpartAvatarUrl,
    counterpartLastReadAt,
    counterpartPhone,
    counterpartCountry,
  };
}

/* ───────────────────────────── Messages ───────────────────────────── */

export interface ListMessagesOptions {
  /** Ne renvoyer que les messages POSTÉRIEURS à cet horodatage ISO (polling). */
  after?: string | null;
  /** Ne renvoyer que les messages ANTÉRIEURS (chargement vers le haut, P4). */
  before?: string | null;
  limit?: number;
  /** Fenêtre initiale, en JOURS (défaut 1 = dernières 24 h, bornée à 30). */
  days?: number;
}

export interface MessagesPage {
  messages: ChatMessage[];
  /** Existe-t-il des messages PLUS ANCIENS que ce qui est renvoyé ? */
  hasOlder: boolean;
  /** Horodatage à utiliser comme curseur `before` pour le chargement suivant. */
  oldestAt: string | null;
  /** Fenêtre effectivement appliquée (jours). */
  windowDays: number;
}

/**
 * Filtre PostgREST « strictement plus ancien que ce message ».
 * Le départage sur `id` évite de sauter un message à la même milliseconde.
 */
function olderThanFilter(at: string, id: string | null): string {
  return id
    ? `created_at.lt.${at},and(created_at.eq.${at},id.lt.${id})`
    : `created_at.lt.${at}`;
}

/**
 * Existe-t-il un message plus ancien que `at` ?
 *
 * Pourquoi une requête dédiée : avec une fenêtre de 24 h, « la page est pleine »
 * ne signifie plus « il existe de l'historique » — et une fenêtre VIDE peut
 * cacher des mois d'archives. Sans cette vérification, une conversation calme
 * depuis deux jours n'avait plus aucun accès à son historique.
 *
 * Jamais bloquant : une erreur renvoie `false` (on n'affiche pas un bouton qui
 * ne mènerait nulle part).
 */
async function hasMessagesOlderThan(
  supabase: ServiceClient,
  conversationId: string,
  at: string,
  id: string | null,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("messages")
    .select("id")
    .eq("conversation_id", conversationId)
    .or(olderThanFilter(at, id))
    .limit(1);

  if (error) return false;
  return (data ?? []).length > 0;
}


export async function listMessagesPage(
  supabase: ServiceClient,
  conversationId: string,
  userId: string,
  options: ListMessagesOptions = {},
): Promise<MessagesPage> {
  await loadConversationAccess(supabase, conversationId, userId);

  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const windowDays = clampWindowDays(options.days);
  const parsedAfter = options.after ? new Date(options.after) : null;
  const afterIso =
    parsedAfter && !Number.isNaN(parsedAfter.getTime()) ? parsedAfter.toISOString() : null;

  /*
   * CURSEUR « plus anciens » : le client renvoie `created_at|id` (forme opaque
   * produite par `encodeMessageCursor`). L'ancien code faisait `new Date(curseur)`
   * — impossible à analyser → la borne était ignorée et le serveur renvoyait la
   * DERNIÈRE page : « Messages plus anciens » semblait ne rien faire.
   * On accepte aussi une date ISO nue (compatibilité).
   */
  const parsedCursor = parseCursor(options.before ?? null);
  const beforeIso = parsedCursor
    ? parsedCursor.at
    : (() => {
        const legacy = options.before ? new Date(options.before) : null;
        return legacy && !Number.isNaN(legacy.getTime()) ? legacy.toISOString() : null;
      })();

  /*
   * Chargement vers le haut : les messages PRÉCÉDANT le curseur, du plus récent
   * au plus ancien, puis remis dans l'ordre de lecture. Aucune borne de jour :
   * un fil calme renvoyait sinon une page vide (bouton « sans effet »).
   */
  if (beforeIso) {
    // Départage stable sur `created_at|id` : deux messages à la même milliseconde
    // ne peuvent être ni sautés ni renvoyés deux fois.
    const filter = olderThanFilter(beforeIso, parsedCursor ? parsedCursor.id : null);
    const descending = { ascending: false as const };

    /*
     * PAS DE BORNE « UN JOUR À LA FOIS » : l'ancien code bornait la lecture au
     * jour précédent, si bien qu'un fil calme renvoyait une page VIDE et
     * « Messages plus anciens » semblait ne rien faire (il fallait appuyer
     * plusieurs fois pour traverser les jours sans message). On demande
     * maintenant les `limit` messages précédant le curseur, quelle que soit la
     * date : un geste = des messages affichés, dès qu'il existe un historique.
     */
    const { data, error } = await supabase
      .from("messages")
      .select("*")
      .eq("conversation_id", conversationId)
      .or(filter)
      .order("created_at", descending)
      .order("id", descending)
      .limit(limit);

    if (error) throw new HttpError(500, `Messages illisibles : ${error.message}`);

    const messages = ((data ?? []) as DbRow[]).reverse().map(mapMessageRow);

    if (messages.length === 0) {
      return { messages, hasOlder: false, oldestAt: null, windowDays };
    }

    const oldest = messages[0];
    const oldestAt = String(oldest.createdAt);
    const hasOlder = await hasMessagesOlderThan(
      supabase,
      conversationId,
      oldestAt,
      String(oldest.id),
    );
    return { messages, hasOlder, oldestAt, windowDays };
  }

  // Rafraîchissement incrémental : uniquement ce qui est plus récent, dans
  // l'ordre de lecture. Aucun historique n'est concerné ici.
  if (afterIso) {
    const { data, error } = await supabase
      .from("messages")
      .select("*")
      .eq("conversation_id", conversationId)
      .gt("created_at", afterIso)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(limit);

    if (error) throw new HttpError(500, `Messages illisibles : ${error.message}`);
    return {
      messages: ((data ?? []) as DbRow[]).map(mapMessageRow),
      hasOlder: false,
      oldestAt: null,
      windowDays,
    };
  }

  /*
   * Ouverture du fil : FENÊTRE GLISSANTE (24 h par défaut) et non « N derniers
   * messages ». Un fil ancien ne télécharge donc plus des semaines d'historique
   * au premier affichage : les jours précédents se demandent par `before`.
   */
  const windowStart = windowStartIso(windowDays);

  const { data, error } = await supabase
    .from("messages")
    .select("*")
    .eq("conversation_id", conversationId)
    .gte("created_at", windowStart)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit);

  if (error) throw new HttpError(500, `Messages illisibles : ${error.message}`);

  const messages = ((data ?? []) as DbRow[]).reverse().map(mapMessageRow);

  if (messages.length > 0) {
    const oldest = messages[0];
    const oldestAt = String(oldest.createdAt);
    const hasOlder = await hasMessagesOlderThan(
      supabase,
      conversationId,
      oldestAt,
      String(oldest.id),
    );
    return { messages, hasOlder, oldestAt, windowDays };
  }

  /*
   * Fenêtre VIDE (conversation calme depuis plus de 24 h) : on ne laisse pas la
   * personne devant un fil apparemment vide. On indique s'il existe de
   * l'historique et on donne la borne de la fenêtre comme curseur : le clic
   * suivant charge le jour précédent.
   */
  const hasOlder = await hasMessagesOlderThan(supabase, conversationId, windowStart, null);
  return { messages, hasOlder, oldestAt: hasOlder ? windowStart : null, windowDays };
}

/**
 * Compatibilité : les appelants qui n'exploitent que la liste (recherche,
 * exports, tests) continuent de recevoir un tableau.
 */
export async function listMessages(
  supabase: ServiceClient,
  conversationId: string,
  userId: string,
  options: ListMessagesOptions = {},
): Promise<ChatMessage[]> {
  const page = await listMessagesPage(supabase, conversationId, userId, options);
  return page.messages;
}


/* ───────────────────────── Envoi d'un message ───────────────────────── */

export interface SendMessageInput {
  type: ChatMessageType;
  body: string | null;
  metadata: ChatMessageMetadata;
  attachments: ChatAttachment[];
}

/**
 * Enregistre un message dans un fil dont l'appelant est participant.
 * Les pièces jointes sont revérifiées : bon dossier, fichier présent, type et
 * taille conformes à la politique du scope `chat_attachment`.
 */
export async function sendMessage(
  supabase: ServiceClient,
  conversationId: string,
  userId: string,
  input: SendMessageInput,
): Promise<ChatMessage> {
  const { conversation, side } = await loadConversationAccess(supabase, conversationId, userId);

  /*
   * RÉPONSE CITÉE : l'identifiant vient du client, il est donc revérifié ici.
   * Le message cité doit appartenir AU MÊME FIL et ne pas être supprimé ; sinon
   * la citation est retirée — le message part quand même.
   */
  const replyTo = input.metadata.replyTo ?? null;
  if (replyTo) {
    const { data: quoted } = await supabase
      .from("messages")
      .select("id, conversation_id, deleted_at")
      .eq("id", replyTo.id)
      .maybeSingle();

    const row = quoted as { conversation_id?: string; deleted_at?: string | null } | null;
    const valid = Boolean(row) && row?.conversation_id === conversationId && !row?.deleted_at;
    if (!valid) delete input.metadata.replyTo;
  }

  const attachments: ChatAttachment[] = [];

  for (const attachment of input.attachments.slice(0, MAX_ATTACHMENTS_PER_MESSAGE)) {
    // 1) Le fichier doit être dans le dossier de CE fil.
    if (
      !objectKeyBelongsTo(attachment.objectKey, {
        scope: STORAGE_SCOPES.CHAT_ATTACHMENT,
        resourceId: conversationId,
      })
    ) {
      throw new HttpError(403, "Cette pièce jointe n'appartient pas à cette conversation.");
    }

    // 2) Et il doit exister réellement, avec le bon type (relu dans le stockage).
    const stored = await verifyUploadedFile({
      bucket: STORAGE_BUCKETS.PRIVATE,
      objectKey: attachment.objectKey,
      expectedMimeType: attachment.mimeType,
    });

    attachments.push({
      objectKey: stored.objectKey,
      mimeType: stored.mimeType,
      /* Taille RÉELLE relue dans R2 (le téléphone peut ne pas savoir la donner). */
      sizeBytes: stored.sizeBytes,
      name: attachment.name ?? stored.originalName,
      width: attachment.width ?? null,
      height: attachment.height ?? null,
      durationSeconds: attachment.durationSeconds ?? null, waveform:attachment.waveform,
    });
  }

  /*
   * LIMITE DE POIDS PAR TYPE, appliquée sur la taille RÉELLE du fichier stocké :
   * images/PDF 8 Mo, vocal 10 Mo, vidéo 25 Mo. C'est ici que la protection est
   * réelle — l'annonce du téléphone n'est jamais crue.
   */
  for (const attachment of attachments) {
    const mime = attachment.mimeType;
    const maxBytes = mime.startsWith("audio/")
      ? CHAT_MEDIA_LIMITS.audioMaxBytes
      : mime.startsWith("video/")
        ? CHAT_MEDIA_LIMITS.videoMaxBytes
        : CHAT_MEDIA_LIMITS.imageMaxBytes;

    if (attachment.sizeBytes > maxBytes) {
      throw new HttpError(
        413,
        mime.startsWith("audio/")
          ? "Message vocal trop lourd (10 Mo maximum)."
          : mime.startsWith("video/")
            ? "Extrait vidéo trop lourd (25 Mo maximum)."
            : "Fichier trop lourd (8 Mo maximum).",
      );
    }
  }

  const metadata: ChatMessageMetadata = { ...input.metadata };
  if (attachments.length > 0) metadata.attachments = attachments;
  else delete metadata.attachments;

  const { data, error } = await supabase
    .from("messages")
    .insert({
      conversation_id: conversationId,
      sender_id: userId,
      // Le côté est DÉDUIT de la conversation : jamais du corps de la requête.
      sender_role: side,
      type: input.type,
      ...((input as {voiceNonce?:string}).voiceNonce?{voice_nonce:(input as {voiceNonce?:string}).voiceNonce}:{}),
      body: input.body,
      metadata,
    })
    .select("*")
    .maybeSingle();

  /*
   * CONTRAINTE DE TYPE : la table `messages` n'acceptait que texte/image/facture.
   * Un vocal ou une vidéo échouait ici avec un message technique incompréhensible
   * alors que le fichier était DÉJÀ dans R2. On explique l'action exacte.
   */
  if (error) {
    const nonce=(input as {voiceNonce?:string}).voiceNonce;
    if(error.code==="23505"&&nonce){const previous=await supabase.from("messages").select("*").eq("conversation_id",conversationId).eq("sender_id",userId).eq("voice_nonce",nonce).single();if(previous.data)return Object.assign(mapMessageRow(previous.data),{replayed:true})}
    if (error.message.includes("messages_type_check")) {
      throw new HttpError(
        503,
        "Les messages vocaux et vidéo ne sont pas encore activés : exécutez prisma/sql/103_chat_media_types.sql dans Supabase.",
      );
    }
    throw new HttpError(500, `Envoi du message impossible : ${error.message}`);
  }
  if (!data) throw new HttpError(500, "Le message n'a pas pu être enregistré.");

  const stored = data as DbRow;

  // Après l'enregistrement seulement : transmettre au canal externe s'il existe.
  // Ni l'une ni l'autre ne peut faire échouer l'envoi — le message est déjà dans
  // le fil.
  //
  // ⚠️ RÈGLE MÉTIER (corrigée) : un message de chat NE CRÉE PLUS de ligne dans
  // la cloche de notifications. Il est déjà visible dans la Messagerie, où il
  // porte son propre compteur de non-lus (calculé sur `messages`). Doubler la
  // cloche revenait à annoncer deux fois la même chose.
  // L'alerte téléphone (push) reste envoyée par `notifyChatMessage`.
  await dispatchToChannel(supabase, conversation, side, userId, stored);

  return mapMessageRow(stored);
}

/**
 * Prévient l'autre participant qu'un message est arrivé.
 *
 * ⚠️ DÉSACTIVÉ VOLONTAIREMENT (règle métier) : la cloche n'est plus écrite pour
 * un message de chat — il est déjà dans la Messagerie avec son propre compteur.
 * Seule l'alerte téléphone (push) subsiste, via `notifyChatMessage`.
 * Fonction conservée pour mémoire du comportement historique (non appelée).
 */
async function notifyCounterpart(
  supabase: ServiceClient,
  conversation: DbRow,
  side: "buyer" | "seller",
  message: DbRow,
): Promise<void> {
  const recipientId =
    side === "buyer"
      ? await loadSellerUserId(supabase, asString(conversation.seller_id))
      : asString(conversation.buyer_id);

  if (!recipientId || recipientId === asString(message.sender_id)) return;

  const lastReadAt = asNullableString(
    conversation[side === "buyer" ? "seller_last_read_at" : "buyer_last_read_at"],
  );
  if (isRecipientActive(lastReadAt)) return;

  const preview = buildMessagePreview({
    type: asString(message.type, "text") as ChatMessageType,
    body: asNullableString(message.body),
    metadata: asMetadata(message.metadata),
  });

  const senderName = await loadCounterpartLabel(supabase, conversation, side);

  /* Compte RÉEL : la cloche affichera exactement ce que l'écran Messages montre. */
  const unreadCount = await countUnreadForRecipient(
    supabase,
    asString(conversation.id),
    recipientId,
    lastReadAt,
  );

  await notifyChat(supabase, {
    userId: recipientId,
    audience: side === "buyer" ? "seller" : "buyer",
    type: "chat_message",
    title: `Nouveau message — ${senderName}`,
    body: preview.length > 0 ? preview : "Nouveau message",
    conversationId: asString(conversation.id),
    coalesce: true,
    unreadCount,
  });
}

/** Nom affiché de l'auteur d'un message (boutique côté vendeur, client sinon). */
async function loadCounterpartLabel(
  supabase: ServiceClient,
  conversation: DbRow,
  side: "buyer" | "seller",
): Promise<string> {
  if (side === "seller") {
    const { data } = await supabase
      .from("seller_profiles")
      .select("shop_name")
      .eq("id", asString(conversation.seller_id))
      .maybeSingle();
    return asString(data?.shop_name, "Votre boutique");
  }

  const { data } = await supabase
    .from("profiles")
    .select("full_name, email")
    .eq("id", asString(conversation.buyer_id))
    .maybeSingle();

  return asNullableString(data?.full_name) ?? (conversation.delivery_contact?"Livreur":asNullableString(data?.email)) ?? "Un client";
}

/**
 * Transmet le message au canal externe de la conversation (WhatsApp…).
 * Sans configuration serveur, rien ne part : le résultat est consigné dans les
 * métadonnées du message (`external`), pour ne jamais laisser croire à un envoi.
 */
async function dispatchToChannel(
  supabase: ServiceClient,
  conversation: DbRow,
  side: "buyer" | "seller",
  userId: string,
  message: DbRow,
): Promise<void> {
  const channel = asString(conversation.channel, "internal") as ChatChannelName;
  if (channel === "internal") return;

  const body = asNullableString(message.body);
  if (!body) return;

  const label = await loadCounterpartLabel(supabase, conversation, side);
  const result = await dispatchToExternalChannel({
    conversationId: asString(conversation.id),
    channel,
    externalThreadId: asNullableString(conversation.external_thread_id),
    authorLabel: label,
    body,
  });

  const metadata = asMetadata(message.metadata);
  const { error } = await supabase
    .from("messages")
    .update({
      metadata: {
        ...metadata,
        external: {
          channel,
          status: result.status,
          reason: result.reason,
          provider_reference: result.providerReference ?? null,
          at: new Date().toISOString(),
          by: userId,
        },
      },
    })
    .eq("id", asString(message.id));

  if (error) console.warn(`[chat] trace du canal externe non écrite : ${error.message}`);
}

/**
 * MODIFIE le texte d'un message dont l'appelant est l'AUTEUR.
 *
 * Le serveur est l'autorité : même si l'interface n'affichait pas l'option, la
 * règle `messageRights` est appliquée ici (`canEdit`). Un message supprimé ne
 * peut plus être modifié, et seule une réponse de type `text` est réécrite.
 */
export async function editMessage(
  supabase: ServiceClient,
  input: { conversationId: string; messageId: string; userId: string; body: string },
): Promise<ChatMessage> {
  const access = await loadConversationAccess(supabase, input.conversationId, input.userId);

  const { data, error } = await supabase
    .from("messages")
    .select("*")
    .eq("id", input.messageId)
    .eq("conversation_id", input.conversationId)
    .maybeSingle();

  if (error) throw new HttpError(500, `Message illisible : ${error.message}`);
  if (!data) throw new HttpError(404, "Ce message n'existe pas dans cette conversation.");

  const existing = mapMessageRow(data as DbRow);

  /*
   * « LU = FIGÉ ». Une fois que l'autre a lu le message, il ne se réécrit plus :
   * la conversation doit rester une preuve de ce qui a été dit.
   */
  const counterpartReadAt = asNullableString(
    access.conversation[readColumn(access.side === "buyer" ? "seller" : "buyer")],
  );
  const readByCounterpart =
    counterpartReadAt !== null &&
    new Date(counterpartReadAt).getTime() >= new Date(existing.createdAt).getTime();

  const rights = messageRights({
    senderId: existing.senderId,
    viewerId: input.userId,
    senderRole: existing.senderRole,
    deletedAt: existing.deletedAt,
    type: existing.type,
    readByCounterpart,
  });

  if (!rights.canEdit) {
    throw new HttpError(
      403,
      readByCounterpart
        ? "Ce message a déjà été lu par votre interlocuteur : il ne peut plus être modifié."
        : "Vous ne pouvez modifier que vos propres messages texte, avant lecture.",
    );
  }

  const body = input.body.trim();
  if (body.length === 0) throw new HttpError(400, "Le message ne peut pas être vide.");
  if (body.length > MAX_MESSAGE_LENGTH) {
    throw new HttpError(400, `Message trop long (${MAX_MESSAGE_LENGTH} caractères maximum).`);
  }

  const { data: updated, error: writeError } = await supabase
    .from("messages")
    .update({ body, edited_at: new Date().toISOString() })
    .eq("id", input.messageId)
    .eq("conversation_id", input.conversationId)
    .select("*")
    .maybeSingle();

  if (writeError) throw new HttpError(500, `Modification impossible : ${writeError.message}`);
  if (!updated) throw new HttpError(409, "Le message n'a pas pu être modifié.");

  return mapMessageRow(updated as DbRow);
}

/**
 * SUPPRIME (logiquement) un message dont l'appelant est l'AUTEUR.
 *
 * La ligne reste en base — un litige de commande doit pouvoir être instruit —
 * mais son contenu n'est plus servi : l'interface affiche « Message supprimé ».
 */
export async function deleteMessage(
  supabase: ServiceClient,
  input: { conversationId: string; messageId: string; userId: string },
): Promise<ChatMessage> {
  await loadConversationAccess(supabase, input.conversationId, input.userId);

  const { data, error } = await supabase
    .from("messages")
    .select("*")
    .eq("id", input.messageId)
    .eq("conversation_id", input.conversationId)
    .maybeSingle();

  if (error) throw new HttpError(500, `Message illisible : ${error.message}`);
  if (!data) throw new HttpError(404, "Ce message n'existe pas dans cette conversation.");

  const existing = mapMessageRow(data as DbRow);
  const rights = messageRights({
    senderId: existing.senderId,
    viewerId: input.userId,
    senderRole: existing.senderRole,
    deletedAt: existing.deletedAt,
    type: existing.type,
  });

  if (!rights.canDelete) {
    throw new HttpError(
      403,
      "Seul le vendeur peut supprimer ses propres messages. Un message client reste dans l'historique.",
    );
  }

  const { data: updated, error: writeError } = await supabase
    .from("messages")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", input.messageId)
    .eq("conversation_id", input.conversationId)
    .select("*")
    .maybeSingle();

  if (writeError) throw new HttpError(500, `Suppression impossible : ${writeError.message}`);
  if (!updated) throw new HttpError(409, "Le message n'a pas pu être supprimé.");

  return mapMessageRow(updated as DbRow);
}

/** Marque le fil comme lu pour l'appelant. */
export async function markConversationRead(
  supabase: ServiceClient,
  conversationId: string,
  userId: string,
): Promise<{ readAt: string }> {
  const { side } = await loadConversationAccess(supabase, conversationId, userId);
  const readAt = new Date().toISOString();

  const { error } = await supabase
    .from("conversations")
    .update({ [readColumn(side)]: readAt })
    .eq("id", conversationId);

  if (error) throw new HttpError(500, `Mise à jour de lecture impossible : ${error.message}`);

  /*
   * LA CLOCHE DOIT SUIVRE — bug vécu : « le compteur reste à 1 même après avoir
   * lu la conversation ». L'état de lecture du FIL était mis à jour, mais la
   * ligne de notification restait `read_at = null` pour toujours.
   */
  const { error: bellError } = await supabase
    .from("notifications")
    .update({ read_at: readAt })
    .eq("user_id", userId)
    .eq("channel", "in_app")
    .is("read_at", null)
    .contains("payload", { conversationId });

  if (bellError) {
    /* Jamais bloquant : le fil est lu, la cloche se corrigera au prochain envoi. */
    console.warn(`[chat] cloche non mise à jour pour ${conversationId} : ${bellError.message}`);
  }

  /*
   * Un digest de rafale n'a plus aucune raison d'être : le destinataire vient de
   * lire. Annulé AVEC MOTIF (jamais une disparition silencieuse), et aucune push
   * inutile ne sera envoyée.
   */
  await cancelDue(supabase, { userId, conversationId, reason: "already_read" });

  return { readAt };
}

/**
 * Archive (ou désarchive) un fil pour l'appelant.
 *
 * L'archivage est PRÉFÉRÉ à la suppression : les conversations de commande
 * restent consultables en cas de litige (P4). L'appartenance est revérifiée.
 */
export async function setConversationArchived(
  supabase: ServiceClient,
  conversationId: string,
  userId: string,
  archived: boolean,
): Promise<{ archived: boolean }> {
  await loadConversationAccess(supabase, conversationId, userId);

  const { error } = await supabase
    .from("conversations")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("id", conversationId);

  if (error) {
    throw new HttpError(
      500,
      `Archivage impossible (migration 100 requise) : ${error.message}`,
    );
  }
  return { archived };
}

/* ─────────────────────── Pièces jointes privées ─────────────────────── */

/**
 * URL signée de courte durée pour une image de conversation.
 *
 * Le dossier `chat/{conversationId}/` de la clé désigne le fil : l'appelant doit
 * y participer. Une clé hors de ce schéma est refusée (jamais de lecture d'un
 * fichier d'un autre dossier, même privé).
 */
export async function signChatAttachment(
  supabase: ServiceClient,
  objectKey: string,
  userId: string,
): Promise<{ url: string; expiresInSeconds: number }> {
  const match = /^chat\/([0-9a-fA-F-]{36})\//.exec(objectKey);
  if (!match) throw new HttpError(400, "Pièce jointe inconnue.");

  await loadConversationAccess(supabase, match[1], userId);

  const signed = await presignGet({
    bucket: STORAGE_BUCKETS.PRIVATE,
    objectKey,
    ttlSeconds: 300,
  });

  return signed;
}
/* ────────── Fil unique : carte produit et historique de la relation ────────── */

export interface ProductCardInput {
  conversationId: string;
  buyerId: string;
  productId: string;
  productVariantId?: string | null;
  selectedImage?: string | null;
}

/** Première image réelle d'un produit (`image_url`, sinon `images[]`). */
function firstImageOf(row: DbRow): string | null {
  const single = asNullableString(row.image_url);
  if (single) return single;
  const list = Array.isArray(row.images) ? (row.images as unknown[]) : [];
  const found = list.find(
    (entry): entry is string => typeof entry === "string" && entry.trim().length > 0,
  );
  return found ? found.trim() : null;
}

/**
 * Poste une CARTE PRODUIT dans le fil quand l'acheteur aborde un produit.
 *
 * IDEMPOTENT : si la dernière carte du fil concerne déjà ce produit (même
 * variante, même image), rien n'est ajouté. Recontacter le vendeur sur le même
 * produit ne crée donc ni doublon de carte ni second chat.
 */
export async function postProductCard(
  supabase: ServiceClient,
  input: ProductCardInput,
): Promise<boolean> {
  const { data: lastCard } = await supabase
    .from("messages")
    .select("product_id, product_variant_id, selected_image")
    .eq("conversation_id", input.conversationId)
    .not("product_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: product } = await supabase
    .from("products")
    .select("*")
    .eq("id", input.productId)
    .maybeSingle();
  if (!product) return false;
  const row = product as DbRow;

  let variantLabel: string | null = null;
  let variantPrice: number | null = null;
  let variantImage: string | null = null;
  let variantId: string | null = null;
  if (input.productVariantId) {
    const { data: variant } = await supabase
      .from("product_variants")
      .select("*")
      .eq("id", input.productVariantId)
      .eq("product_id", input.productId)
      .maybeSingle();
    if (variant) {
      const raw = variant as DbRow;
      variantId = asNullableString(raw.id);
      variantImage = asNullableString(raw.image_url);
      const candidate = Number(raw.price);
      if (raw.price != null && Number.isFinite(candidate) && candidate >= 0) variantPrice = candidate;
      variantLabel = asNullableString(raw.label) ?? asNullableString(raw.name);
    }
  }

  const name = asString(row.name, "Produit");
  const gallery = new Set<unknown>([row.image_url, ...(Array.isArray(row.images) ? row.images : []), variantImage]);
  if (input.selectedImage && !gallery.has(input.selectedImage)) {
    const media = await listProductMedia(supabase, input.productId).catch(() => []);
    for (const item of media) {
      if (item.mediaType === "image") gallery.add(item.publicUrl);
    }
  }
  const image = input.selectedImage && gallery.has(input.selectedImage)
    ? input.selectedImage
    : variantImage ?? firstImageOf(row);
  const card = lastCard as DbRow | null;
  if (card && asString(card.product_id) === input.productId &&
    asNullableString(card.product_variant_id) === variantId &&
    asNullableString(card.selected_image) === image) return false;

  const { error } = await supabase.from("messages").insert({
    conversation_id: input.conversationId,
    sender_id: input.buyerId,
    sender_role: "buyer",
    type: "text",
    body: `À propos de ce produit : ${name}`,
    product_id: input.productId,
    product_variant_id: variantId,
    selected_image: image,
    metadata: {
      productCard: {
        productId: input.productId,
        name,
        price: variantPrice ?? (Number(row.price) || 0),
        currency: asString(row.currency, "XOF"),
        image,
        variantLabel,
      },
    },
  });

  return !error;
}

export interface PairHistoryItem {
  orderId: string;
  status: string;
  createdAt: string;
  productName: string;
  quantity: number;
  variantLabel: string | null;
  imageUrl: string | null;
  totalPrice: number;
  currency: string;
}

export interface PairHistory {
  orders: number;
  totalSpent: number;
  currency: string;
  lastOrderAt: string | null;
  items: PairHistoryItem[];
}

/** Commandes annulées / remboursées : hors « montant total dépensé ». */
const CANCELLED_ORDER_STATUSES = ["cancelled", "refunded"];

/**
 * HISTORIQUE DE LA RELATION (acheteur ↔ vendeur), calculé À LA DEMANDE depuis
 * la table des commandes : source unique, aucun compteur stocké qui pourrait
 * diverger. Les commandes annulées/remboursées ne comptent pas dans le montant.
 */
export async function loadPairHistory(
  supabase: ServiceClient,
  buyerId: string,
  sellerId: string,
): Promise<PairHistory> {
  const empty: PairHistory = {
    orders: 0,
    totalSpent: 0,
    currency: "XOF",
    lastOrderAt: null,
    items: [],
  };
  if (!buyerId || !sellerId) return empty;

  const { data: orders } = await supabase
    .from("orders")
    .select("id, status, created_at, currency")
    .eq("user_id", buyerId)
    .order("created_at", { ascending: false })
    .limit(100);

  const rows = (orders ?? []) as DbRow[];
  if (rows.length === 0) return empty;

  const byId = new Map<string, { status: string; createdAt: string; currency: string }>();
  for (const row of rows) {
    byId.set(asString(row.id), {
      status: asString(row.status, "pending"),
      createdAt: asIso(row.created_at),
      currency: asString(row.currency, "XOF"),
    });
  }

  const { data: items, error } = await supabase
    .from("order_items")
    .select("*")
    .eq("seller_id", sellerId)
    .in("order_id", [...byId.keys()]);
  if (error) return empty;

  const lines = (items ?? []) as DbRow[];
  const kept = lines.filter((line) => {
    const order = byId.get(asString(line.order_id));
    return order ? !CANCELLED_ORDER_STATUSES.includes(order.status) : false;
  });

  let totalSpent = 0;
  let currency = "XOF";
  let lastOrderAt: string | null = null;
  const orderIds = new Set<string>();

  const result: PairHistoryItem[] = kept.map((line) => {
    const order = byId.get(asString(line.order_id));
    const total = Number(line.total_price) || 0;
    totalSpent += total;
    currency = asString(line.currency, order?.currency ?? "XOF");
    const createdAt = order?.createdAt ?? "";
    if (createdAt > (lastOrderAt ?? "")) lastOrderAt = createdAt;
    orderIds.add(asString(line.order_id));
    return {
      orderId: asString(line.order_id),
      status: order?.status ?? "pending",
      createdAt,
      productName: asString(line.product_name, "Produit"),
      quantity: Number(line.quantity) || 0,
      variantLabel: asNullableString(line.variant_label),
      imageUrl: asNullableString(line.selected_image),
      totalPrice: total,
      currency: asString(line.currency, order?.currency ?? "XOF"),
    };
  });

  return {
    orders: orderIds.size,
    totalSpent,
    currency,
    lastOrderAt,
    items: result.slice(0, 40),
  };
}

export interface OrderCardInput {
  buyerId: string;
  sellerId: string;
  orderId: string;
  totalAmount: number;
  currency: string;
}

/**
 * CARTE DE COMMANDE dans le fil : à la création de chaque commande, un message
 * `order_reference` rejoint la conversation UNIQUE du couple (acheteur, vendeur).
 *
 * Le contenu vient de `order_items` (source de vérité) : image choisie,
 * variante, quantité, montant. Le vendeur voit donc, au même endroit que la
 * discussion, exactement ce qu'il doit préparer.
 *
 * Best-effort : un échec ne bloque jamais la commande (elle est déjà créée).
 */
export async function postOrderCard(
  supabase: ServiceClient,
  input: OrderCardInput,
): Promise<boolean> {
  if (!input.buyerId || !input.sellerId || !input.orderId) return false;

  const { data: lines } = await supabase
    .from("order_items")
    .select("*")
    .eq("order_id", input.orderId);

  const items = ((lines ?? []) as DbRow[]).map((line) => ({
    productId: asString(line.product_id, ""),
    name: asString(line.product_name, "Produit"),
    quantity: Number(line.quantity) || 0,
    totalPrice: Number(line.total_price) || 0,
    variantLabel: asNullableString(line.variant_label),
    image: asNullableString(line.selected_image),
  }));

  /* Fil du couple : on réutilise celui qui existe, sinon on en ouvre un. */
  let conversationId: string | null = null;
  const { data: existing } = await supabase
    .from("conversations")
    .select("id")
    .eq("buyer_id", input.buyerId)
    .eq("seller_id", input.sellerId)
    .order("last_message_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing) conversationId = asString((existing as DbRow).id, "") || null;

  if (!conversationId) {
    const { data: created } = await supabase
      .from("conversations")
      .insert({ buyer_id: input.buyerId, seller_id: input.sellerId, channel: "internal", status: "open" })
      .select("id")
      .maybeSingle();
    conversationId = created ? asString((created as DbRow).id, "") || null : null;
  }
  if (!conversationId) return false;

  const reference = input.orderId.slice(0, 8).toUpperCase();
  const { error } = await supabase.from("messages").insert({
    conversation_id: conversationId,
    sender_id: input.buyerId,
    sender_role: "buyer",
    type: "order_reference",
    body: `Commande passée : ${reference}`,
    metadata: {
      order: {
        order_id: input.orderId,
        reference,
        total_amount: input.totalAmount,
        currency: input.currency,
        items,
      },
    },
  });

  return !error;
}


