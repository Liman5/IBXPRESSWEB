/**
 * IBXpress – Régie publicitaire : service SERVEUR.
 *
 * Ce module ne parle qu'à la base via la clé de service. Il ne décide d'AUCUN
 * montant : le prix est calculé par `banner_price_for` (base) et le débit passe
 * par `wallet_charge_banner_campaign` (registre). Ici, on orchestre :
 *   réglages, emplacements, campagnes, paiement, file d'attente, statistiques.
 */

import { HttpError } from "../http";
import { bucketForScope, removeFile } from "../storage/service";
import { BANNER_CURRENCY, BANNER_DEFAULTS, BANNER_STATUS_LABELS } from "./constants";
import { roundMoney, selectPaymentWallet } from "./pricing";
import { productDiscountPercent, resolveCampaignBadge } from "./validation";

export interface ServiceClient {
  from: (table: string) => any;
  rpc: (fn: string, params?: Record<string, unknown>) => any;
}

type Row = Record<string, unknown>;

/* ─────────────────────────── Utilitaires de lecture ────────────────────────── */

const num = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const int = (value: unknown, fallback = 0): number => Math.trunc(num(value, fallback));

const optStr = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
};

const str = (value: unknown, fallback = ""): string => optStr(value) ?? fallback;

/** Identifiant UUID valide ? (une requête mal formée ne doit pas partir en base.) */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (value: unknown): boolean => typeof value === "string" && UUID_RE.test(value);

const bool = (value: unknown, fallback = false): boolean => {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === 1 || value === "1") return true;
  if (value === "false" || value === 0 || value === "0") return false;
  return fallback;
};

const optNum = (value: unknown): number | null =>
  value === null || value === undefined || value === "" ? null : num(value);

/* ─────────────────────────── 1. Réglages ──────────────────────────────────── */

export interface BannerSettings {
  studioTemplates?: unknown;
  currency: string;
  basePrice24h: number;
  price1d: number | null;
  price2d: number | null;
  price3d: number | null;
  price4d: number | null;
  price5d: number | null;
  price7d: number | null;
  discount7dPercent: number;
  autoApprove: boolean;
  capacityMode: string;
  allowFutureBooking: boolean;
  maxDays: number;
  sandboxEnabled: boolean;
  offeredDays: number[];
  updatedAt: string | null;
}

export function mapSettingsRow(row: Row | null): BannerSettings {
  if (!row) {
    return {
      currency: BANNER_CURRENCY,
      basePrice24h: BANNER_DEFAULTS.basePrice24h,
      price1d: null,
      price2d: null,
      price3d: null,
      price4d: null,
      price5d: null,
      price7d: null,
      discount7dPercent: BANNER_DEFAULTS.discount7dPercent,
      autoApprove: BANNER_DEFAULTS.autoApprove,
      capacityMode: BANNER_DEFAULTS.capacityMode,
      allowFutureBooking: BANNER_DEFAULTS.allowFutureBooking,
      maxDays: BANNER_DEFAULTS.maxDays,
      sandboxEnabled: BANNER_DEFAULTS.sandboxEnabled,
      offeredDays: BANNER_DEFAULTS.offeredDays,
      updatedAt: null,
    };
  }

  const offered = Array.isArray(row.offered_days)
    ? (row.offered_days as unknown[]).map((value) => int(value)).filter((value) => value >= 1)
    : BANNER_DEFAULTS.offeredDays;

  return {
    currency: str(row.currency, BANNER_CURRENCY),
    basePrice24h: num(row.base_price_24h, BANNER_DEFAULTS.basePrice24h),
    price1d: optNum(row.price_1d),
    price2d: optNum(row.price_2d),
    price3d: optNum(row.price_3d),
    price4d: optNum(row.price_4d),
    price5d: optNum(row.price_5d),
    price7d: optNum(row.price_7d),
    discount7dPercent: num(row.discount_7d_percent, BANNER_DEFAULTS.discount7dPercent),
    autoApprove: bool(row.auto_approve, BANNER_DEFAULTS.autoApprove),
    capacityMode: str(row.capacity_mode, BANNER_DEFAULTS.capacityMode),
    allowFutureBooking: bool(row.allow_future_booking, BANNER_DEFAULTS.allowFutureBooking),
    maxDays: int(row.max_days, BANNER_DEFAULTS.maxDays),
    sandboxEnabled: bool(row.sandbox_enabled, BANNER_DEFAULTS.sandboxEnabled),
    studioTemplates: row.studio_templates,
    offeredDays: offered.length > 0 ? offered : BANNER_DEFAULTS.offeredDays,
    updatedAt: str(row.updated_at) || null,
  };
}

/**
 * Lit les réglages. La migration 82 non exécutée n'est PAS une erreur : on répond
 * alors les valeurs de repli, et l'interface le dit clairement.
 */
export async function loadSettings(
  supabase: ServiceClient,
): Promise<{ settings: BannerSettings; available: boolean }> {
  const { data, error } = await supabase.from("banner_settings").select("*").eq("id", 1).maybeSingle();

  if (error) {
    console.warn("[banners] réglages indisponibles :", error.message);
    return { settings: mapSettingsRow(null), available: false };
  }

  return { settings: mapSettingsRow((data as Row) ?? null), available: true };
}

export async function saveSettings(
  supabase: ServiceClient,
  patch: Record<string, unknown>,
  adminId: string,
): Promise<BannerSettings> {
  const row: Row = { id: 1, updated_by: adminId };

  const assignNumber = (key: string, column: string, minimum = 0) => {
    const value = patch[key];
    if (value === null) { row[column] = null; return; }
    if (value === undefined || value === "") return;
    const parsed = num(value, NaN);
    if (!Number.isFinite(parsed) || parsed < minimum) {
      throw new HttpError(400, `Valeur invalide pour « ${column} ».`);
    }
    row[column] = parsed;
  };

  assignNumber("basePrice24h", "base_price_24h");
  assignNumber("price1d", "price_1d");
  assignNumber("price2d", "price_2d");
  assignNumber("price3d", "price_3d");
  assignNumber("price4d", "price_4d");
  assignNumber("price5d", "price_5d");
  assignNumber("price7d", "price_7d");
  assignNumber("discount7dPercent", "discount_7d_percent");
  assignNumber("maxDays", "max_days", 1);

  if (typeof patch.autoApprove === "boolean") row.auto_approve = patch.autoApprove;
  if (typeof patch.allowFutureBooking === "boolean") row.allow_future_booking = patch.allowFutureBooking;
  if (typeof patch.sandboxEnabled === "boolean") row.sandbox_enabled = patch.sandboxEnabled;
  if (patch.capacityMode === "queue" || patch.capacityMode === "refuse") row.capacity_mode = patch.capacityMode;

  if (Array.isArray(patch.offeredDays)) {
    const days = (patch.offeredDays as unknown[])
      .map((value) => int(value))
      .filter((value) => value >= 1 && value <= 90);
    if (days.length === 0) throw new HttpError(400, "Proposez au moins une durée.");
    row.offered_days = [...new Set(days)].sort((a, b) => a - b);
  }

  const { data, error } = await supabase
    .from("banner_settings")
    .upsert(row, { onConflict: "id" })
    .select("*")
    .maybeSingle();

  if (error) throw new HttpError(500, "Réglages non enregistrés. Réessayez dans un instant.");
  return mapSettingsRow((data as Row) ?? null);
}

