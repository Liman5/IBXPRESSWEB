/**
 * IBXpress – Administration : ANNUAIRE RÉEL (utilisateurs) et KPI de la
 * vue d'ensemble.
 *
 * POURQUOI CE MODULE : l'onglet « Utilisateurs » affichait des personnes
 * inventées (`MOCK_USERS`) et la vue d'ensemble des chiffres inventés
 * (`MOCK_STATS`). Ces fonctions lisent la base via le client service role —
 * donc après `requireAdmin` dans la route, jamais depuis le navigateur.
 *
 * Les fonctions marquées PURES sont testables sans base.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

type ServiceClient = SupabaseClient;

export const DIRECTORY_PAGE_SIZE = 20;
export const DIRECTORY_MAX_PAGE_SIZE = 100;

/** Rôles qu'un administrateur peut attribuer depuis cet écran. */
export const ASSIGNABLE_ROLES = ["buyer", "seller", "delivery_driver"] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export interface DirectoryUser {
  id: string;
  fullName: string;
  email: string;
  role: string;
  isAdmin: boolean;
  createdAt: string;
  /** Fiche boutique (présente seulement si l'utilisateur en a une). */
  sellerId: string | null;
  shopName: string | null;
  applicationStatus: string | null;
  sellerBanned: boolean;
}

