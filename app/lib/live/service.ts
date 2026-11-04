/**
 * IBXpress – Live shopping : service metier (cote SERVEUR uniquement).
 *
 * SOURCE DE VERITE : `public.live_sessions`, `public.live_messages`,
 * `public.live_bans`, `public.live_reports` (migration 89).
 *
 * REGLES APPLIQUEES ICI (jamais dans le navigateur) :
 *   - seul un vendeur `is_verified = true` et non banni ouvre un live ;
 *   - une action sur un live verifie que l'appelant est le PROPRIETAIRE ;
 *   - le produit en vedette doit appartenir a la boutique du live ;
 *   - le prix et le stock sont RELUS dans `products` a chaque reponse ;
 *   - le nom de l'auteur d'un message vient de `profiles`, jamais du client.
 */

import { randomUUID } from "node:crypto";

import { HttpError } from "../http";
import type { ServiceClient } from "../delivery/missionService";
import { LIVE_NOT_CONFIGURED_MESSAGE, assertLiveEnabled } from "./config";
import {
  CHAT_GUEST_MAX_LENGTH,
  CHAT_GUEST_MIN_INTERVAL_MS,
  REPORT_REASONS,
  buildProductMedia,
  guestAuthorName,
  isValidGuestId,
  normalizeLiveTitle,
  roomNameForLive,
  sanitizeAuthorName,
  sanitizeAvatarUrl,
  sanitizeLiveLabels,
  sanitizeLiveOverlay,
  sanitizeSizeGuideText,
  validateChatBody,
  type LiveChatMessage,
  type LiveOverlay,
  type LiveStatus,
} from "./policy";
import {
  appendChatMessage,
  getPinnedChatMessage,
  listChatMessages,
  pinChatMessage,
  removeChatMessage,
} from "./chatStore";
import { addLike } from "./likes";
import {
  broadcastLiveEvent,
  closeLiveRoom,
  countLiveViewers,
  removeLiveParticipant,
} from "./livekit";
import {
  getInfrastructureForLiveCached,
  selectInfrastructureForNewLive,
} from "./infrastructure";
import type { LiveKitConfig } from "./config";

/* ───────────────────────────── Types exposes ────────────────────────────── */

export interface LiveSellerSummary {
  id: string;
  shopName: string;
  logoUrl: string | null;
  /**
   * Vendeur VÉRIFIÉ (`seller_profiles.is_verified`) : affiché comme gage de
   * confiance dans l'en-tête du live. Jamais déduit côté client.
   */
  verified: boolean;
}

/** Instantane du produit : prix et stock lus EN BASE, jamais recus du client. */
export interface LiveProductSnapshot {
  id: string;
  name: string;
  price: number;
  stock: number;
  imageUrl: string | null;
  isActive: boolean;
}

export interface LiveSessionView {
  id: string;
  title: string;
  status: LiveStatus;
  roomName: string;
  productId: string | null;
  featured: LiveProductSnapshot | null;
  startedAt: string;
  endedAt: string | null;
  endedReason: string | null;
  viewerPeak: number;
  reportedCount: number;
  seller: LiveSellerSummary;
  /** Annonce mobile (texte déplaçable) publiée par le vendeur. */
  overlay: LiveOverlay | null;
  /** Tableau de tailles du live (texte, 1 ligne par taille). */
  sizeGuide: string;
  /** Étiquettes fixes affichées sur la carte produit. */
  labels: string[];
  /** Photo choisie pour le direct (doit appartenir au produit présenté). */
  productImageUrl: string | null;
  /** Clip court (vidéo du produit présenté), arrêtable par le vendeur. */
  clipUrl: string | null;
  /**
   * INFRASTRUCTURE (migration 98) : cluster média attribué au live. `null` =
   * configuration d'environnement (comportement historique).
   */
  clusterId: string | null;
  /** Stratégie de diffusion du live (REALTIME_WEBRTC aujourd'hui). */
  broadcastMode: "REALTIME_WEBRTC" | "BROADCAST_HLS" | "BROADCAST_LL_HLS";
}

export interface LiveSellerContext {
  sellerId: string;
  shopName: string;
  logoUrl: string | null;
  isVerified: boolean;
  isBanned: boolean;
}

type Row = Record<string, unknown>;

/**
 * Configuration LiveKit du CLUSTER attribué à un live (migration 98).
 *
 * - `undefined` renvoyé = on laisse les fonctions LiveKit utiliser la
 *   configuration d'environnement (comportement historique) ;
 * - le résultat est mémoïsé 60 s par cluster : diffuser un message de chat ne
 *   provoque donc PAS une lecture de base supplémentaire.
 */
async function liveKitConfigForRow(
  supabase: ServiceClient,
  row: Row,
): Promise<LiveKitConfig | undefined> {
  const clusterId = row.assigned_cluster_id ? asString(row.assigned_cluster_id) : null;
  const infra = await getInfrastructureForLiveCached(supabase, clusterId);
  return infra.config ?? undefined;
}


/* ───────────────────────────── Utilitaires ──────────────────────────────── */