/* ─────────────────────────── 2. Emplacements ──────────────────────────────── */

export interface PlacementView {
  code: string;
  label: string;
  description: string | null;
  page: string;
  width: number;
  height: number;
  price24h: number | null;
  capacity: number;
  rotationMode: string;
  priority: number;
  capacityMode: string | null;
  allowFutureBooking: boolean;
  autoApprove: boolean | null;
  isActive: boolean;
  sortOrder: number;
  /** Emplacement de PAGE où les campagnes achetées s'affichent (migration 87). */
  sectionPlacement: string | null;
  /** Hauteur d'affichage conseillée (px), utilisée par défaut par les pages. */
  displayHeight: number | null;
}

export function mapPlacementRow(row: Row): PlacementView {
  return {
    code: str(row.code),
    label: str(row.label, str(row.code)),
    description: optStr(row.description),
    page: str(row.page, "home"),
    width: int(row.width, 1200),
    height: int(row.height, 400),
    price24h: optNum(row.price_24h),
    capacity: int(row.capacity, 5),
    rotationMode: str(row.rotation_mode, "round_robin"),
    priority: int(row.priority, 1),
    capacityMode: optStr(row.capacity_mode),
    allowFutureBooking: bool(row.allow_future_booking, true),
    autoApprove: row.auto_approve === null || row.auto_approve === undefined ? null : bool(row.auto_approve),
    isActive: bool(row.is_active, true),
    sortOrder: int(row.sort_order, 0),
    /** Emplacement de PAGE où les campagnes achetées s'affichent (migration 87). */
    sectionPlacement: optStr(row.section_placement),
    /** Hauteur d'affichage conseillée (px), utilisée par défaut par les pages. */
    displayHeight: row.display_height === null || row.display_height === undefined
      ? null
      : int(row.display_height, 200),
  };
}

/**
 * Emplacements, avec — pour chacun — l'occupation RÉELLE de l'instant :
 * combien de campagnes diffusent, combien attendent, et combien de places
 * restent. Un vendeur voit ainsi immédiatement s'il peut réserver maintenant.
 */
export async function loadPlacements(
  supabase: ServiceClient,
  { onlyActive = true }: { onlyActive?: boolean } = {},
): Promise<PlacementView[]> {
  let query = supabase.from("banner_placements").select("*").order("sort_order", { ascending: true });
  if (onlyActive) query = query.eq("is_active", true);

  const { data, error } = await query;
  if (error) throw new HttpError(500, "Emplacements indisponibles. Réessayez dans un instant.");

  return ((data ?? []) as Row[]).map(mapPlacementRow);
}

/** Occupation d'un emplacement : actives, en file, places libres. */
export async function placementOccupancy(
  supabase: ServiceClient,
  placement: PlacementView,
): Promise<{ active: number; queued: number; free: number }> {
  const [activeRes, queuedRes] = await Promise.all([
    supabase
      .from("banner_campaigns")
      .select("id", { count: "exact", head: true })
      .eq("placement_code", placement.code)
      .in("status", ["active", "paused"]),
    supabase
      .from("banner_campaigns")
      .select("id", { count: "exact", head: true })
      .eq("placement_code", placement.code)
      .in("status", ["paid", "pending_review", "scheduled"]),
  ]);

  const active = Number(activeRes?.count ?? 0);
  const queued = Number(queuedRes?.count ?? 0);

  return { active, queued, free: Math.max(0, placement.capacity - active) };
}

/** Création / mise à jour d'un emplacement par l'administration. */
export async function savePlacement(
  supabase: ServiceClient,
  input: Record<string, unknown>,
): Promise<PlacementView> {
  const code = str(input.code).toUpperCase().replace(/[^A-Z0-9_]/g, "_");
  if (code.length < 3) throw new HttpError(400, "Un code d'emplacement est requis (3 caractères minimum).");

  const label = optStr(input.label);
  if (!label) throw new HttpError(400, "Un nom d'emplacement est requis.");

  const width = int(input.width);
  const height = int(input.height);
  if (width < 100 || width > 4000) throw new HttpError(400, "La largeur doit être comprise entre 100 et 4000 px.");
  if (height < 60 || height > 4000) throw new HttpError(400, "La hauteur doit être comprise entre 60 et 4000 px.");

  const row: Row = {
    code,
    label: label.slice(0, 120),
    description: optStr(input.description),
    // Le type de section accepte aussi la page « category » (migration 87).
    page: ["home", "category", "product", "shop", "global"].includes(str(input.page))
      ? str(input.page)
      : "home",
    width,
    height,
    price_24h: optNum(input.price24h),
    capacity: Math.min(50, Math.max(1, int(input.capacity, 5))),
    rotation_mode: ["round_robin", "weighted", "random"].includes(str(input.rotationMode))
      ? str(input.rotationMode)
      : "round_robin",
    priority: Math.min(10, Math.max(1, int(input.priority, 1))),
    capacity_mode: ["queue", "refuse"].includes(str(input.capacityMode)) ? str(input.capacityMode) : null,
    allow_future_booking: input.allowFutureBooking !== false,
    auto_approve: typeof input.autoApprove === "boolean" ? input.autoApprove : null,
    is_active: input.isActive !== false,
    sort_order: int(input.sortOrder, 0),
    /*
     * OÙ les campagnes achetées sur cet emplacement s'affichent (top, mid,
     * sponsored, bottom…). Sans cette colonne, le lien était figé dans le code
     * SQL : une bannière de catégorie ne pouvait pas être publiée ailleurs.
     */
    section_placement: ["top", "sponsored", "trending", "new_products", "top_categories", "mid", "random_category", "bottom"].includes(
      str(input.sectionPlacement),
    )
      ? str(input.sectionPlacement)
      : null,
    /** Hauteur d'affichage conseillée (px) : sert de valeur par défaut aux pages. */
    display_height:
      input.displayHeight === null || input.displayHeight === undefined || input.displayHeight === ""
        ? null
        : Math.min(520, Math.max(120, int(input.displayHeight, 200))),
  };

  const { data, error } = await supabase
    .from("banner_placements")
    .upsert(row, { onConflict: "code" })
    .select("*")
    .maybeSingle();

  if (error) throw new HttpError(500, "Emplacement non enregistré. Réessayez dans un instant.");
  return mapPlacementRow((data as Row) ?? row);
}

