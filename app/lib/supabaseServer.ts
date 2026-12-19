/**
 * IBXpress – Client Supabase côté SERVEUR uniquement.
 *
 * REGLE (§33) : la clé service role ne doit JAMAIS atteindre le navigateur.
 * Ce module :
 *  1. lit la clé depuis process.env.SUPABASE_SERVICE_ROLE_KEY (jamais
 *     NEXT_PUBLIC_*, donc jamais incluse dans un bundle client) ;
 *  2. refuse de s'exécuter si `window` existe (import accidentel côté client) ;
 *  3. vérifie le JWT de l'appelant via la clé anonyme avant toute action.
 *
 * Le service role contourne la RLS : il n'est utilisé QUE dans les Route
 * Handlers, après vérification de l'identité et des autorisations.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "./http";
import {
  ADMIN_LEVELS,
  isAdminLevel,
  resolveAdminPermissions,
  type AdminLevel,
} from "./delivery/adminPolicy";

export interface AuthenticatedUser {
  id: string;
  email: string | null;
}

export interface SellerRequestContext {
  user: AuthenticatedUser;
  /** Identifiant de la boutique (public.seller_profiles.id). */
  sellerId: string;
}



export interface DriverRequestContext {
  user: AuthenticatedUser;
  /** Identifiant de la fiche livreur (public.delivery_drivers.id). */
  driverId: string;
  status: string;
  level: number;
  isAvailable: boolean;
}

function assertServerSide(): void {
  if (typeof window !== "undefined") {
    throw new HttpError(
      500,
      "supabaseServer.ts ne peut pas être utilisé côté navigateur (clé service role).",
    );
  }
}

function getConfig() {
  return {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    anonKey:
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
      "",
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  };
}

export function isSupabaseServerConfigured(): boolean {
  const { url, serviceKey } = getConfig();
  return url.length > 0 && serviceKey.length > 0;
}