function fail(error: { message?: string } | null | undefined, context: string): never {
  const message = error?.message ?? "";
  console.error(`[live] erreur Supabase (${context}):`, message || error);

  // Migration non appliquee : on le dit clairement, sinon l'administrateur
  // cherche pendant des heures une panne de code qui n'existe pas.
  if (/does not exist|Could not find the table|schema cache/i.test(message)) {
    throw new HttpError(
      503,
      "Le module live n'est pas encore installé en base : exécutez prisma/sql/89_live_shopping.sql dans Supabase.",
    );
  }
  throw new HttpError(500, `Erreur base de données (${context}).`);
}

function asString(value: unknown): string {
  return typeof value === "string"
    ? value
    : value === null || value === undefined
      ? ""
      : String(value);
}

function mapProduct(row: Row | null | undefined): LiveProductSnapshot | null {
  if (!row?.id) return null;
  return {
    id: asString(row.id),
    name: asString(row.name) || "Produit",
    price: Number(row.price ?? 0),
    stock: Number(row.stock ?? 0),
    imageUrl: typeof row.image_url === "string" ? row.image_url : null,
    isActive: row.is_active !== false,
  };
}

/* ─────────────────────────── Contexte vendeur ───────────────────────────── */

/** Profil vendeur de l'utilisateur connecte (ou `null` s'il n'en a pas). */
export async function loadLiveSeller(
  supabase: ServiceClient,
  userId: string,
): Promise<LiveSellerContext | null> {
  const { data, error } = await supabase
    .from("seller_profiles")
    .select("id, shop_name, logo_url, is_verified, is_banned")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) fail(error, "seller_profiles");
  if (!data?.id) return null;

  return {
    sellerId: asString(data.id),
    shopName: asString(data.shop_name) || "Boutique",
    logoUrl: typeof data.logo_url === "string" ? data.logo_url : null,
    isVerified: data.is_verified === true,
    isBanned: data.is_banned === true,
  };
}

/** Refuse tout ce qui n'est pas un vendeur verifie et actif. */
export function assertCanBroadcast(seller: LiveSellerContext | null): LiveSellerContext {
  if (!seller) {
    throw new HttpError(
      403,
      "Un compte vendeur est requis pour diffuser. Créez votre boutique depuis « Devenir vendeur ».",
    );
  }
  if (seller.isBanned) {
    throw new HttpError(403, "Ce compte vendeur est suspendu : le live est indisponible.");
  }
  if (!seller.isVerified) {
    throw new HttpError(
      403,
      "Seuls les vendeurs vérifiés peuvent diffuser. Votre candidature doit d'abord être approuvée par IBXpress.",
    );
  }
  return seller;
}

/* ───────────────────────── Chargement d'un live ─────────────────────────── */

async function loadSellers(
  supabase: ServiceClient,
  sellerIds: string[],
): Promise<Map<string, LiveSellerSummary>> {
  const map = new Map<string, LiveSellerSummary>();
  if (sellerIds.length === 0) return map;

  const { data, error } = await supabase
    .from("seller_profiles")
    .select("id, shop_name, logo_url, is_verified")
    .in("id", sellerIds);

  if (error) fail(error, "seller_profiles");
  for (const row of (data ?? []) as Row[]) {
    map.set(asString(row.id), {
      id: asString(row.id),
      shopName: asString(row.shop_name) || "Boutique",
      logoUrl: typeof row.logo_url === "string" ? row.logo_url : null,
      verified: row.is_verified === true,
    });
  }
  return map;
}

async function loadProducts(
  supabase: ServiceClient,
  productIds: string[],
): Promise<Map<string, LiveProductSnapshot>> {
  const map = new Map<string, LiveProductSnapshot>();
  if (productIds.length === 0) return map;

  const { data, error } = await supabase
    .from("products")
    .select("id, name, price, stock, image_url, is_active")
    .in("id", productIds);

  if (error) fail(error, "products");
  for (const row of (data ?? []) as Row[]) {
    const product = mapProduct(row);
    if (product) map.set(product.id, product);
  }
  return map;
}

/** Médias du produit présenté : galerie d'images + vidéo courte éventuelle. */
export interface LiveProductMedia {
  images: string[];
  videoUrl: string | null;
}

async function loadProductMedia(
  supabase: ServiceClient,
  productId: string,
): Promise<LiveProductMedia> {
  const { data: product } = await supabase
    .from("products")
    .select("image_url, images, video_url")
    .eq("id", productId)
    .maybeSingle();

  const { data: media } = await supabase
    .from("product_media")
    .select("public_url, media_type, position")
    .eq("product_id", productId)
    .order("position", { ascending: true });

  /*
   * GALERIE COMPLÈTE : la combinaison des trois sources (image principale,
   * tableau historique `images`, puis `product_media`) est faite par une
   * fonction PURE et testée (`buildProductMedia`), partagée avec les tests.
   */
  return buildProductMedia({
    mainImage: product?.image_url,
    legacyImages: product?.images,
    videoUrl: product?.video_url,
    mediaRows: (media ?? []) as Array<{ public_url?: unknown; media_type?: unknown }>,
  });
}