/* ─────────────────────────── 3. Campagnes ─────────────────────────────────── */

export interface CampaignView {
  refundable:boolean;refundTx:string|null;archived:boolean; revision:string|null;
  paymentRecorded: boolean;
  id: string;
  kind: string;
  sellerId: string | null;
  sellerName: string | null;
  payerId: string | null;
  placementCode: string;
  placementLabel: string | null;
  objective: string;
  productId: string | null;
  shopId: string | null;
  targetUrl: string | null;
  ctaType: string;
  title: string;
  subtitle: string | null;
  badge: string | null;
  imageUrl: string;
  isDynamic: boolean;
  studioReview?: Record<string, unknown> | null;
  days: number;
  startsAt: string | null;
  endsAt: string | null;
  price: number;
  currency: string;
  status: string;
  queuePosition: number | null;
  adminNote: string | null;
  isSandbox: boolean;
  impressions: number;
  clicks: number;
  productViews: number;
  ordersCount: number;
  createdAt: string | null;
}

export function mapCampaignRow(
  row: Row,
  sellerName: string | null = null,
  placementLabel: string | null = null,
): CampaignView {
  return {
    id: str(row.id),
    kind: str(row.kind, "seller"),
    sellerId: optStr(row.seller_id),
    sellerName,
    payerId: optStr(row.payer_id),
    placementCode: str(row.placement_code),
    placementLabel,
    objective: str(row.objective, "url"),
    productId: optStr(row.product_id),
    shopId: optStr(row.shop_id),
    targetUrl: optStr(row.target_url),
    ctaType: str(row.cta_type, "discover"),
    title: str(row.title),
    subtitle: optStr(row.subtitle),
    badge: optStr(row.badge),
    imageUrl: str(row.image_url),
    isDynamic: bool(row.is_dynamic),
    refundable:!!row.booked_at&&!row.first_served_at&&row.status==="scheduled"&&!!row.wallet_transaction_id&&!row.refund_tx,refundTx:optStr(row.refund_tx),archived:Boolean(row.archived_at),revision:optStr(row.updated_at),
    paymentRecorded: Boolean(row.wallet_transaction_id),
    studioReview: row.studio_review ? {...(row.studio_review as Record<string,unknown>),reason:undefined,fingerprint:undefined} : null,
    days: int(row.days, 1),
    startsAt: optStr(row.starts_at),
    endsAt: optStr(row.ends_at),
    price: num(row.price),
    currency: str(row.currency, BANNER_CURRENCY),
    status: str(row.status, "pending_payment"),
    queuePosition: optNum(row.queue_position),
    adminNote: optStr(row.admin_note),
    isSandbox: bool(row.is_sandbox),
    impressions: num(row.impressions),
    clicks: num(row.clicks),
    productViews: num(row.product_views),
    ordersCount: num(row.orders_count),
    createdAt: optStr(row.created_at),
  };
}

/** Ajoute le nom de la boutique et le libellé de l'emplacement (jamais inventés). */
async function enrichCampaigns(supabase: ServiceClient, rows: Row[]): Promise<CampaignView[]> {
  if (rows.length === 0) return [];

  const sellerIds = [...new Set(rows.map((row) => row.seller_id).filter(Boolean).map(String))];
  const names = new Map<string, string>();

  if (sellerIds.length > 0) {
    const { data } = await supabase.from("seller_profiles").select("id, shop_name").in("id", sellerIds);
    for (const seller of (data ?? []) as Row[]) {
      names.set(String(seller.id), str(seller.shop_name, "Boutique IBXpress"));
    }
  }

  const labels = new Map<string, string>();
  const { data: placements } = await supabase.from("banner_placements").select("code, label");
  for (const placement of (placements ?? []) as Row[]) {
    labels.set(str(placement.code), str(placement.label));
  }

  return rows.map((row) =>
    mapCampaignRow(
      row,
      row.seller_id ? names.get(String(row.seller_id)) ?? null : null,
      labels.get(str(row.placement_code)) ?? null,
    ),
  );
}

/** Campagnes visibles par une personne : les siennes (payeur ou boutique). */
export async function listCampaignsForUser(
  supabase: ServiceClient,
  userId: string,
  sellerId: string | null,
): Promise<CampaignView[]> {
  const filters = [`payer_id.eq.${userId}`];
  if (sellerId) filters.push(`seller_id.eq.${sellerId}`);

  const { data, error } = await supabase
    .from("banner_campaigns")
    .select("*")
    .or(filters.join(","))
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) throw new HttpError(500, "Campagnes indisponibles. Réessayez dans un instant.");
  return enrichCampaigns(supabase, (data ?? []) as Row[]);
}

/** Toutes les campagnes (administration), filtrables. */
export async function listAllCampaigns(
  supabase: ServiceClient,
  { status = null, placementCode = null, limit = 100 }: { status?: string | null; placementCode?: string | null; limit?: number } = {},
): Promise<CampaignView[]> {
  let query = supabase.from("banner_campaigns").select("*").order("created_at", { ascending: false });
  if (status) query = query.eq("status", status);
  if (placementCode) query = query.eq("placement_code", placementCode);
  query = query.limit(Math.min(Math.max(limit, 1), 300));

  const { data, error } = await query;
  if (error) throw new HttpError(500, "Campagnes indisponibles. Réessayez dans un instant.");
  return enrichCampaigns(supabase, (data ?? []) as Row[]);
}

