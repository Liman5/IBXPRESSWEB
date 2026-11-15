/**
 * IBXpress – Notifications : réglages par catégorie (E11). SERVEUR uniquement.
 *
 * Lecture TOLÉRANTE : si la migration 106 n'est pas exécutée, on renvoie les
 * valeurs par défaut du code (`available: false`) — l'interface affiche alors un
 * encart, jamais une erreur 500.
 *
 * Écriture réservée au service role (les routes appellent `requireAdmin`).
 */

import { HttpError } from "../http";
import type { ServiceClient } from "../delivery/missionService";
import {
  listCategorySettings,
  resolveCategorySetting,
  validateCategoryPatch,
  type CategoryChannelSetting,
  type CategorySettingsMap,
} from "./categorySettings";
import type { NotificationCategory } from "./catalog";

type DbRow = Record<string, unknown>;

function isMissingTable(message: string | undefined): boolean {
  return Boolean(message && /notification_category_settings|does not exist|schema cache/i.test(message));
}

export interface CategorySettingsView {
  categories: ReturnType<typeof listCategorySettings>;
  available: boolean;
}

/** Réglages effectifs (défauts + surcharges enregistrées). */
export async function loadCategorySettings(supabase: ServiceClient): Promise<CategorySettingsView> {
  const { data, error } = await supabase
    .from("notification_category_settings")
    .select("category, in_app, push, email");

  if (error) {
    if (isMissingTable(error.message)) {
      return { categories: listCategorySettings(null), available: false };
    }
    throw new HttpError(500, `Réglages illisibles : ${error.message}`);
  }

  const overrides: CategorySettingsMap = {};
  for (const row of (data ?? []) as DbRow[]) {
    const category = String(row.category ?? "") as NotificationCategory;
    overrides[category] = {
      in_app: row.in_app !== false,
      push: row.push !== false,
      email: row.email === true,
    };
  }

  return { categories: listCategorySettings(overrides), available: true };
}

/**
 * Carte compacte utilisée par le moteur de planification : une seule requête par
 * envoi, jamais par destinataire.
 */
export async function loadCategoryGate(supabase: ServiceClient): Promise<CategorySettingsMap> {
  const { data, error } = await supabase
    .from("notification_category_settings")
    .select("category, in_app, push, email");

  if (error) return {};

  const overrides: CategorySettingsMap = {};
  for (const row of (data ?? []) as DbRow[]) {
    const category = String(row.category ?? "") as NotificationCategory;
    overrides[category] = {
      in_app: row.in_app !== false,
      push: row.push !== false,
      email: row.email === true,
    };
  }
  return overrides;
}

export interface CategoryUpdateResult {
  category: NotificationCategory;
  setting: CategoryChannelSetting;
}

/** Enregistre un réglage (validation faite par le module PUR). */
export async function saveCategorySetting(
  supabase: ServiceClient,
  params: {
    category: string;
    patch: Record<string, unknown>;
    adminId: string;
  },
): Promise<CategoryUpdateResult> {
  const category = params.category as NotificationCategory;

  /* L'état courant inclut les défauts : on ne peut pas « oublier » un canal. */
  const current = resolveCategorySetting(category, await loadCategoryGate(supabase));
  const validation = validateCategoryPatch(category, params.patch, current);
  if (!validation.ok || !validation.value) {
    throw new HttpError(400, "Réglage refusé.", validation.errors);
  }

  const { data, error } = await supabase
    .from("notification_category_settings")
    .upsert(
      {
        category,
        in_app: validation.value.in_app,
        push: validation.value.push,
        email: validation.value.email,
        updated_by: params.adminId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "category" },
    )
    .select("category, in_app, push, email")
    .maybeSingle();

  if (error) {
    if (isMissingTable(error.message)) {
      throw new HttpError(
        503,
        "Réglages non enregistrables : exécutez prisma/sql/106_notification_category_settings.sql.",
      );
    }
    throw new HttpError(500, `Réglage non enregistré : ${error.message}`);
  }

  const row = (data ?? {}) as DbRow;
  return {
    category,
    setting: {
      in_app: row.in_app !== false,
      push: row.push !== false,
      email: row.email === true,
    },
  };
}