async function loadLiveRow(supabase: ServiceClient, liveId: string): Promise<Row> {
  const { data, error } = await supabase
    .from("live_sessions")
    .select("*")
    .eq("id", liveId)
    .maybeSingle();

  if (error) fail(error, "live_sessions");
  if (!data) throw new HttpError(404, "Ce live n'existe pas ou a été supprimé.");
  return data as Row;
}

function mapLiveRow(
  row: Row,
  seller: LiveSellerSummary,
  product: LiveProductSnapshot | null,
): LiveSessionView {
  const status = asString(row.status);
  return {
    id: asString(row.id),
    title: asString(row.title),
    status: (["live", "ended", "blocked"].includes(status) ? status : "ended") as LiveStatus,
    roomName: asString(row.room_name),
    productId: row.product_id ? asString(row.product_id) : null,
    featured: product,
    startedAt: asString(row.started_at),
    endedAt: row.ended_at ? asString(row.ended_at) : null,
    endedReason: row.ended_reason ? asString(row.ended_reason) : null,
    viewerPeak: Number(row.viewer_peak ?? 0),
    reportedCount: Number(row.reported_count ?? 0),
    seller,
    overlay: sanitizeLiveOverlay(row.overlay),
    sizeGuide: sanitizeSizeGuideText(row.size_guide),
    labels: sanitizeLiveLabels(row.labels),
    productImageUrl: sanitizeAvatarUrl(row.product_image_url),
    clipUrl: sanitizeAvatarUrl(row.clip_url),
    clusterId: row.assigned_cluster_id ? asString(row.assigned_cluster_id) : null,
    broadcastMode: asBroadcastMode(row.broadcast_mode),
  };
}

/**
 * Stratégie de diffusion : toute valeur inconnue retombe sur le WebRTC, qui est
 * le seul mode réellement opérationnel aujourd'hui.
 */
function asBroadcastMode(value: unknown): LiveSessionView["broadcastMode"] {
  const raw = asString(value).toUpperCase();
  if (raw === "BROADCAST_HLS") return "BROADCAST_HLS";
  if (raw === "BROADCAST_LL_HLS") return "BROADCAST_LL_HLS";
  return "REALTIME_WEBRTC";
}

/** Detail public d'un live : produit revalide et relu en base. */
export async function getLiveDetail(
  supabase: ServiceClient,
  liveId: string,
): Promise<{ live: LiveSessionView; product: LiveProductSnapshot | null; media: LiveProductMedia }> {
  assertLiveEnabled();
  const row = await loadLiveRow(supabase, liveId);
  const sellerId = asString(row.seller_id);

  const sellers = await loadSellers(supabase, [sellerId]);
  const products = row.product_id
    ? await loadProducts(supabase, [asString(row.product_id)])
    : new Map<string, LiveProductSnapshot>();

  const seller =
    sellers.get(sellerId) ??
    ({ id: sellerId, shopName: "Boutique", logoUrl: null, verified: false } as LiveSellerSummary);
  const product = row.product_id ? products.get(asString(row.product_id)) ?? null : null;
  const media = row.product_id
    ? await loadProductMedia(supabase, asString(row.product_id))
    : { images: [] as string[], videoUrl: null };

  return { live: mapLiveRow(row, seller, product), product, media };
}

export interface ListLivesOptions {
  status?: LiveStatus | "all";
  limit?: number;
}

/** Lives visibles sur la marketplace (par defaut : ceux en cours). */
export async function listLiveSessions(
  supabase: ServiceClient,
  options: ListLivesOptions = {},
): Promise<LiveSessionView[]> {
  assertLiveEnabled();
  const status = options.status ?? "live";
  const limit = Math.min(Math.max(1, options.limit ?? 30), 100);

  let query = supabase.from("live_sessions").select("*");
  if (status !== "all") query = query.eq("status", status);

  const { data, error } = await query.order("started_at", { ascending: false }).limit(limit);
  if (error) fail(error, "live_sessions");

  const rows = (data ?? []) as Row[];
  if (rows.length === 0) return [];

  const sellerIds = [...new Set(rows.map((row) => asString(row.seller_id)).filter(Boolean))];
  const productIds = [
    ...new Set(rows.map((row) => (row.product_id ? asString(row.product_id) : "")).filter(Boolean)),
  ];

  const [sellers, products] = await Promise.all([
    loadSellers(supabase, sellerIds),
    loadProducts(supabase, productIds),
  ]);

  return rows.map((row) => {
    const sellerId = asString(row.seller_id);
    const product = row.product_id ? products.get(asString(row.product_id)) ?? null : null;
    const seller =
      sellers.get(sellerId) ??
      ({ id: sellerId, shopName: "Boutique", logoUrl: null, verified: false } as LiveSellerSummary);
    return mapLiveRow(row, seller, product);
  });
}

/* ───────────────────────── Demarrer / terminer ──────────────────────────── */