export interface DirectoryPage {
  items: DirectoryUser[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

/* ─────────────────────────────── Pur ─────────────────────────────────────── */

/**
 * Recherche sûre : on retire les caractères qui ont un sens en PostgREST
 * (`,` `(` `)` `%`) pour qu'une saisie ne puisse pas casser la requête.
 */
export function normalizeSearch(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[,()%*\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

/** Numéro de page borné (1 minimum). */
export function normalizePage(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 1;
  return Math.max(1, Math.trunc(parsed));
}

/** Taille de page bornée. */
export function normalizePageSize(value: unknown, fallback = DIRECTORY_PAGE_SIZE): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(Math.max(Math.trunc(parsed), 1), DIRECTORY_MAX_PAGE_SIZE);
}

/** Rôle demandé s'il fait partie de ceux que l'écran peut attribuer. */
export function assignableRole(value: unknown): AssignableRole | null {
  if (typeof value !== "string") return null;
  const probe = value.trim().toLowerCase();
  return (ASSIGNABLE_ROLES as readonly string[]).includes(probe)
    ? (probe as AssignableRole)
    : null;
}

/** Nom affichable : jamais vide, jamais un identifiant technique. */
export function displayName(row: {
  full_name?: string | null;
  email?: string | null;
}): string {
  const full = typeof row.full_name === "string" ? row.full_name.trim() : "";
  if (full.length > 0) return full.slice(0, 80);

  const email = typeof row.email === "string" ? row.email.trim() : "";
  if (email.includes("@")) return email.split("@")[0]!.slice(0, 60);

  return "Utilisateur sans nom";
}

/**
 * Fusionne profils + boutiques + administrateurs en lignes d'annuaire.
 * Aucune valeur inventée : un champ absent reste `null` (l'UI affiche « — »).
 */
export function buildDirectoryRows(
  profiles: readonly Record<string, unknown>[],
  sellers: readonly Record<string, unknown>[],
  adminIds: readonly string[],
): DirectoryUser[] {
  const sellerByUser = new Map<string, Record<string, unknown>>();
  for (const seller of sellers) {
    const userId = typeof seller.user_id === "string" ? seller.user_id : "";
    if (userId.length > 0) sellerByUser.set(userId, seller);
  }
  const admins = new Set(adminIds);

  return profiles
    .filter((profile) => typeof profile.id === "string")
    .map((profile) => {
      const id = String(profile.id);
      const seller = sellerByUser.get(id) ?? null;

      return {
        id,
        fullName: displayName(profile as { full_name?: string | null; email?: string | null }),
        email: typeof profile.email === "string" ? profile.email : "",
        role: typeof profile.role === "string" ? profile.role : "buyer",
        isAdmin: admins.has(id) || profile.role === "admin",
        createdAt: typeof profile.created_at === "string" ? profile.created_at : "",
        sellerId: seller && typeof seller.id === "string" ? seller.id : null,
        shopName: seller && typeof seller.shop_name === "string" ? seller.shop_name : null,
        applicationStatus:
          seller && typeof seller.application_status === "string"
            ? seller.application_status
            : null,
        sellerBanned: seller ? seller.is_banned === true : false,
      };
    });
}

/* ─────────────────────────────── Base ────────────────────────────────────── */

/** Une page d'utilisateurs RÉELS (profil + boutique + statut admin). */
export async function listDirectoryUsers(
  supabase: ServiceClient,
  options: { search?: unknown; page?: unknown; pageSize?: unknown } = {},
): Promise<DirectoryPage> {
  const search = normalizeSearch(options.search);
  const page = normalizePage(options.page);
  const pageSize = normalizePageSize(options.pageSize);
  const from = (page - 1) * pageSize;

  let query = supabase
    .from("profiles")
    .select("id, full_name, email, role, created_at", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(from, from + pageSize - 1);

  if (search.length > 0) {
    query = query.or(`full_name.ilike.%${search}%,email.ilike.%${search}%`);
  }

  const { data, error, count } = await query;
  if (error) throw new Error(`Annuaire indisponible : ${error.message}`);

  const profiles = (data ?? []) as Array<Record<string, unknown>>;
  const ids = profiles.map((row) => String(row.id)).filter((id) => id.length > 0);
  if (ids.length === 0) {
    return { items: [], total: Number(count ?? 0), page, pageSize, hasMore: false };
  }

  const [sellers, admins] = await Promise.all([
    supabase
      .from("seller_profiles")
      .select("id, user_id, shop_name, application_status, is_banned")
      .in("user_id", ids),
    supabase.from("admins").select("user_id, is_active").in("user_id", ids),
  ]);

  const adminIds = ((admins.data ?? []) as Array<Record<string, unknown>>)
    .filter((row) => row.is_active === true)
    .map((row) => String(row.user_id));

  const total = Number(count ?? profiles.length);
  const items = buildDirectoryRows(
    profiles,
    (sellers.data ?? []) as Array<Record<string, unknown>>,
    adminIds,
  );

  return { items, total, page, pageSize, hasMore: from + items.length < total };
}

/** Change le rôle d'un compte (jamais l'administrateur lui-même : 400 en amont). */
export async function updateUserRole(
  supabase: ServiceClient,
  input: { userId: string; role: AssignableRole },
): Promise<void> {
  const { error } = await supabase
    .from("profiles")
    .update({ role: input.role })
    .eq("id", input.userId);

  if (error) throw new Error(`Rôle non enregistré : ${error.message}`);
}

/** Bannit / réhabilite une boutique (la ligne `seller_profiles` doit exister). */
export async function setSellerBanned(
  supabase: ServiceClient,
  input: { sellerId: string; banned: boolean },
): Promise<{ userId: string | null; shopName: string | null }> {
  const { data, error } = await supabase
    .from("seller_profiles")
    .update({ is_banned: input.banned })
    .eq("id", input.sellerId)
    .select("user_id, shop_name")
    .maybeSingle();

  if (error) throw new Error(`Boutique non mise à jour : ${error.message}`);

  const row = (data ?? null) as { user_id?: string | null; shop_name?: string | null } | null;
  return { userId: row?.user_id ?? null, shopName: row?.shop_name ?? null };
}

export interface OverviewStats {
  users: number;
  sellers: number;
  pendingSellers: number;
  products: number;
  orders: number;
  reviews: number;
  revenue: { amount: number; currency: string } | null;
}

/* Devise de référence de la plateforme (voir migration 64). */
const REFERENCE_CURRENCY = "XOF";

/**
 * KPI de la vue d'ensemble, calculés sur la base.
 *
 * Aucun chiffre n'est décoratif : un comptage impossible renvoie `0`
 * (et reste donc visiblement nul plutôt que faux). Le revenu est la somme des
 * `orders.total_amount` non annulées, dans la devise de référence.
 */
export async function loadAdminOverview(supabase: ServiceClient): Promise<OverviewStats> {
  const head = { count: "exact" as const, head: true };

  const [users, sellers, pendingSellers, products, orders, reviews, revenueRows] =
    await Promise.all([
      supabase.from("profiles").select("id", head),
      supabase
        .from("seller_profiles")
        .select("id", head)
        .eq("application_status", "approved")
        .eq("is_banned", false),
      supabase.from("seller_profiles").select("id", head).eq("application_status", "pending"),
      supabase.from("products").select("id", head),
      supabase.from("delivery_orders").select("id", head),
      supabase.from("reviews").select("id", head),
      supabase
        .from("orders")
        .select("total_amount, currency")
        .neq("status", "cancelled")
        .limit(5000),
    ]);

  const rows = (revenueRows.data ?? []) as Array<{ total_amount?: unknown; currency?: unknown }>;
  let amount = 0;
  let currency = REFERENCE_CURRENCY;
  for (const row of rows) {
    const value = Number(row.total_amount);
    if (Number.isFinite(value)) amount += value;
    if (typeof row.currency === "string" && row.currency.length > 0) currency = row.currency;
  }

  return {
    users: Number(users.count ?? 0),
    sellers: Number(sellers.count ?? 0),
    pendingSellers: Number(pendingSellers.count ?? 0),
    products: Number(products.count ?? 0),
    orders: Number(orders.count ?? 0),
    reviews: Number(reviews.count ?? 0),
    revenue: rows.length > 0 ? { amount, currency } : null,
  };
}
