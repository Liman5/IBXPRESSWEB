/**
 * IBXpress – Notifications : préférences par catégorie (P3, écran profil).
 *
 * Ce que l'utilisateur peut régler LUI-MÊME :
 *   - recevoir ou non le PUSH d'une catégorie ;
 *   - garder ou non la notification dans la CLOCHE.
 *
 * Ce qu'il ne peut PAS couper : paiement et sécurité (verrouillés, en lecture).
 * La règle serveur est appliquée par `setCategoryPreference` : même en forçant
 * l'API, ces deux catégories restent actives.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import type { NotificationCategory } from "./catalog";
import {
  DEFAULT_QUIET_HOURS,
  normalizeHour,
  normalizeOffset,
  parseQuietHoursSettings,
  type QuietHoursSettings,
} from "./quietHours";

type ServiceClient = SupabaseClient;

export interface NotificationPreferenceRow {
  category: NotificationCategory;
  label: string;
  description: string;
  /** true = non modifiable (paiement, sécurité). */
  locked: boolean;
  /** Canal cloche dans l'application. */
  inAppEnabled: boolean;
  /** Notification push (nécessite l'application mobile). */
  pushEnabled: boolean;
  /** E-mail (rare : uniquement quand c'est réellement utile). */
  emailEnabled: boolean;
}

/** Catégories proposées dans le profil, avec un libellé clair. */
const CATEGORY_META: Array<{
  category: NotificationCategory;
  label: string;
  description: string;
  locked?: boolean;
}> = [
  {
    category: "commerce",
    label: "Commandes",
    description: "Confirmation, acceptation, expédition, livraison.",
  },
  {
    category: "delivery",
    label: "Livraison",
    description: "Livreur assigné, colis en route, incidents.",
  },
  {
    category: "payment",
    label: "Paiements et remboursements",
    description: "Toujours activé : vous devez être informé de chaque mouvement d'argent.",
    locked: true,
  },
  {
    category: "security",
    label: "Sécurité du compte",
    description: "Toujours activé : connexion inhabituelle, mot de passe modifié.",
    locked: true,
  },
  {
    category: "communication",
    label: "Messages",
    description: "Nouveau message d'un vendeur ou d'un acheteur.",
  },
  {
    category: "followed_sellers",
    label: "Vendeurs suivis",
    description: "Nouveaux produits et lives des boutiques que vous suivez.",
  },
  {
    category: "product_alerts",
    label: "Alertes produit",
    description: "Retour en stock et baisse de prix.",
  },
  {
    category: "promotions",
    label: "Promotions",
    description: "Offres et campagnes (limitées à 2 push par jour).",
  },
  {
    category: "recommendations",
    label: "Suggestions",
    description: "Sélection de produits choisis pour vous.",
  },
  {
    category: "account_kyc",
    label: "Vérification du compte",
    description: "Résultat de votre vérification d'identité.",
  },
  {
    category: "support",
    label: "Support",
    description: "Réponses du support à vos demandes.",
  },
  {
    category: "system",
    label: "Système",
    description: "Maintenance et annonces de la plateforme.",
  },
];

interface StoredPreference {
  category: string;
  in_app_enabled: boolean;
  push_enabled: boolean;
  email_enabled: boolean;
}

/**
 * Construit la liste affichée à partir des lignes en base.
 * PURE : les catégories protégées ressortent TOUJOURS actives, même si une
 * ligne en base prétend le contraire (protection contre une écriture forcée).
 */
export function buildPreferenceRows(
  storedRows: readonly StoredPreference[] = [],
): NotificationPreferenceRow[] {
  const stored = new Map<string, StoredPreference>();
  for (const row of storedRows) stored.set(String(row.category), row);

  return CATEGORY_META.map((meta) => {
    const current = stored.get(meta.category);
    return {
      category: meta.category,
      label: meta.label,
      description: meta.description,
      locked: meta.locked === true,
      inAppEnabled: meta.locked === true ? true : (current?.in_app_enabled ?? true),
      pushEnabled: meta.locked === true ? true : (current?.push_enabled ?? true),
      emailEnabled: meta.locked === true ? true : (current?.email_enabled ?? false),
    };
  });
}