/**
 * Synchronise les drapeaux historiques (`seller_profiles.is_live`) utilises par
 * la banniere « vendeurs en direct » du tableau de bord. Un echec ici ne doit
 * JAMAIS empecher le live : ces colonnes sont un affichage, pas une autorisation.
 */
async function syncSellerLiveFlags(
  supabase: ServiceClient,
  sellerId: string,
  isLive: boolean,
  liveId?: string,
): Promise<void> {
  try {
    await supabase
      .from("seller_profiles")
      .update({ is_live: isLive, live_url: isLive && liveId ? `/live/${liveId}` : null })
      .eq("id", sellerId);
  } catch {
    /* colonne absente sur une base plus ancienne : sans consequence */
  }

  try {
    await supabase
      .from("seller_shop_settings")
      .update({ is_live: isLive })
      .eq("seller_id", sellerId);
  } catch {
    /* table absente (migration 28 non appliquee) : sans consequence */
  }
}

export interface StartLiveResult {
  live: LiveSessionView;
  /** true = un live etait deja en cours (deux onglets, retour apres coupure). */
  resumed: boolean;
}

/** Ouvre un live. Seul un vendeur VERIFIE peut appeler cette fonction. */
export async function startLive(
  supabase: ServiceClient,
  params: { userId: string; title: unknown },
): Promise<StartLiveResult> {
  assertLiveEnabled();
  const seller = assertCanBroadcast(await loadLiveSeller(supabase, params.userId));

  const validation = normalizeLiveTitle(params.title);
  if (!validation.ok || !validation.value) {
    throw new HttpError(400, validation.errors[0] ?? "Titre invalide.", validation.errors);
  }

  // Un seul live a la fois : on REPREND celui qui est deja ouvert au lieu de
  // creer un doublon (l'utilisateur a peut-etre simplement rafraichi la page).
  const { data: existing, error: existingError } = await supabase
    .from("live_sessions")
    .select("id")
    .eq("seller_id", seller.sellerId)
    .eq("status", "live")
    .maybeSingle();
  if (existingError) fail(existingError, "live_sessions");

  if (existing?.id) {
    const detail = await getLiveDetail(supabase, asString(existing.id));
    return { live: detail.live, resumed: true };
  }

  const liveId = randomUUID();

  /*
   * INFRASTRUCTURE (migration 98) : le cluster est choisi AVANT l'écriture de la
   * ligne, puis enregistré dans la MÊME insertion. Il n'existe donc jamais de
   * live « sans infrastructure », et deux onglets simultanés ne peuvent pas
   * attribuer le même live à deux clusters.
   */
  const infrastructure = await selectInfrastructureForNewLive(supabase);
  if (!infrastructure) {
    throw new HttpError(
      503,
      "Aucune infrastructure live n'est disponible pour le moment. Réessayez dans un instant.",
      { code: "no_live_infrastructure" },
    );
  }
  if (!infrastructure.config) throw new HttpError(503, LIVE_NOT_CONFIGURED_MESSAGE);

  const baseRow = {
    id: liveId,
    seller_id: seller.sellerId,
    room_name: roomNameForLive(liveId),
    title: validation.value,
    status: "live",
  };

  const insertRow = infrastructure.cluster
    ? { ...baseRow, assigned_cluster_id: infrastructure.cluster.id }
    : baseRow;

  let { error } = await supabase.from("live_sessions").insert(insertRow);

  /* Migration 98 non jouée : on réessaie SANS la colonne (comportement historique). */
  if (error && /assigned_cluster_id|column|schema cache/i.test(error.message ?? "")) {
    ({ error } = await supabase.from("live_sessions").insert(baseRow));
  }

  if (error) {
    // Deux onglets ont clique en meme temps : l'index unique partiel a tranche.
    if (/duplicate key|unique/i.test(error.message ?? "")) {
      const { data: current } = await supabase
        .from("live_sessions")
        .select("id")
        .eq("seller_id", seller.sellerId)
        .eq("status", "live")
        .maybeSingle();
      if (current?.id) {
        const detail = await getLiveDetail(supabase, asString(current.id));
        return { live: detail.live, resumed: true };
      }
    }
    fail(error, "live_sessions");
  }

  await syncSellerLiveFlags(supabase, seller.sellerId, true, liveId);
  const detail = await getLiveDetail(supabase, liveId);
  return { live: detail.live, resumed: false };
}

/**
 * Termine un live. Le vendeur ne peut terminer QUE le sien ; l'administration
 * peut couper n'importe lequel (`isAdmin`), quel que soit le proprietaire.
 */