/** Une campagne par son identifiant. */
export async function getCampaign(supabase: ServiceClient, campaignId: string): Promise<CampaignView | null> {
  const { data, error } = await supabase.from("banner_campaigns").select("*").eq("id", campaignId).maybeSingle();
  if (error) throw new HttpError(500, "Campagne illisible. Réessayez dans un instant.");
  if (!data) return null;

  const [enriched] = await enrichCampaigns(supabase, [data as Row]);
  return enriched ?? null;
}

/* ─────────────────────────── 4. Prix, création, paiement ─────────────────── */

export interface PayerWallets {
  customer: number;
  seller: number;
}

/**
 * Soldes des portefeuilles d'une personne (client et vendeur).
 *
 * On lit les portefeuilles EXISTANTS : aucun n'est ouvert au passage, et un
 * portefeuille absent vaut 0 (ce qui est exact). L'écran peut ainsi annoncer le
 * montant que la base va réellement débiter.
 */
export async function payerWalletBalances(
  supabase: ServiceClient,
  userId: string,
): Promise<PayerWallets> {
  const { data, error } = await supabase
    .from("wallets")
    .select("id, wallet_type")
    .eq("owner_id", userId);

  if (error) {
    console.warn("[banners] portefeuilles illisibles :", error.message);
    return { customer: 0, seller: 0 };
  }

  const rows = (data ?? []) as Row[];
  const walletId = (type: string) => {
    const row = rows.find((item) => str(item.wallet_type) === type);
    return row ? str(row.id) : null;
  };

  const readBalance = async (type: "customer" | "seller"): Promise<number> => {
    const id = walletId(type);
    if (!id) return 0;

    const { data: summary, error: summaryError } = await supabase.rpc("wallet_summary", {
      p_wallet_id: id,
    });
    if (summaryError) return 0;

    const row = (Array.isArray(summary) ? summary[0] : summary) as Row | null;
    return num(row?.available);
  };

  const [customer, seller] = await Promise.all([readBalance("customer"), readBalance("seller")]);
  return { customer, seller };
}

/** Le prix qui FAIT FOI : celui calculé par la base, jamais par l'interface. */
export async function priceForCampaign(
  supabase: ServiceClient,
  placementCode: string,
  days: number,
): Promise<number> {
  const { data, error } = await supabase.rpc("banner_price_for", {
    p_placement: placementCode,
    p_days: days,
  });

  if (error) throw new HttpError(500, "Prix indisponible. Réessayez dans un instant.");

  const value = Array.isArray(data) ? data[0] : data;
  return num(value);
}

export interface CreateCampaignParams {
  editId?:string;revision?:string;
  payerId: string;
  sellerId: string | null;
  kind: "seller" | "admin";
  /** Valeur déjà validée par `validateBannerCampaignInput`. */
  value: Record<string, any>;
  isSandbox: boolean;
  adminNote?: string | null;
  /** Une campagne créée par l'administration peut être offerte (prix forcé). */
  forcedPrice?: number | null;
  studioReview?: Record<string, unknown>;
}

/**
 * Remise réelle du produit visé par une campagne (0 si la campagne ne vise pas un
 * produit, ou si ce produit n'a pas de prix barré supérieur à son prix).
 */
async function productDiscountFor(
  supabase: ServiceClient,
  objective: unknown,
  productId: unknown,
): Promise<number> {
  if (String(objective ?? "") !== "product") return 0;
  const id = typeof productId === "string" ? productId : "";
  if (!id) return 0;

  const { data } = await supabase
    .from("products")
    .select("price, old_price")
    .eq("id", id)
    .maybeSingle();

  if (!data) return 0;
  const row = data as Row;
  return productDiscountPercent(row.price, row.old_price);
}

/** Crée la campagne en attente de paiement. Aucun argent ne bouge ici. */
export async function createCampaign(
  supabase: ServiceClient,
  params: CreateCampaignParams,
): Promise<CampaignView> {
  const value = params.value;
  const { settings } = await loadSettings(supabase);

  const price = params.forcedPrice !== undefined && params.forcedPrice !== null
    ? num(params.forcedPrice)
    : await priceForCampaign(supabase, String(value.placementCode), int(value.days, 1));

  const idempotencyKey = `BANNER-${crypto.randomUUID()}`;

  /*
   * PROMOTION DYNAMIQUE (autorité serveur) : quand la campagne vise un PRODUIT,
   * la pastille affichée est celle de la REMISE RÉELLE de ce produit, calculée
   * sur ses deux prix. Un vendeur ne peut donc pas annoncer « -30 % » sur un
   * article vendu plein tarif, et la bannière suit automatiquement le prix.
   */
  const badge = resolveCampaignBadge(
    value.badge,
    await productDiscountFor(supabase, value.objective, value.productId),
  );

  const fields = {
      kind: params.kind,
      seller_id: params.sellerId,
      payer_id: params.payerId,
      created_by: params.payerId,
      placement_code: value.placementCode,
      objective: value.objective,
      product_id: value.productId,
      shop_id: value.shopId,
      target_url: value.targetUrl,
      cta_type: value.ctaType,
      title: value.title,
      subtitle: value.subtitle,
      badge,
      image_url: value.imageUrl,
      image_original_url: value.imageOriginalUrl,
      image_key: value.imageKey,
      is_dynamic: Boolean(value.isDynamic),
      days: value.days,
      starts_at: value.startsAt,
      ends_at: value.endsAt,
      price,
      currency: settings.currency,
      status: params.studioReview && params.studioReview.decision !== "approved" ? "draft" : "pending_payment",
      ...(params.studioReview ? {studio_review: params.studioReview} : {}),
      idempotency_key: idempotencyKey,
      is_sandbox: params.isSandbox,
      admin_note: params.adminNote ?? null,
    };
  const table=supabase.from("banner_campaigns");
  const query=params.editId ? table.update({...fields,reviewed_at:null,reviewed_by:null})
    .eq("id",params.editId).eq("payer_id",params.payerId).eq("seller_id",params.sellerId)
    .eq("kind","seller").eq("updated_at",params.revision).is("wallet_transaction_id",null)
    .in("status",["draft","pending_payment","rejected"])
    :table.insert(fields);
  const { data,error }=await query
    .select("*")
    .maybeSingle();

  if(params.editId&&!data) throw new HttpError(409,"Ce brouillon a changé ou a déjà été réglé. Actualisez la liste.");
  if (error) throw new HttpError(500, "Campagne non créée. Réessayez dans un instant.");

  const campaign = await getCampaign(supabase, str((data as Row | null)?.id));
  if (!campaign) throw new HttpError(500, "La campagne n'a pas pu être relue.");
  return campaign;
}

