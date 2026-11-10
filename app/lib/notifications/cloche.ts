/**
 * IBXpress – Notifications : LA CLOCHE (serveur, P3).
 *
 * Lecture paginée (curseur), filtre par catégorie, compteur de non-lus,
 * « tout marquer comme lu » et suppression LOGIQUE (jamais destructive).
 *
 * Un événement critique ne peut pas être supprimé par l'utilisateur : il est
 * seulement masqué (`deleted_at`), et la purge physique attend 30 jours.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { canUserDisableChannel } from "./guards";
import type { NotificationCategory } from "./catalog";

type ServiceClient = SupabaseClient;

export const CLOCHE_PAGE_SIZE = 20;
export const CLOCHE_MAX_PAGE_SIZE = 50;

/** Catégories acceptées par le filtre de la cloche. */
export const CLOCHE_CATEGORIES: readonly NotificationCategory[] = [
  "commerce",
  "delivery",
  "payment",
  "communication",
  "followed_sellers",
  "product_alerts",
  "recommendations",
  "promotions",
  "security",
  "account_kyc",
  "system",
  "support",
];

export interface ClocheItem {
  id: string;
  eventKey: string;
  category: string | null;
  title: string;
  body: string;
  imageUrl: string | null;
  deepLink: string | null;
  isRead: boolean;
  priority: string | null;
  createdAt: string;
  expireAt: string | null;
  /**
   * true = notification de félicitations (boutique approuvée…).
   * L'interface peut alors déclencher son animation de confettis.
   */
  celebrate: boolean;
}

export interface ClochePage {
  items: ClocheItem[];
  nextCursor: string | null;
  unread: number;
}

/** Curseur opaque `created_at|id` (stable même à la même seconde). */
export function encodeCursor(createdAt: string, id: string): string {
  const stamp = Date.parse(createdAt);
  const safeStamp = Number.isFinite(stamp) ? new Date(stamp).toISOString() : createdAt;
  return `${safeStamp}|${id}`;
}

/** @returns `{ createdAt, id }` ou `null` si le curseur est invalide. */
export function decodeCursor(
  cursor: string | null | undefined,
): { createdAt: string; id: string } | null {
  if (!cursor) return null;
  const [createdAt, id] = cursor.split("|");
  if (!createdAt || !id) return null;
  const stamp = Date.parse(createdAt);
  if (!Number.isFinite(stamp)) return null;
  return { createdAt: new Date(stamp).toISOString(), id };
}

/** Taille de page bornée (jamais 1 000 lignes par erreur). */
export function clampLimit(limit: unknown, fallback = CLOCHE_PAGE_SIZE): number {
  const value = Number(limit);
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(Math.max(Math.trunc(value), 1), CLOCHE_MAX_PAGE_SIZE);
}

/** Filtre de catégorie validé (une valeur inconnue est ignorée). */
export function normalizeCategory(value: unknown): NotificationCategory | null {
  if (typeof value !== "string") return null;
  const probe = value.trim().toLowerCase();
  return (CLOCHE_CATEGORIES as readonly string[]).includes(probe)
    ? (probe as NotificationCategory)
    : null;
}

function mapRow(row: Record<string, unknown>): ClocheItem {
  const payload =
    row.payload && typeof row.payload === "object"
      ? (row.payload as Record<string, unknown>)
      : null;
  const params =
    payload?.params && typeof payload.params === "object"
      ? (payload.params as Record<string, unknown>)
      : null;

  return {
    id: String(row.id),
    eventKey: String(row.event_key ?? row.notification_type ?? ""),
    category: (row.category as string | null) ?? null,
    title: String(row.title ?? ""),
    body: String(row.body ?? ""),
    imageUrl: (row.image_url as string | null) ?? null,
    deepLink: (row.deep_link as string | null) ?? null,
    isRead: Boolean(row.read_at),
    priority: (row.priority as string | null) ?? null,
    createdAt: String(row.created_at ?? ""),
    expireAt: (row.expire_at as string | null) ?? null,
    celebrate: payload?.celebrate === true || params?.celebrate === true,
  };
}

/**
 * Expression PostgREST du curseur STABLE `(created_at, id)`.
 *
 * POURQUOI CE N'EST PAS QU'UN DÉTAIL : avec un curseur sur `created_at` seul,
 * deux notifications créées dans la même milliseconde (un envoi groupé écrit
 * plusieurs lignes d'affilée) pouvaient être **sautées** entre deux pages.
 * L'ordre étant `created_at DESC, id DESC`, le filtre doit reproduire exactement
 * cet ordre :
 *
 *     created_at < curseur.createdAt
 *        OU (created_at = curseur.createdAt ET id < curseur.id)
 *
 * @returns l'expression à passer à `.or(...)`, ou `null` si le curseur n'est pas
 *          sûr (on retombe alors sur un filtre simple, jamais sur une erreur).
 */
export function cursorFilterExpression(cursor: { createdAt: string; id: string }): string | null {
  const at = String(cursor.createdAt ?? "").trim();
  const id = String(cursor.id ?? "").trim();

  /* Validation stricte : ces deux valeurs viennent d'un curseur opaque, mais on
     ne les injecte JAMAIS sans contrôle dans une expression PostgREST. */
  if (!/^\d{4}-\d{2}-\d{2}T[0-9:.]+Z?$/.test(at)) return null;
  if (!/^[0-9a-fA-F-]{8,64}$/.test(id)) return null;

  return `created_at.lt.${at},and(created_at.eq.${at},id.lt.${id})`;
}