export async function endLive(
  supabase: ServiceClient,
  params: { liveId: string; userId: string; isAdmin?: boolean; reason?: string },
): Promise<LiveSessionView> {
  assertLiveEnabled();
  const row = await loadLiveRow(supabase, params.liveId);
  const sellerId = asString(row.seller_id);

  if (params.isAdmin !== true) {
    const seller = await loadLiveSeller(supabase, params.userId);
    if (!seller || seller.sellerId !== sellerId) {
      throw new HttpError(403, "Vous ne pouvez pas terminer le live d'un autre vendeur.");
    }
  }

  const roomName = asString(row.room_name);
  const wasLive = asString(row.status) === "live";
  /* Configuration du CLUSTER attribué (migration 98), mémoïsée 60 s. */
  const liveConfig = await liveKitConfigForRow(supabase, row);

  if (wasLive) {
    // Pic de spectateurs : mesure AVANT la fermeture de la salle.
    const viewers = await countLiveViewers(roomName, liveConfig);
    const peak = Math.max(Number(row.viewer_peak ?? 0), viewers ?? 0);

    const { error } = await supabase
      .from("live_sessions")
      .update({
        status: params.isAdmin === true ? "blocked" : "ended",
        ended_at: new Date().toISOString(),
        ended_reason:
          params.reason ??
          (params.isAdmin === true
            ? "Live interrompu par l'administration IBXpress."
            : "Live terminé par le vendeur."),
        viewer_peak: peak,
      })
      .eq("id", params.liveId);
    if (error) fail(error, "live_sessions");

    // Les navigateurs affichent « Le vendeur a terminé le live » avant d'etre
    // deconnectes par la fermeture de la salle.
    await broadcastLiveEvent(roomName, { type: "ended", reason: params.reason }, liveConfig);
  }

  await syncSellerLiveFlags(supabase, sellerId, false);
  await closeLiveRoom(roomName, liveConfig);

  const detail = await getLiveDetail(supabase, params.liveId);
  return detail.live;
}

/* ────────────────────────── Produit en vedette ──────────────────────────── */

/**
 * Met un produit en avant (ou retire la mise en avant avec `null`).
 * Le produit est LU EN BASE, filtre par `seller_id` : un vendeur ne peut donc
 * jamais afficher le produit d'un autre, meme en forgeant l'identifiant.
 */
/**
 * Change le produit présenté en effaçant l'image/clip choisis pour l'ancien.
 * Si la migration 95 n'est pas jouée, on réessaie sans ces colonnes.
 */
async function updateFeaturedProduct(
  supabase: ServiceClient,
  liveId: string,
  productId: string | null,
): Promise<void> {
  const { error } = await supabase
    .from("live_sessions")
    .update({ product_id: productId, product_image_url: null, clip_url: null })
    .eq("id", liveId);

  if (!error) return;

  if (/product_image_url|clip_url|column|schema cache/i.test(error.message)) {
    const retry = await supabase
      .from("live_sessions")
      .update({ product_id: productId })
      .eq("id", liveId);
    if (retry.error) fail(retry.error, "live_sessions");
    return;
  }

  fail(error, "live_sessions");
}

export async function setFeaturedProduct(
  supabase: ServiceClient,
  params: { liveId: string; userId: string; productId: unknown },
): Promise<LiveProductSnapshot | null> {
  assertLiveEnabled();
  const row = await loadLiveRow(supabase, params.liveId);
  const seller = await loadLiveSeller(supabase, params.userId);

  if (!seller || seller.sellerId !== asString(row.seller_id)) {
    throw new HttpError(403, "Seul le vendeur de ce live peut changer le produit présenté.");
  }
  if (asString(row.status) !== "live") {
    throw new HttpError(409, "Ce live est terminé : le produit ne peut plus être changé.");
  }

  const rawId = params.productId;
  const productId =
    typeof rawId === "string" && rawId.trim().length > 0 ? rawId.trim() : null;

  if (productId === null) {
    await updateFeaturedProduct(supabase, params.liveId, null);
    await broadcastLiveEvent(asString(row.room_name), { type: "featured", productId: null }, await liveKitConfigForRow(supabase, row));
    return null;
  }

  if (!/^[0-9a-fA-F-]{36}$/.test(productId)) {
    throw new HttpError(400, "Identifiant de produit invalide.");
  }

  const { data: product, error: productError } = await supabase
    .from("products")
    .select("id, name, price, stock, image_url, is_active")
    .eq("id", productId)
    .eq("seller_id", seller.sellerId)
    .maybeSingle();

  if (productError) fail(productError, "products");
  if (!product) {
    throw new HttpError(404, "Ce produit n'existe pas ou n'appartient pas à votre boutique.");
  }

  await updateFeaturedProduct(supabase, params.liveId, productId);

  await broadcastLiveEvent(asString(row.room_name), { type: "featured", productId }, await liveKitConfigForRow(supabase, row));

  return mapProduct(product as Row);
}

/**
 * ANNONCE MOBILE DU VENDEUR.
 *
 * Le texte et sa position (coordonnées RELATIVES 0..1) sont enregistrés dans
 * `live_sessions.overlay`, puis diffusés à la salle : un spectateur qui arrive
 * après coup reçoit la même annonce au même endroit. `null` la retire.
 *
 * Si la colonne n'existe pas encore (migration `93_live_overlay.sql` non jouée),
 * l'annonce est quand même DIFFUSÉE en direct : le vendeur n'est pas bloqué, et
 * l'erreur est signalée dans les journaux du serveur.
 */