export interface PayResult {
  campaign: CampaignView;
  paid: boolean;
  message: string;
  /** Portefeuille réellement débité (le client par défaut, ses gains sinon). */
  walletType: "customer" | "seller";
  /** Solde de ce portefeuille AVANT le paiement. */
  availableBefore: number;
  /** Ce qu'il restera après le paiement (0 si le solde était insuffisant). */
  availableAfter: number;
}

/**
 * Règle la campagne depuis le solde IBX (débit au registre).
 *
 * Le solde insuffisant n'est PAS une erreur technique : on le renvoie tel quel,
 * la campagne restant « paiement en attente », pour que le vendeur puisse
 * recharger puis reprendre — sans jamais payer deux fois (clé d'idempotence).
 */
export async function payCampaign(
  supabase: ServiceClient,
  campaignId: string,
  payerId: string,
  publishOnly = false,
  quote?:{revision:string;wallet:string;localRender?:unknown},
): Promise<PayResult> {
  const { data: row, error: readError } = await supabase
    .from("banner_campaigns")
    .select("*")
    .eq("id", campaignId)
    .maybeSingle();

  if (readError) throw new HttpError(503, "Campagne temporairement indisponible.");
  if (!row) throw new HttpError(404, "Campagne introuvable.");

  const campaignRow = row as Row;
  if (str(campaignRow.payer_id) !== payerId) {
    throw new HttpError(403, "Cette campagne ne vous appartient pas.");
  }

  /**
   * LE BON PORTEFEUILLE. L'argent qu'une personne recharge et voit sur son
   * portefeuille est CELUI DU CLIENT ; les gains de vente vivent dans le
   * portefeuille VENDEUR. On choisit exactement comme la base (migration 83),
   * sinon l'écran annoncerait un solde que le registre refuserait.
   */
  const review = campaignRow.studio_review as Record<string, unknown> | null;
  const hasRecordedPayment = Boolean(campaignRow.wallet_transaction_id);
  if(publishOnly && !hasRecordedPayment && num(campaignRow.price)>0) throw new HttpError(409,"Paiement à vérifier. Aucun débit effectué.");
  const verifiedDraft = campaignRow.status === "draft" && hasRecordedPayment;
  const clearedPendingReview = campaignRow.status === "pending_review" && hasRecordedPayment &&
    ["approved", "human_approved"].includes(String(review?.decision));
  if ((campaignRow.status === "draft" && !verifiedDraft) || (review && !["approved","human_approved"].includes(String(review.decision)))) {
    throw new HttpError(409,"La publicité doit être validée avant son règlement.");
  }
  if (review?.renderedPrice != null && campaignRow.status === "pending_payment") {
    const {data,error}=await supabase.from("products").select("price").eq("id",str(campaignRow.product_id)).maybeSingle();
    if(error || !data || Number(data.price)!==Number(review.renderedPrice)) {
      throw new HttpError(409,"Le prix du produit a changé. Préparez une nouvelle publicité avant le débit.");
    }
  }
  const wallets = await payerWalletBalances(supabase, payerId);
  const choice = selectPaymentWallet({
    customerAvailable: wallets.customer,
    sellerAvailable: wallets.seller,
    price: num(campaignRow.price),
  });

  if (!verifiedDraft && !clearedPendingReview && !["paid", "pending_payment"].includes(String(campaignRow.status))) {
    return {
      campaign: (await getCampaign(supabase, campaignId)) as CampaignView,
      paid: ["scheduled", "pending_review", "active", "paused", "ended", "expired"].includes(String(campaignRow.status)) && (Boolean(campaignRow.wallet_transaction_id) || num(campaignRow.price) === 0),
      message: "Cette campagne est déjà réglée.",
      walletType: choice.walletType,
      availableBefore: choice.available,
      availableAfter: choice.available,
    };
  }

  const placement = (await loadPlacements(supabase, { onlyActive: false }))
    .find((entry) => entry.code === str(campaignRow.placement_code));
  const { settings } = await loadSettings(supabase);
  const autoApprove = placement?.autoApprove ?? settings.autoApprove;

  const price = num(campaignRow.price);

  if(quote && (quote.revision!==campaignRow.updated_at||quote.wallet!==choice.walletType)) throw new HttpError(409,"Le devis ou le portefeuille a changé. Actualisez avant de confirmer.");
  if(review?.deferred&&campaignRow.status==="pending_payment"){
    if(!quote||publishOnly||!choice.sufficient)throw new HttpError(409,"Vérifiez votre solde puis confirmez le lancement.");
    const {publishLocalRender}=await import("./studioReview");
    await publishLocalRender(payerId,campaignRow.image_url,campaignRow.image_key,quote.localRender);
  }
  const { data: charged, error: payError } = await supabase.rpc(quote?"confirm_banner_quote":"finalize_banner_wallet_payment", {
    ...(quote?{p_revision:quote.revision}:{}),
    p_campaign_id: campaignId,
    p_payer_id: payerId,
    p_wallet_type: publishOnly ? "publish_only" : choice.walletType,
    p_auto_approve: autoApprove,
  });

  if (payError) {
    if(/indisponible|devis expiré/i.test(payError.message))throw new HttpError(409,"Disponibilité ou tarif modifié. Choisissez une nouvelle période. Aucun nouveau débit.");
    if (/solde insuffisant/i.test(payError.message ?? "")) {
      return {
        campaign: (await getCampaign(supabase, campaignId)) as CampaignView,
        paid: false,
        message: "Solde IBX Wallet insuffisant pour cette campagne.",
        walletType: choice.walletType,
        availableBefore: choice.available,
        availableAfter: choice.available,
      };
    }
    if (payError.code === "PGRST202") throw new HttpError(503, "Règlement temporairement indisponible.");
    if (payError.message === "Emplacement indisponible") throw new HttpError(409, "Cet emplacement n’est plus disponible.");
    console.warn("[IBX Ads] règlement", payError.code, payError.message);
    throw new HttpError(409, "Le règlement de cette campagne nécessite une vérification.");
  }

  await runTick(supabase);

  return {
    campaign: (await getCampaign(supabase, campaignId)) as CampaignView,
    paid: true,
    message: autoApprove || review?.decision === "approved" || review?.decision === "human_approved"
      ? "Campagne réglée et programmée."
      : "Campagne réglée : elle sera diffusée après validation par IBXpress.",
    walletType: choice.walletType,
    availableBefore: choice.available,
    availableAfter: charged ? roundMoney(choice.available - price) : choice.available,
  };
}