/** Client administrateur (service role). À utiliser avec parcimonie. */
export function createServiceClient(): SupabaseClient {
  assertServerSide();
  const { url, serviceKey } = getConfig();
  if (!url || !serviceKey) {
    throw new HttpError(
      500,
      "Supabase n'est pas configuré côté serveur (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).",
    );
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Client anonyme, utilisé uniquement pour valider un JWT entrant. */
function createAnonClient(): SupabaseClient {
  const { url, anonKey } = getConfig();
  if (!url || !anonKey) {
    throw new HttpError(500, "Supabase n'est pas configuré (clé anonyme manquante).");
  }
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Récupère le jeton Bearer de la requête. */
function getBearerToken(request: Request): string | null {
  const header = request.headers.get("authorization") ?? request.headers.get("Authorization") ?? "";
  if (!header.toLowerCase().startsWith("bearer ")) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

/**
 * Lève une erreur HTTP 500 si une requête Supabase a échoué.
 * Le message technique n'est jamais renvoyé au client.
 */
export function assertDbOk(
  error: { message?: string } | null | undefined,
  context: string,
): void {
  if (error) {
    console.error(`[delivery-api] erreur Supabase (${context}):`, error.message ?? error);
    throw new HttpError(500, `Erreur base de données (${context}).`);
  }
}

/** Utilisateur authentifié ou null (aucune exception). */
export async function getRequestUser(request: Request): Promise<AuthenticatedUser | null> {
  assertServerSide();
  const token = getBearerToken(request);
  if (!token) return null;

  try {
    const { data, error } = await createAnonClient().auth.getUser(token);
    if (error || !data?.user) return null;
    return { id: data.user.id, email: data.user.email ?? null };
  } catch {
    return null;
  }
}

/** Utilisateur authentifié ou erreur 401. */
export async function requireUser(request: Request): Promise<AuthenticatedUser> {
  const user = await getRequestUser(request);
  if (!user) {
    throw new HttpError(401, "Authentification requise.");
  }
  return user;
}

/**
 * Contexte vendeur : l'utilisateur est authentifié ET possède une boutique.
 * Le sellerId provient TOUJOURS de la base, jamais de la requête.
 */
export async function requireSeller(request: Request): Promise<SellerRequestContext> {
  const user = await requireUser(request);
  const supabase = createServiceClient();

  const { data, error } = await supabase
    .from("seller_profiles")
    .select("id, application_status, is_banned")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    throw new HttpError(500, "Impossible de vérifier le compte vendeur.");
  }
  if (!data?.id) {
    throw new HttpError(403, "Un compte vendeur est requis pour cette action.");
  }
  if (data.is_banned === true) {
    throw new HttpError(403, "Ce compte vendeur est suspendu.");
  }

  return { user, sellerId: data.id as string };
}

/**
 * Contexte livreur : l'utilisateur est authentifié ET possède une fiche livreur.
 * L'identifiant du livreur provient TOUJOURS de la base, jamais de la requête.
 */
export async function requireDriver(request: Request): Promise<DriverRequestContext> {
  const user = await requireUser(request);
  const supabase = createServiceClient();

  const { data, error } = await supabase
    .from("delivery_drivers")
    .select("id, status, level, is_available, active_deliveries, country_code, verification_level")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    throw new HttpError(500, "Impossible de vérifier le compte livreur.");
  }
  if (!data?.id) {
    throw new HttpError(404, "Aucune candidature livreur n'existe pour ce compte.");
  }

  return {
    user,
    driverId: data.id as string,
    status: String(data.status),
    level: Number(data.level ?? 1),
    isAvailable: data.is_available === true,
  };
}

/** Contexte administrateur : identité + niveau effectif (source : table admins). */
export interface AdminRequestContext {
  user: AuthenticatedUser;
  level: AdminLevel;
  permissions: string[];
  /** true = peut nommer / révoquer d'autres administrateurs. */
  canManageAdmins: boolean;
}

/**
 * Contexte administrateur, lu dans `public.admins` (source de vérité).
 * Une ligne active est requise, y compris pour les anciens comptes.
 */
export async function getAdminContext(request: Request): Promise<AdminRequestContext | null> {
  const user = await getRequestUser(request);
  if (!user) return null;

  const supabase = createServiceClient();

  const { data: adminRow, error: adminError } = await supabase
    .from("admins")
    .select("level, permissions, is_active")
    .eq("user_id", user.id)
    .maybeSingle();

  if (adminError || (adminRow && adminRow.is_active !== true)) return null;
  if (adminRow && adminRow.is_active === true) {
    const level = isAdminLevel(adminRow.level) ? adminRow.level : ADMIN_LEVELS.SUPPORT;
    const extra = Array.isArray(adminRow.permissions)
      ? (adminRow.permissions as unknown[]).filter((v): v is string => typeof v === "string")
      : [];
    const permissions = resolveAdminPermissions(level, extra);

    return {
      user,
      level,
      permissions,
      canManageAdmins: permissions.includes("admins.manage"),
    };
  }

  return null;
}

/** L'utilisateur authentifié est-il administrateur IBXpress ? (sans exception) */
export async function isAdminUser(request: Request): Promise<boolean> {
  return (await getAdminContext(request)) !== null;
}

/** Administrateur IBXpress ou erreur 403. */
export async function requireAdmin(request: Request): Promise<AuthenticatedUser> {
  const user = await requireUser(request);
  if (!(await isAdminUser(request))) {
    throw new HttpError(403, "Accès réservé à l'administration IBXpress.");
  }
  return user;
}

/** Les justificatifs privés exigent une habilitation active, même pour les anciens comptes. */
export async function requireDriverReviewer(request: Request): Promise<AuthenticatedUser> {
  return requireActivePermission(request, "drivers.review");
}

export async function requireActivePermission(request: Request, permission: string): Promise<AuthenticatedUser> {
  const user = await requireUser(request);
  const { data, error } = await createServiceClient().from("admins")
    .select("level, permissions").eq("user_id", user.id).eq("is_active", true).maybeSingle();
  if (error || !data || !isAdminLevel(data.level) ||
    !(data.level === "owner" || resolveAdminPermissions(data.level, data.permissions ?? []).includes(permission))) {
    throw new HttpError(403, "Habilitation administrative active requise.");
  }
  return user;
}

/**
 * Administrateur autorisé à gérer l'équipe d'administration (§30).
 * Exige la permission `admins.manage` (niveaux owner / admin).
 */
export async function requireAdminManager(request: Request): Promise<AdminRequestContext> {
  const context = await getAdminContext(request);
  if (!context) {
    throw new HttpError(403, "Accès réservé à l'administration IBXpress.");
  }
  if (!context.canManageAdmins) {
    throw new HttpError(
      403,
      "Votre niveau d'accès ne permet pas de nommer ou de révoquer un administrateur.",
    );
  }
  return context;
}