export async function setLiveOverlay(
  supabase: ServiceClient,
  params: { liveId: string; userId: string; overlay: unknown },
): Promise<LiveOverlay | null> {
  const row = await loadLiveRow(supabase, params.liveId);
  const seller = await loadLiveSeller(supabase, params.userId);

  if (!seller || asString(row.seller_id) !== seller.sellerId) {
    throw new HttpError(403, "Seul le vendeur de ce live peut publier une annonce.");
  }
  if (asString(row.status) !== "live") {
    throw new HttpError(409, "Ce live est terminé : l'annonce ne peut plus être publiée.");
  }

  const overlay = sanitizeLiveOverlay(params.overlay);

  const { error } = await supabase
    .from("live_sessions")
    .update({ overlay })
    .eq("id", params.liveId);

  if (error) {
    if (/overlay|column|schema cache/i.test(error.message)) {
      console.warn(
        "[live] colonne `overlay` absente : exécutez prisma/sql/93_live_overlay.sql. " +
          "L'annonce est diffusée mais ne sera pas conservée pour les nouveaux arrivants.",
      );
    } else {
      fail(error, "live_sessions");
    }
  }

  await broadcastLiveEvent(asString(row.room_name), { type: "overlay", overlay }, await liveKitConfigForRow(supabase, row));
  return overlay;
}

/**
 * FICHE PRODUIT DU LIVE (tailles + étiquettes).
 *
 * Réservé au vendeur propriétaire, live en cours. Le texte est nettoyé et borné,
 * les étiquettes sont limitées à la liste fermée. Le tout est diffusé à la salle
 * et relu en base à chaque affichage.
 */
export async function setLivePresentation(
  supabase: ServiceClient,
  params: {
    liveId: string;
    userId: string;
    sizeGuide: unknown;
    labels: unknown;
    productImageUrl?: unknown;
    clipUrl?: unknown;
  },
): Promise<{
  sizeGuide: string;
  labels: string[];
  productImageUrl: string | null;
  clipUrl: string | null;
}> {
  const row = await loadLiveRow(supabase, params.liveId);
  const seller = await loadLiveSeller(supabase, params.userId);

  if (!seller || asString(row.seller_id) !== seller.sellerId) {
    throw new HttpError(403, "Seul le vendeur de ce live peut modifier la fiche produit.");
  }
  if (asString(row.status) !== "live") {
    throw new HttpError(409, "Ce live est terminé : la fiche produit ne peut plus être modifiée.");
  }

  const sizeGuide = sanitizeSizeGuideText(params.sizeGuide);
  const labels = sanitizeLiveLabels(params.labels);

  /*
   * IMAGE ET CLIP : jamais une URL arbitraire. On relit les médias du produit
   * PRÉSENTÉ et on n'accepte que ceux qui lui appartiennent réellement.
   */
  const productId = row.product_id ? asString(row.product_id) : null;
  const media = productId ? await loadProductMedia(supabase, productId) : { images: [], videoUrl: null };

  const requestedImage = sanitizeAvatarUrl(params.productImageUrl);
  const productImageUrl = requestedImage && media.images.includes(requestedImage) ? requestedImage : null;

  const requestedClip = sanitizeAvatarUrl(params.clipUrl);
  const clipUrl = requestedClip && media.videoUrl === requestedClip ? requestedClip : null;

  const { error } = await supabase
    .from("live_sessions")
    .update({
      size_guide: sizeGuide.length > 0 ? sizeGuide : null,
      labels,
      product_image_url: productImageUrl,
      clip_url: clipUrl,
    })
    .eq("id", params.liveId);

  if (error) {
    if (/size_guide|labels|product_image_url|clip_url|column|schema cache/i.test(error.message)) {
      throw new HttpError(
        503,
        "La fiche produit du live nécessite la migration 95 (size_guide, labels, image, clip).",
      );
    }
    fail(error, "live_sessions");
  }

  await broadcastLiveEvent(
    asString(row.room_name),
    {
      type: "presentation",
      sizeGuide,
      labels,
      productImageUrl,
      clipUrl,
    },
    await liveKitConfigForRow(supabase, row),
  );

  return { sizeGuide, labels, productImageUrl, clipUrl };
}

/* ───────────────────────────────── Chat ─────────────────────────────────── */

/**
 * Messages récents du chat ÉPHÉMÈRE + message épinglé.
 * Aucune lecture en base : le chat ne survit pas au live (voir `chatStore`).
 */
export function listLiveMessages(params: {
  liveId: string;
  after?: string | null;
  limit?: number;
}): { messages: LiveChatMessage[]; pinned: LiveChatMessage | null } {
  assertLiveEnabled();

  return {
    messages: listChatMessages(params.liveId, { after: params.after, limit: params.limit }),
    pinned: getPinnedChatMessage(params.liveId),
  };
}