/* ─────────────────────────── 5. Battement (tick) ──────────────────────────── */

/**
 * Fait vivre la régie : expiration, file d'attente, activation, diffusion.
 * Volontairement silencieux en cas d'échec : une panne de maintenance ne doit
 * jamais empêcher un acheteur de voir la vitrine.
 */
export async function runTick(supabase: ServiceClient): Promise<void> {
  const { error } = await supabase.rpc("banner_campaigns_tick");
  if (error) console.warn("[banners] tick:", error.message);
}

/* ─────────────────────────── 6. Actions de pilotage ──────────────────────── */

export const CAMPAIGN_ACTIONS = ["approve", "reject", "pause", "resume", "end", "cancel", "activate"] as const;
export type CampaignAction = (typeof CAMPAIGN_ACTIONS)[number];

/** Transition demandée → statut cible. Rien d'autre n'est possible. */
const ACTION_TARGET: Record<string, string> = {
  approve: "scheduled",
  reject: "rejected",
  pause: "paused",
  resume: "scheduled",
  end: "expired",
  cancel: "cancelled",
  activate: "active",
};

/** États depuis lesquels chaque action est recevable (garde-fou serveur). */
const ACTION_ALLOWED_FROM: Record<string, string[]> = {
  approve: ["pending_review", "paid"],
  reject: ["pending_review", "paid", "scheduled", "paused"],
  pause: ["active", "scheduled"],
  resume: ["paused"],
  end: ["active", "paused", "scheduled", "pending_review"],
  cancel: ["pending_payment", "pending_review", "paid", "scheduled", "paused"],
  activate: ["scheduled", "paused", "pending_review"],
};

/** Actions qu'un VENDEUR peut demander sur sa propre campagne. */
const OWNER_ACTIONS: string[] = ["cancel", "pause", "resume", "end"];

export async function applyCampaignAction(
  supabase: ServiceClient,
  campaignId: string,
  action: string,
  { actorId, isAdmin, note = null }: { actorId: string; isAdmin: boolean; note?: string | null },
): Promise<CampaignView> {
  if (!(CAMPAIGN_ACTIONS as readonly string[]).includes(action)) {
    throw new HttpError(400, "Action inconnue.");
  }

  const { data: row, error } = await supabase
    .from("banner_campaigns")
    .select("*")
    .eq("id", campaignId)
    .maybeSingle();

  if (error) throw new HttpError(500, "Campagne illisible. Réessayez dans un instant.");
  if (!row) throw new HttpError(404, "Campagne introuvable.");

  const campaignRow = row as Row;
  const status = str(campaignRow.status);

  if (!isAdmin) {
    const owns = str(campaignRow.payer_id) === actorId;
    if (!owns) throw new HttpError(403, "Cette campagne ne vous appartient pas.");
    if (!OWNER_ACTIONS.includes(action)) {
      throw new HttpError(403, "Cette action est réservée à l'administration.");
    }
    if(["pause","resume","end","activate"].includes(action))throw new HttpError(403,"Cette campagne ne peut pas être interrompue.");
    // Une campagne DÉJÀ RÉGLÉE ne s'annule pas depuis l'espace vendeur :
    // l'argent a été encaissé, seul IBXpress peut trancher (remboursement).
    if (action === "cancel" && (status !== "pending_payment" || campaignRow.wallet_transaction_id)) {
      throw new HttpError(403, "Une campagne réglée ne peut plus être annulée depuis votre espace.");
    }
  }

  if(isAdmin&&campaignRow.kind==="seller"&&campaignRow.booked_at&&["activate","cancel","end","reject"].includes(action))throw new HttpError(409,"Réservation protégée. Utilisez la suspension ou la procédure de remboursement.");
  const target = ACTION_TARGET[action];

  /*
   * ACTION DÉJÀ SATISFAITE.
   *
   * La liste affichée peut dater de quelques secondes, et l'horloge de la régie
   * a pu programmer ou terminer la campagne entre-temps. Renvoyer une erreur
   * pour un état DÉJÀ atteint était déroutant : on confirme simplement l'état.
   */
  if (status === target) {
    const already = await getCampaign(supabase, campaignId);
    if (already) return already;
  }

  const allowedFrom = ACTION_ALLOWED_FROM[action] ?? [];
  if (!allowedFrom.includes(status)) {
    // Le message dit l'ÉTAT RÉEL : l'administrateur comprend au lieu de subir.
    throw new HttpError(
      400,
      `Action impossible : la campagne est « ${BANNER_STATUS_LABELS[status] ?? status} ». Rechargez la liste — son état a changé depuis l'affichage.`,
    );
  }

  const patch: Row = { status: ACTION_TARGET[action] };
  if (["reject", "approve", "end", "activate"].includes(action)) {
    patch.reviewed_by = actorId;
    patch.reviewed_at = new Date().toISOString();
  }
  if (typeof note === "string" && note.trim().length > 0) patch.admin_note = note.trim().slice(0, 500);
  if (action === "resume") patch.queue_position = null;

  const { data:changed,error: updateError } = await supabase.from("banner_campaigns").update(patch).eq("id", campaignId).eq("updated_at",campaignRow.updated_at).select("id").maybeSingle();
  if(!changed) throw new HttpError(409,"La campagne a changé. Rechargez la liste.");
  if (updateError) throw new HttpError(500, "Action impossible. Réessayez dans un instant.");

  await runTick(supabase);

  const campaign = await getCampaign(supabase, campaignId);
  if (!campaign) throw new HttpError(500, "La campagne n'a pas pu être relue.");
  return campaign;
}

/* ───────────────── 7. Suppression d'une campagne (avec son visuel) ─────────── */

/** Dossier des visuels de bannière : seuls ces fichiers nous appartiennent. */
const BANNER_KEY_PREFIX = "banners/";

export interface DeleteCampaignResult {
  status: string;
  imageKey: string | null;
  /** Le visuel a-t-il réellement été retiré du stockage ? */
  imageRemoved: boolean;
  /** Pourquoi le visuel n'a PAS été retiré (partagé, hors dossier, panne R2). */
  imageNote: string | null;
}

