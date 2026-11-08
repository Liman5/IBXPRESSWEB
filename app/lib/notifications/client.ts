/**
 * IBXpress – Notifications : accès client (web) aux règles d'administration.
 *
 * Même convention que `app/lib/live/client.ts` : un résultat discriminé
 * (`ok` + `reason`) plutôt qu'une exception, pour ne jamais casser l'écran.
 */

import { supabase } from "../supabaseClient";

export interface ApiResult<T> {
  ok: boolean;
  data?: T;
  reason?: string;
  status: number;
}

export interface AdminNotificationRule {
  eventKey: string;
  category: string;
  level: string;
  priority: string;
  channels: string[];
  retentionDays: number;
  isEnabled: boolean;
  locked: boolean;
  overridden: boolean;
  audiences: readonly string[];
  groupKey?: string;
  noImage: boolean;
}

async function headers(): Promise<Record<string, string> | null> {
  const base: Record<string, string> = { "Content-Type": "application/json" };
  if (!supabase) return base;

  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return null;

  return { ...base, Authorization: `Bearer ${token}` };
}

async function call<T>(
  path: string,
  init: { method: "GET" | "POST" | "PATCH"; body?: unknown },
): Promise<ApiResult<T>> {
  const authHeaders = await headers();
  if (!authHeaders) {
    return { ok: false, status: 401, reason: "Connectez-vous avec un compte administrateur." };
  }

  try {
    const response = await fetch(path, {
      method: init.method,
      headers: authHeaders,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });

    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;

    if (!response.ok) {
      const message =
        typeof payload.error === "string"
          ? payload.error
          : typeof payload.message === "string"
            ? payload.message
            : `Erreur ${response.status}`;
      return { ok: false, status: response.status, reason: message };
    }

    return { ok: true, status: response.status, data: payload as T };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      reason: error instanceof Error ? error.message : "Réseau indisponible.",
    };
  }
}

/** Liste des règles (+ `available: false` si la migration 99 manque). */
export function loadAdminNotificationRules(): Promise<
  ApiResult<{ rules: AdminNotificationRule[]; available: boolean; message?: string }>
> {
  return call("/api/admin/notifications/rules", { method: "GET" });
}

/** Modification d'une règle (refusée en 409 pour un événement critique). */
export function updateAdminNotificationRule(input: {
  eventKey: string;
  channels?: string[];
  retentionDays?: number;
  isEnabled?: boolean;
}): Promise<ApiResult<{ rule: AdminNotificationRule }>> {
  return call("/api/admin/notifications/rules", { method: "PATCH", body: input });
}

/* ─────────────── Préférences de l'utilisateur (profil, P3) ─────────────── */

export interface UserNotificationPreference {
  category: string;
  label: string;
  description: string;
  locked: boolean;
  inAppEnabled: boolean;
  pushEnabled: boolean;
  emailEnabled: boolean;
}

/** Plage de silence « Ne pas déranger » (P8). */
export interface QuietHoursView {
  enabled: boolean;
  startHour: number;
  endHour: number;
  offsetMinutes: number;
  /** Libellé prêt à afficher (« Silence de 21 h à 8 h »). */
  label: string;
}

/** Mes préférences par catégorie (celles que je peux désactiver). */
export function loadNotificationPreferences(): Promise<
  ApiResult<{
    categories: UserNotificationPreference[];
    available: boolean;
    quietHours?: QuietHoursView;
    quietHoursAvailable?: boolean;
    message?: string;
  }>
> {
  return call("/api/notifications/preferences", { method: "GET" });
}

/** Enregistre un choix (409 si la catégorie est protégée). */
export function saveNotificationPreference(input: {
  category: string;
  channel: "in_app" | "push" | "email";
  enabled: boolean;
}): Promise<ApiResult<{ saved: boolean; categories: UserNotificationPreference[] }>> {
  return call("/api/notifications/preferences", { method: "POST", body: input });
}

/** Enregistre la plage de silence (400 si les heures sont invalides). */
export function saveQuietHours(input: {
  enabled: boolean;
  startHour: number;
  endHour: number;
  offsetMinutes: number;
}): Promise<ApiResult<{ saved: boolean; quietHours: QuietHoursView }>> {
  return call("/api/notifications/preferences", {
    method: "POST",
    body: { quietHours: input },
  });
}

