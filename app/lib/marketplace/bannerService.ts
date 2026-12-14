/**
 * IBXpress – Marketplace : bannières, campagnes vendeurs, produits sponsorisés
 * (migration 42).
 *
 * RÈGLES DE PUBLICATION (aucune donnée inventée) :
 *   * une bannière n'est diffusée que si elle est ACTIVE et DANS SA PÉRIODE ;
 *   * une campagne vendeur ne devient une bannière qu'après VALIDATION de
 *     l'administration (`status = 'approved'`) — un vendeur ne peut pas
 *     s'auto-approuver (RLS + statut forcé côté serveur) ;
 *   * aucun encaissement automatique n'existe : le prestataire de paiement n'est
 *     pas connecté, la validation est donc manuelle.
 */

import { HttpError } from "../http";
import type { ServiceClient } from "../delivery/missionService";

type Row = Record<string, unknown>;

export const BANNER_PLACEMENTS = [
  "top",
  "sponsored",
  "trending",
  "new_products",
  "top_categories",
  "mid",
  "random_category",
  "bottom",
] as const;

export interface BannerView {
  id: string;
  placement: string;
  kind: string;
  title: string | null;
  subtitle: string | null;
  imageUrl: string;
  linkUrl: string | null;
  sellerId: string | null;
  sellerLogo?:string|null; productId?:string|null; shopId?:string|null; objective?:string|null;
  sellerName: string | null;
  position: number;
  /** Régie publicitaire (migration 82) : identifie la campagne à créditer. */
  bannerCampaignId: string | null;
  placementCode: string | null;
  ctaLabel: string | null;
  badge: string | null;
  width: number | null;
  height: number | null;
  priority: number;
}

export interface CampaignView {
  id: string;
  sellerId: string;
  sellerName: string | null;
  title: string;
  subtitle: string | null;
  imageUrl: string;
  linkUrl: string | null;
  placement: string;
  status: string;
  startsAt: string | null;
  endsAt: string | null;
  amountNote: string | null;
  adminNote: string | null;
  createdAt: string | null;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function str(value: unknown, max = 500): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed.slice(0, max);
}