/** Préférences complètes (les catégories non réglées prennent les valeurs par défaut). */
export async function loadNotificationPreferences(
  supabase: ServiceClient,
  userId: string,
): Promise<{ rows: NotificationPreferenceRow[]; available: boolean }> {
  const { data, error } = await supabase
    .from("notification_category_preferences")
    .select("category, in_app_enabled, push_enabled, email_enabled")
    .eq("user_id", userId);

  return {
    rows: buildPreferenceRows((data ?? []) as StoredPreference[]),
    available: !error,
  };
}

/* ────────────────── « Ne pas déranger » (plage de silence, P8) ───────────── */

interface StoredQuietHours {
  enabled: boolean;
  start_hour: number;
  end_hour: number;
  offset_minutes: number;
}

/** Convertit une ligne en base (ou son absence) en réglage utilisable. */
export function toQuietHoursSettings(row: StoredQuietHours | null | undefined): QuietHoursSettings {
  if (!row) return { ...DEFAULT_QUIET_HOURS };
  return {
    enabled: row.enabled !== false,
    startHour: normalizeHour(row.start_hour, DEFAULT_QUIET_HOURS.startHour),
    endHour: normalizeHour(row.end_hour, DEFAULT_QUIET_HOURS.endHour),
    offsetMinutes: normalizeOffset(row.offset_minutes),
  };
}

/**
 * Réglages « Ne pas déranger » des destinataires (une seule requête).
 * Tolérant : si la migration 101 n'est pas passée, la plage par défaut
 * (21 h – 8 h) s'applique et aucun push de nuit n'est envoyé.
 */
export async function loadQuietHoursSettings(
  supabase: ServiceClient,
  userIds: readonly string[],
): Promise<Map<string, QuietHoursSettings>> {
  const map = new Map<string, QuietHoursSettings>();
  if (userIds.length === 0) return map;

  const { data, error } = await supabase
    .from("notification_quiet_hours")
    .select("user_id, enabled, start_hour, end_hour, offset_minutes")
    .in("user_id", userIds as string[]);

  if (error) return map; // table absente : repli sur la plage par défaut

  for (const row of (data ?? []) as Array<StoredQuietHours & { user_id: string }>) {
    map.set(String(row.user_id), toQuietHoursSettings(row));
  }
  return map;
}

/** Comptes utilisateurs pour lesquels la plage a été explicitement enregistrée. */
export async function loadQuietHoursSettingsForUser(
  supabase: ServiceClient,
  userId: string,
): Promise<{ settings: QuietHoursSettings; available: boolean }> {
  const { data, error } = await supabase
    .from("notification_quiet_hours")
    .select("enabled, start_hour, end_hour, offset_minutes")
    .eq("user_id", userId)
    .maybeSingle();

  return {
    settings: toQuietHoursSettings((data ?? null) as StoredQuietHours | null),
    available: !error,
  };
}

/** Enregistre la plage de silence (refus explicite si le réglage est invalide). */
export async function saveQuietHoursSettings(
  supabase: ServiceClient,
  input: { userId: string; settings: unknown },
): Promise<{ saved: boolean; settings: QuietHoursSettings; reason?: string }> {
  const parsed = parseQuietHoursSettings(input.settings);
  if (!parsed.ok) {
    return { saved: false, settings: parsed.value, reason: parsed.reason };
  }

  const { error } = await supabase.from("notification_quiet_hours").upsert(
    {
      user_id: input.userId,
      enabled: parsed.value.enabled,
      start_hour: parsed.value.startHour,
      end_hour: parsed.value.endHour,
      offset_minutes: parsed.value.offsetMinutes,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" },
  );

  if (error) {
    return {
      saved: false,
      settings: parsed.value,
      reason: "Enregistrement impossible pour le moment.",
    };
  }
  return { saved: true, settings: parsed.value };
}