/**
 * SUPPRIME une campagne — ET son visuel dans le stockage R2.
 *
 * POURQUOI CE N'EST PAS UNE SIMPLE LIGNE SUPPRIMÉE
 *   Le visuel vit dans le stockage, pas dans la base : supprimer la campagne
 *   sans supprimer le fichier laissait un orphelin facturé au gigaoctet. On
 *   retire donc AUSSI l'objet — mais SEULEMENT si :
 *     * la clé appartient au dossier `banners/` (jamais un fichier de produit,
 *       de boutique ou de conversation) ;
 *     * aucune AUTRE campagne n'utilise le même visuel (un lot importé partage
 *       la même clé : on ne casse pas les autres bannières).
 *
 * La base fait le reste :
 *   * `marketplace_banners` et `banner_campaign_events` suivent la campagne
 *     (ON DELETE CASCADE) ;
 *   * `ledger_transactions` CONSERVE sa trace (ON DELETE SET NULL) : l'argent
 *     qui a réellement circulé reste comptabilisé.
 *
 * Une panne du stockage ne fait PAS échouer la suppression : la campagne est
 * bien retirée, et le rapport dit précisément ce qui reste éventuellement à
 * nettoyer.
 */
export async function deleteCampaign(
  supabase: ServiceClient,
  campaignId: string,
  /**
   * Injectable pour les tests : par défaut, le stockage R2 réel.
   * `false` = le stockage a refusé (on ne prétend pas que c'est supprimé).
   */
  removeObject: (file: { bucket: string; objectKey: string }) => Promise<boolean | void> = removeFile,
): Promise<DeleteCampaignResult> {
  if (!uuid(campaignId)) throw new HttpError(400, "Campagne non précisée.");

  const { data, error } = await supabase
    .from("banner_campaigns")
    .select("id, status, image_key")
    .eq("id", campaignId)
    .maybeSingle();

  if (error) throw new HttpError(500, "Campagne illisible. Réessayez dans un instant.");
  if (!data) throw new HttpError(404, "Campagne introuvable.");

  const row = data as Row;
  const status = str(row.status, "unknown");
  const imageKey = optStr(row.image_key);

  const removed = await supabase.from("banner_campaigns").delete().eq("id", campaignId);
  if (removed.error) throw new HttpError(500, "Suppression impossible. Réessayez dans un instant.");

  let imageRemoved = false;
  let imageNote: string | null = null;

  if (!imageKey) {
    imageNote = "Aucun visuel enregistré pour cette campagne.";
  } else if (!imageKey.startsWith(BANNER_KEY_PREFIX)) {
    // Sécurité : on ne supprime JAMAIS un fichier hors du dossier des bannières.
    imageNote = "Visuel hors du dossier « banners/ » : conservé par précaution.";
  } else {
    const { count, error: countError } = await supabase
      .from("banner_campaigns")
      .select("id", { count: "exact", head: true })
      .eq("image_key", imageKey);

    if (countError) {
      imageNote = `Visuel non vérifié (${countError.message}) : conservé.`;
    } else if (Number(count) > 0) {
      imageNote = "Visuel partagé avec une autre campagne : conservé.";
    } else {
      try {
        const outcome = await removeObject({
          bucket: bucketForScope("banner_image"),
          objectKey: imageKey,
        });
        // `false` = le stockage a refusé : on ne prétend pas que c'est supprimé.
        if (outcome === false) {
          imageNote = "Visuel non supprimé : le stockage a refusé l'opération.";
        } else {
          imageRemoved = true;
        }
      } catch (storageError) {
        imageNote = `Visuel non supprimé du stockage : ${
          (storageError as { message?: string })?.message ?? "erreur inconnue"
        }`;
      }
    }
  }

  return { status, imageKey: imageKey ?? null, imageRemoved, imageNote };
}

/* ─────────────────────────── 8. Statistiques & suivi ─────────────────────── */

export interface CampaignStats {
  impressions: number;
  clicks: number;
  productViews: number;
  orders: number;
  ctr: number;
  partial?:boolean;
  daily: { date: string; impressions: number; clicks: number }[];
}

/** Statistiques d'une campagne : compteurs réels + série des 14 derniers jours. */
export async function campaignStats(
  supabase: ServiceClient,
  campaignId: string,
): Promise<CampaignStats> {
  const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();

  const [campaignRes, eventsRes] = await Promise.all([
    supabase
      .from("banner_campaigns")
      .select("impressions, clicks, product_views, orders_count")
      .eq("id", campaignId)
      .maybeSingle(),
    supabase
      .from("banner_campaign_events")
      .select("kind, created_at",{count:"exact"})
      .eq("campaign_id", campaignId)
      .gte("created_at", since)
      .order("created_at",{ascending:false}).limit(20000),
  ]);

  if(eventsRes.error) throw new HttpError(503,"Historique indisponible.");
  if (campaignRes.error) {
    throw new HttpError(500, "Statistiques indisponibles. Réessayez dans un instant.");
  }

  const counters = (campaignRes.data ?? {}) as Row;
  const impressions = num(counters.impressions);
  const clicks = num(counters.clicks);

  const byDay = new Map<string, { impressions: number; clicks: number }>();
  for (const event of (eventsRes.data ?? []) as Row[]) {
    const date = str(event.created_at).slice(0, 10);
    if (!byDay.has(date)) byDay.set(date, { impressions: 0, clicks: 0 });
    const bucket = byDay.get(date)!;
    if (str(event.kind) === "impression") bucket.impressions += 1;
    if (str(event.kind) === "click") bucket.clicks += 1;
  }

  return {
    impressions,
    clicks,
    productViews: num(counters.product_views),
    orders: num(counters.orders_count),
    ctr: impressions > 0 ? Math.round((clicks / impressions) * 10000) / 100 : 0,
    partial:(eventsRes.count??0)>(eventsRes.data?.length??0),
    daily: [...byDay.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, bucket]) => ({ date, ...bucket })),
  };
}

/**
 * Enregistre un événement de diffusion (impression, clic).
 * Les erreurs sont avalées : un compteur ne doit jamais casser l'affichage.
 */
export async function trackEvent(
  supabase: ServiceClient,
  {
    campaignId,
    kind,
    placementCode = null,
    page = null,
    sessionHash = null,
    userId = null,
  }: {
    campaignId: string;
    kind: string;
    placementCode?: string | null;
    page?: string | null;
    sessionHash?: string | null;
    userId?: string | null;
  },
): Promise<void> {
  const { error } = await supabase.rpc("banner_campaign_track", {
    p_campaign_id: campaignId,
    p_kind: kind,
    p_placement: placementCode,
    p_page: page,
    p_session: sessionHash,
    p_user: userId,
  });

  if (error) console.warn("[banners] événement non enregistré :", error.message);
}