function num(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function mapBannerRow(row: Row, sellerName: string | null = null): BannerView {
  return {
    id: String(row.id),
    placement: String(row.placement ?? "top"),
    kind: String(row.kind ?? "admin_ad"),
    title: str(row.title, 120),
    subtitle: str(row.subtitle, 200),
    imageUrl: String(row.image_url ?? ""),
    linkUrl: str(row.link_url, 500),
    sellerId: row.seller_id ? String(row.seller_id) : null,
    sellerName,
    position: num(row.position),
    // Champs de la régie : absents tant que la migration 82 n'est pas exécutée.
    bannerCampaignId: row.banner_campaign_id ? String(row.banner_campaign_id) : null,
    placementCode: str(row.placement_code, 60),
    ctaLabel: str(row.cta_label, 40),
    badge: str(row.badge, 20),
    width: row.width === null || row.width === undefined ? null : Math.trunc(num(row.width)),
    height: row.height === null || row.height === undefined ? null : Math.trunc(num(row.height)),
    priority: Math.trunc(num(row.priority) || 1),
  };
}

export function mapCampaignRow(row: Row, sellerName: string | null = null): CampaignView {
  return {
    id: String(row.id),
    sellerId: String(row.seller_id),
    sellerName,
    title: String(row.title ?? ""),
    subtitle: str(row.subtitle, 200),
    imageUrl: String(row.image_url ?? ""),
    linkUrl: str(row.link_url, 500),
    placement: String(row.placement ?? "sponsored"),
    status: String(row.status ?? "pending"),
    startsAt: str(row.starts_at, 40),
    endsAt: str(row.ends_at, 40),
    amountNote: str(row.amount_note, 200),
    adminNote: str(row.admin_note, 500),
    createdAt: str(row.created_at, 40),
  };
}

/** Une date est-elle dans la fenêtre de diffusion ? (sans borne = toujours). */
function withinWindow(row: Row, now = Date.now()): boolean {
  const starts = row.starts_at ? new Date(String(row.starts_at)).getTime() : null;
  const ends = row.ends_at ? new Date(String(row.ends_at)).getTime() : null;
  if (starts !== null && !Number.isNaN(starts) && starts > now) return false;
  if (ends !== null && !Number.isNaN(ends) && ends < now) return false;
  return true;
}

/**
 * Bannières publiques du marketplace, groupées par emplacement.
 * Les bannières admin ET les campagnes vendeurs validées sont fusionnées, triées
 * par position. Rien n'est diffusé hors période.
 */
export async function loadBanners(
  supabase: ServiceClient,
): Promise<Record<string, BannerView[]>> {
  const { data, error } = await supabase
    .from("marketplace_banners")
    .select("*")
    .eq("is_active", true)
    .order("position", { ascending: true });

  if (error) throw new HttpError(500, `Bannières indisponibles : ${error.message}`);

  const rows = (data ?? []).filter((row) => withinWindow(row as Row));
  const sellerIds = [...new Set(rows.map((row) => row.seller_id).filter(Boolean).map(String))];

  const names = new Map<string, string>();
  const logos = new Map<string,string>();
  const ids=rows.map(row=>row.banner_campaign_id).filter(Boolean);
  const destinations=new Map<string,Row>();
  if(ids.length){
    const {data}=await supabase.from("banner_campaigns").select("id,objective,product_id,shop_id,target_url").eq("status","active").in("id",ids);
    for(const item of data??[])destinations.set(item.id,item);
  }
  if (sellerIds.length > 0) {
    const { data: sellers } = await supabase
      .from("seller_profiles")
      .select("id, shop_name, logo_url")
      .in("id", sellerIds);
    for (const seller of sellers ?? []) {
      if(seller.logo_url)logos.set(String(seller.id),seller.logo_url);
      names.set(String(seller.id), String(seller.shop_name ?? "Boutique IBXpress"));
    }
  }

  const grouped: Record<string, BannerView[]> = {};
  for (const row of rows) {
    const banner = mapBannerRow(row as Row, row.seller_id ? names.get(String(row.seller_id)) ?? null : null);
    const destination=destinations.get(String(row.banner_campaign_id));
    if(row.banner_campaign_id&&!destination)continue;
    banner.sellerLogo=logos.get(String(row.seller_id))??null;
    if(destination){
      banner.objective=String(destination.objective);
      banner.productId=destination.product_id?String(destination.product_id):null;
      banner.shopId=destination.shop_id?String(destination.shop_id):null;
      if(destination.objective==="url")banner.linkUrl=String(destination.target_url??"");
    }
    if (!banner.imageUrl) continue;
    if (!grouped[banner.placement]) grouped[banner.placement] = [];
    grouped[banner.placement].push(banner);
  }
  return grouped;
}

/** Produits marqués « sponsorisés » et toujours dans leur période. */
export async function loadSponsoredProducts(supabase: ServiceClient): Promise<string[]> {
  const { data, error } = await supabase
    .from("products")
    .select("id, sponsored_until")
    .eq("is_active", true)
    .eq("is_sponsored", true)
    .order("created_at", { ascending: false })
    .limit(24);

  if (error) return []; // Colonnes absentes si la migration 42 n'est pas appliquée.

  const now = Date.now();
  return (data ?? [])
    .filter((row) => {
      if (!row.sponsored_until) return true;
      const ends = new Date(String(row.sponsored_until)).getTime();
      return Number.isNaN(ends) || ends >= now;
    })
    .map((row) => String(row.id));
}

export interface BannerInput {
  ok: boolean;
  errors: string[];
  value?: Record<string, unknown>;
}

/** Validation d'une bannière ou d'une campagne (positions, image, périodes). */
export function validateBannerInput(payload: unknown, requireImage = true): BannerInput {
  if (typeof payload !== "object" || payload === null) {
    return { ok: false, errors: ["Données illisibles."] };
  }
  const body = payload as Row;
  const errors: string[] = [];

  const placement = str(body.placement, 40) ?? "top";
  if (!(BANNER_PLACEMENTS as readonly string[]).includes(placement)) {
    errors.push("Emplacement inconnu.");
  }

  const imageUrl = str(body.imageUrl, 500);
  if (requireImage && !imageUrl) errors.push("Une image est requise.");

  const kind = str(body.kind, 30) ?? "admin_ad";
  if (!["admin_ad", "seller_campaign"].includes(kind)) errors.push("Type de bannière inconnu.");

  const startsAt = str(body.startsAt, 40);
  const endsAt = str(body.endsAt, 40);
  if (startsAt && endsAt && new Date(startsAt).getTime() > new Date(endsAt).getTime()) {
    errors.push("La date de fin doit suivre la date de début.");
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    errors: [],
    value: {
      placement,
      kind,
      title: str(body.title, 120),
      subtitle: str(body.subtitle, 200),
      image_url: imageUrl,
      link_url: str(body.linkUrl, 500),
      position: Math.trunc(num(body.position)),
      is_active: body.isActive !== false,
      starts_at: startsAt,
      ends_at: endsAt,
      seller_id: typeof body.sellerId === "string" && UUID_RE.test(body.sellerId) ? body.sellerId : null,
    },
  };
}