/** Charge le live + verifie que la personne peut y ecrire. */
async function requireChatAccess(
  supabase: ServiceClient,
  liveId: string,
  userId: string | null,
): Promise<{ row: Row; seller: LiveSellerContext | null; isSeller: boolean }> {
  const row = await loadLiveRow(supabase, liveId);

  if (asString(row.status) !== "live") {
    throw new HttpError(409, "Ce live est terminé : le chat est fermé.");
  }

  /*
   * INVITÉ (sans compte) : il peut lire et écrire. Il n'a ni profil ni ligne
   * `live_bans` (colonne UUID), donc aucun nom à relire et aucun blocage
   * nominatif — le vendeur peut toujours supprimer son message.
   */
  if (!userId) {
    return { row, seller: null, isSeller: false };
  }

  const seller = await loadLiveSeller(supabase, userId);

  const { data: ban, error: banError } = await supabase
    .from("live_bans")
    .select("user_id")
    .eq("live_id", liveId)
    .eq("user_id", userId)
    .maybeSingle();
  if (banError) fail(banError, "live_bans");
  if (ban?.user_id) {
    throw new HttpError(403, "Vous ne pouvez plus participer à ce live.");
  }

  return { row, seller, isSeller: Boolean(seller) && seller?.sellerId === asString(row.seller_id) };
}

/** Ecrit un message : limite 1/seconde, filtre de mots, auteur verifie en base. */
export async function postLiveMessage(
  supabase: ServiceClient,
  params: { liveId: string; userId: string | null; guestId?: string | null; body: unknown },
): Promise<LiveChatMessage> {
  assertLiveEnabled();

  const isGuest = !params.userId;
  if (isGuest && !isValidGuestId(params.guestId)) {
    throw new HttpError(401, "Rechargez la page pour commenter en tant qu'invité.");
  }

  const { row, seller, isSeller } = await requireChatAccess(
    supabase,
    params.liveId,
    params.userId,
  );

  const validation = validateChatBody(params.body);
  if (!validation.ok || !validation.value) {
    throw new HttpError(400, validation.errors[0] ?? "Message invalide.", validation.errors);
  }

  let authorName: string;

  if (isGuest) {
    // Aucune lecture de profil : le nom d'invité est derivé de son identifiant.
    authorName = guestAuthorName(String(params.guestId));
  } else {
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", params.userId)
      .maybeSingle();
    if (profileError) fail(profileError, "profiles");

    /*
     * CONFIDENTIALITE : le nom public vient de `full_name` ou de la boutique.
     * L'e-mail n'est JAMAIS utilise comme nom affiche (meme partiellement).
     */
    authorName = sanitizeAuthorName(
      isSeller ? seller?.shopName : profile?.full_name,
      isSeller ? "Vendeur IBXpress" : "Spectateur",
    );
  }

  const authorId = params.userId ?? `guest:${params.guestId}`;

  /*
   * CHAT ÉPHÉMÈRE : aucune écriture en base. Le message vit en mémoire pour la
   * durée du live, avec la cadence (1 s ; 5 s pour un invité) et le plafond de
   * conservation ; il part aussitôt par le canal de données LiveKit.
   */
  const stored = appendChatMessage({
    liveId: params.liveId,
    authorId,
    authorName,
    isSeller,
    body: validation.value,
    minIntervalMs: isGuest ? CHAT_GUEST_MIN_INTERVAL_MS : undefined,
    maxLength: isGuest ? CHAT_GUEST_MAX_LENGTH : undefined,
  });
  if (!stored.ok) throw new HttpError(429, stored.reason);

  await broadcastLiveEvent(asString(row.room_name), { type: "chat", message: stored.message }, await liveKitConfigForRow(supabase, row));
  return stored.message;
}

/* ──────────────────────────── J'aime (coeur) ─────────────────────────────── */

/**
 * « J'aime » : compteur en MÉMOIRE, diffusé à toute la salle. Aucune écriture en
 * base (même décision que le chat) ; cadence anti-spam par clé (compte/invité/IP).
 */
export async function likeLive(
  supabase: ServiceClient,
  params: { liveId: string; key: string },
): Promise<{ total: number }> {
  assertLiveEnabled();

  const row = await loadLiveRow(supabase, params.liveId);
  if (asString(row.status) !== "live") {
    throw new HttpError(409, "Ce live est terminé : les « j'aime » sont fermés.");
  }

  const result = addLike(params.liveId, params.key);
  if (!result.ok) {
    throw new HttpError(429, "Doucement : un « j'aime » à la fois.");
  }

  await broadcastLiveEvent(asString(row.room_name), { type: "like", total: result.total }, await liveKitConfigForRow(supabase, row));
  return { total: result.total };
}

/* ──────────────────────────── Moderation ────────────────────────────────── */

/** Verifie que l'appelant est bien le vendeur proprietaire du live. */
async function requireLiveOwner(
  supabase: ServiceClient,
  liveId: string,
  userId: string,
): Promise<Row> {
  const row = await loadLiveRow(supabase, liveId);
  const seller = await loadLiveSeller(supabase, userId);
  if (!seller || seller.sellerId !== asString(row.seller_id)) {
    throw new HttpError(403, "Seul le vendeur de ce live peut effectuer cette action.");
  }
  return row;
}