/* ─────────────────────────── 8. Diffusion (vitrine) ─────────────────────── */

export interface ServingBanner {
  id: string;
  campaignId: string | null;
  placement: string;
  placementCode: string | null;
  kind: string;
  title: string | null;
  subtitle: string | null;
  imageUrl: string;
  linkUrl: string | null;
  ctaLabel: string | null;
  badge: string | null;
  width: number | null;
  height: number | null;
  priority: number;
  sellerName: string | null;
}

/**
 * Bannières réellement diffusables pour un emplacement donné.
 *
 * On lit `marketplace_banners` (la table que la vitrine connaît déjà) : le
 * « battement » y a publié les campagnes actives. Aucune donnée n'est inventée :
 * seules sortent les lignes actives et dans leur fenêtre.
 */
export async function loadServingBanners(
  supabase: ServiceClient,
  placementCode: string,
): Promise<ServingBanner[]> {
  const { data, error } = await supabase
    .from("marketplace_banners")
    .select("*")
    .eq("placement_code", placementCode)
    .eq("is_active", true)
    .order("priority", { ascending: false });

  if (error) {
    console.warn("[banners] diffusion indisponible :", error.message);
    return [];
  }

  const now = Date.now();
  const rows = ((data ?? []) as Row[]).filter((row) => {
    const starts = row.starts_at ? new Date(str(row.starts_at)).getTime() : null;
    const ends = row.ends_at ? new Date(str(row.ends_at)).getTime() : null;
    if (starts !== null && !Number.isNaN(starts) && starts > now) return false;
    if (ends !== null && !Number.isNaN(ends) && ends <= now) return false;
    return Boolean(str(row.image_url));
  });

  const sellerIds = [...new Set(rows.map((row) => row.seller_id).filter(Boolean).map(String))];
  const names = new Map<string, string>();
  if (sellerIds.length > 0) {
    const { data: sellers } = await supabase.from("seller_profiles").select("id, shop_name").in("id", sellerIds);
    for (const seller of (sellers ?? []) as Row[]) {
      names.set(String(seller.id), str(seller.shop_name, "Boutique IBXpress"));
    }
  }

  const ids=rows.map(r=>r.banner_campaign_id).filter(Boolean)
  const {data:links}=ids.length?await supabase.from("banner_campaigns").select("id,product_id,shop_id").eq("status","active").in("id",ids):{data:[]}
  const destinations=new Map<string,Row>(((links||[]) as Row[]).map(c=>[String(c.id),c]))
  return rows.filter(row=>!row.banner_campaign_id||destinations.has(String(row.banner_campaign_id))).map((row) => ({
    id: str(row.id),
    productId:destinations.get(String(row.banner_campaign_id))?.product_id,
    shopId:destinations.get(String(row.banner_campaign_id))?.shop_id,
    campaignId: optStr(row.banner_campaign_id),
    placement: str(row.placement, "top"),
    placementCode: optStr(row.placement_code),
    kind: str(row.kind, "admin_ad"),
    title: optStr(row.title),
    subtitle: optStr(row.subtitle),
    imageUrl: str(row.image_url),
    linkUrl: optStr(row.link_url),
    ctaLabel: optStr(row.cta_label),
    badge: optStr(row.badge),
    width: row.width === null || row.width === undefined ? null : int(row.width),
    height: row.height === null || row.height === undefined ? null : int(row.height),
    priority: int(row.priority, 1),
    sellerName: row.seller_id ? names.get(String(row.seller_id)) ?? null : null,
  }));
}

/* ─────────────── 10. Emplacement désactivé : RÈGLE EXPLICITE ──────────────── */

/**
 * RÈGLE MÉTIER — que se passe-t-il quand l'administration désactive un
 * emplacement publicitaire ?
 *
 *   1. Il n'est PLUS PROPOSÉ aux nouvelles campagnes : la vitrine vendeur lit les
 *      emplacements avec `onlyActive: true` (`/api/banners/catalog`). Un vendeur
 *      ne peut donc pas acheter un emplacement retiré.
 *   2. Les campagnes DÉJÀ PAYÉES ne sont ni supprimées ni remboursées
 *      silencieusement : elles ont été payées, elles continuent donc d'être
 *      diffusées jusqu'à leur terme (`banner_campaigns_tick` ne regarde pas
 *      `is_active`).
 *   3. L'administration est PRÉVENUE du nombre de campagnes concernées : c'est
 *      cette fonction qui le lui dit. Libre à elle de rembourser (ajustement de
 *      portefeuille, menu « Portefeuilles & registre ») ou de laisser courir.
 *
 * Aucune décision financière n'est prise ici : on informe, on n'agit pas.
 */
export const PAID_STATUSES = ["paid", "pending_review", "scheduled", "active", "paused"] as const;

export interface ShutdownWarning {
  code: string;
  label: string;
  /** Campagnes payées non terminées sur cet emplacement désactivé. */
  locked: number;
  /** Dont celles actuellement en diffusion. */
  running: number;
}

/** Emplacements désactivés qui portent encore des campagnes payées. */
export async function placementShutdownReport(
  supabase: ServiceClient,
): Promise<ShutdownWarning[]> {
  const [placementsRes, campaignsRes] = await Promise.all([
    supabase.from("banner_placements").select("code, label, is_active").eq("is_active", false),
    supabase.from("banner_campaigns").select("placement_code, status").in("status", PAID_STATUSES),
  ]);

  // Migration 82 absente : il n'y a rien à signaler (et rien à casser).
  if (placementsRes.error || campaignsRes.error) return [];

  const counts = new Map<string, { locked: number; running: number }>();
  for (const row of (campaignsRes.data ?? []) as Row[]) {
    const code = String(row.placement_code ?? "");
    if (!code) continue;
    const entry = counts.get(code) ?? { locked: 0, running: 0 };
    entry.locked += 1;
    if (String(row.status ?? "") === "active") entry.running += 1;
    counts.set(code, entry);
  }

  return ((placementsRes.data ?? []) as Row[])
    .map((row) => {
      const code = String(row.code ?? "");
      const entry = counts.get(code);
      return {
        code,
        label: str(row.label, code),
        locked: entry?.locked ?? 0,
        running: entry?.running ?? 0,
      };
    })
    .filter((warning) => warning.locked > 0);
}