/** Une page de cloche (in-app uniquement, non supprimées). */
export async function listCloche(
  supabase: ServiceClient,
  userId: string,
  options: { category?: string | null; limit?: number; cursor?: string | null } = {},
): Promise<ClochePage> {
  const limit = clampLimit(options.limit);
  const category = normalizeCategory(options.category);
  const cursor = decodeCursor(options.cursor);

  let query = supabase
    .from("notifications")
    .select(
      "id, event_key, notification_type, category, title, body, image_url, deep_link, read_at, priority, created_at, expire_at, payload",
    )
    .eq("user_id", userId)
    .eq("channel", "in_app")
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (category) query = query.eq("category", category);
  if (cursor) {
    /*
     * Curseur STABLE `(created_at, id)` : aucune notification ne peut être
     * sautée ni dupliquée quand plusieurs lignes partagent le même horodatage.
     */
    const filter = cursorFilterExpression(cursor);
    query = filter ? query.or(filter) : query.lt("created_at", cursor.createdAt);
  }

  const { data, error } = await query;

  /* Base sans migration 99 : colonnes historiques seulement. */
  if (error) {
    const fallback = await supabase
      .from("notifications")
      .select("id, notification_type, title, body, read_at, created_at")
      .eq("user_id", userId)
      .eq("channel", "in_app")
      .order("created_at", { ascending: false })
      .limit(limit + 1);

    if (fallback.error) return { items: [], nextCursor: null, unread: 0 };

    const raw = (fallback.data ?? []) as Array<Record<string, unknown>>;
    const page = raw.slice(0, limit).map(mapRow);
    return {
      items: page,
      nextCursor:
        raw.length > limit && page.length > 0
          ? encodeCursor(page[page.length - 1].createdAt, page[page.length - 1].id)
          : null,
      unread: page.filter((item) => !item.isRead).length,
    };
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const items = rows.slice(0, limit).map(mapRow);
  const nextCursor =
    rows.length > limit && items.length > 0
      ? encodeCursor(items[items.length - 1].createdAt, items[items.length - 1].id)
      : null;

  return { items, nextCursor, unread: await countUnread(supabase, userId) };
}

/** Nombre de notifications non lues (in-app). */
export async function countUnread(supabase: ServiceClient, userId: string): Promise<number> {
  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("channel", "in_app")
    .is("read_at", null);

  if (error) return 0;
  return count ?? 0;
}

/** Marque tout comme lu (une seule requête). */
export async function markAllRead(supabase: ServiceClient, userId: string): Promise<number> {
  const { data, error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("channel", "in_app")
    .is("read_at", null)
    .select("id");

  if (error) return 0;
  return (data ?? []).length;
}


/**
 * Suppression LOGIQUE. Un événement critique est masqué mais reste en base
 * (il peut être requis en cas de litige).
 */
export async function softDeleteCloche(
  supabase: ServiceClient,
  userId: string,
  ids: readonly string[],
): Promise<{ deleted: number; locked: number }> {
  const wanted = [...new Set(ids)].slice(0, 100);
  if (wanted.length === 0) return { deleted: 0, locked: 0 };

  const { data, error } = await supabase
    .from("notifications")
    .select("id, priority, level")
    .eq("user_id", userId)
    .in("id", wanted);

  if (error) return { deleted: 0, locked: 0 };

  const rows = (data ?? []) as Array<{ id: string; priority: string | null; level: string | null }>;
  const isCritical = (row: { priority: string | null; level: string | null }): boolean =>
    String(row.priority ?? "").toLowerCase() === "critical" || row.level === "critical";

  const lockedIds = rows.filter(isCritical).map((row) => row.id);
  const deletableIds = rows.filter((row) => !isCritical(row)).map((row) => row.id);

  let deleted = 0;
  if (deletableIds.length > 0) {
    const { data: updated, error: updateError } = await supabase
      .from("notifications")
      .update({ deleted_at: new Date().toISOString() })
      .eq("user_id", userId)
      .in("id", deletableIds)
      .select("id");

    if (!updateError) deleted = (updated ?? []).length;
  }

  /* Critique : masquée uniquement (marquée lue), jamais supprimée. */
  if (lockedIds.length > 0) {
    await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("user_id", userId)
      .in("id", lockedIds);
  }

  return { deleted, locked: lockedIds.length };
}

/** Enregistre une préférence par catégorie (refusée pour le critique). */
export async function setCategoryPreference(
  supabase: ServiceClient,
  input: {
    userId: string;
    category: string;
    channel: "in_app" | "push" | "email";
    enabled: boolean;
  },
): Promise<{ saved: boolean; reason?: string }> {
  const category = normalizeCategory(input.category);
  if (!category) return { saved: false, reason: "Catégorie inconnue." };

  if (category === "payment" || category === "security") {
    return {
      saved: false,
      reason: "Les notifications de paiement et de sécurité ne peuvent pas être désactivées.",
    };
  }
  if (!canUserDisableChannel("marketing", input.channel)) {
    return { saved: false, reason: "Canal non modifiable." };
  }

  const column =
    input.channel === "in_app"
      ? "in_app_enabled"
      : input.channel === "push"
        ? "push_enabled"
        : "email_enabled";

  const { error } = await supabase.from("notification_category_preferences").upsert(
    {
      user_id: input.userId,
      category,
      [column]: input.enabled,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,category" },
  );

  if (error) return { saved: false, reason: "Enregistrement impossible pour le moment." };
  return { saved: true };
}