/** Retrait d'un message par le vendeur (chat éphémère : rien en base). */
export async function deleteLiveMessage(
  supabase: ServiceClient,
  params: { liveId: string; messageId: string; userId: string },
): Promise<{ messageId: string; authorId: string }> {
  assertLiveEnabled();
  const row = await requireLiveOwner(supabase, params.liveId, params.userId);

  const result = removeChatMessage(params.liveId, params.messageId);
  if (!result.found) throw new HttpError(404, "Message introuvable.");

  await broadcastLiveEvent(asString(row.room_name), {
    type: "chat-deleted",
    messageId: params.messageId,
  });

  return { messageId: params.messageId, authorId: result.authorId };
}

/**
 * Épingle un message (ou retire l'épinglage avec `messageId: null`).
 * Un seul message épinglé par live : il s'affiche au-dessus du chat pour tous
 * les spectateurs, comme l'annonce d'un vendeur.
 */
export async function pinLiveMessage(
  supabase: ServiceClient,
  params: { liveId: string; messageId: string | null; userId: string },
): Promise<{ pinned: LiveChatMessage | null }> {
  assertLiveEnabled();
  const row = await requireLiveOwner(supabase, params.liveId, params.userId);

  const result = pinChatMessage(params.liveId, params.messageId);
  if (!result.found) throw new HttpError(404, "Message introuvable.");

  await broadcastLiveEvent(asString(row.room_name), { type: "pinned", message: result.pinned }, await liveKitConfigForRow(supabase, row));
  return { pinned: result.pinned };
}

/**
 * Bloque un spectateur : plus de chat, et retrait de la salle LiveKit.
 * Le blocage est propre a CE live (pas un bannissement de la marketplace).
 */
export async function banLiveViewer(
  supabase: ServiceClient,
  params: { liveId: string; targetUserId: string; userId: string; reason?: string },
): Promise<{ banned: boolean }> {
  assertLiveEnabled();
  const row = await requireLiveOwner(supabase, params.liveId, params.userId);

  if (!params.targetUserId || params.targetUserId === params.userId) {
    throw new HttpError(400, "Identifiant de spectateur invalide.");
  }

  const { error } = await supabase.from("live_bans").upsert(
    {
      live_id: params.liveId,
      user_id: params.targetUserId,
      banned_by: params.userId,
      reason: params.reason ? String(params.reason).slice(0, 200) : null,
    },
    { onConflict: "live_id,user_id" },
  );
  if (error) fail(error, "live_bans");

  const roomName = asString(row.room_name);
  const kickedConfig = await liveKitConfigForRow(supabase, row);
  await broadcastLiveEvent(roomName, { type: "kicked", userId: params.targetUserId }, kickedConfig);
  await removeLiveParticipant(roomName, `user:${params.targetUserId}`, kickedConfig);

  return { banned: true };
}

/* ─────────────────────────── Signalements ───────────────────────────────── */

export async function reportLive(
  supabase: ServiceClient,
  params: { liveId: string; reporterId: string | null; reason: unknown; details?: unknown },
): Promise<{ reported: true }> {
  assertLiveEnabled();
  const row = await loadLiveRow(supabase, params.liveId);

  const reason = typeof params.reason === "string" ? params.reason : "";
  if (!(REPORT_REASONS as readonly string[]).includes(reason)) {
    throw new HttpError(400, "Motif de signalement invalide.");
  }

  const details =
    typeof params.details === "string" && params.details.trim().length > 0
      ? params.details.trim().slice(0, 500)
      : null;

  const { error } = await supabase.from("live_reports").insert({
    live_id: params.liveId,
    reporter_id: params.reporterId,
    reason,
    details,
  });
  if (error) fail(error, "live_reports");

  // Compteur d'alerte (l'administration decide de couper ; rien n'est automatique).
  const { error: counterError } = await supabase
    .from("live_sessions")
    .update({ reported_count: Number(row.reported_count ?? 0) + 1 })
    .eq("id", params.liveId);
  if (counterError) fail(counterError, "live_sessions");

  return { reported: true };
}

/* ─────────────────────── Vue d'ensemble administration ──────────────────── */

export interface AdminLiveView extends LiveSessionView {
  /** Spectateurs reellement connectes (`null` si LiveKit est injoignable). */
  viewerCount: number | null;
}

export async function listLivesForAdmin(supabase: ServiceClient): Promise<{
  live: AdminLiveView[];
  recent: AdminLiveView[];
}> {
  assertLiveEnabled();
  const [live, recent] = await Promise.all([
    listLiveSessions(supabase, { status: "live", limit: 100 }),
    listLiveSessions(supabase, { status: "all", limit: 30 }),
  ]);

  const liveWithCounts = await Promise.all(
    live.map(async (item) => ({
      ...item,
      viewerCount: await countLiveViewers(
        item.roomName,
        (await getInfrastructureForLiveCached(supabase, item.clusterId)).config ?? undefined,
      ),
    })),
  );

  return {
    live: liveWithCounts,
    recent: recent
      .filter((item) => item.status !== "live")
      .map((item) => ({ ...item, viewerCount: null })),
  };
}






