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
