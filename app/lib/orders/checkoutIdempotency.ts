/**
 * IBXpress – CHECKOUT : IDEMPOTENCE (une opération = une seule commande).
 *
 * La garantie repose sur la BASE (contrainte unique compte + clé), pas sur une
 * variable mémoire : elle tient donc après un redémarrage et avec plusieurs
 * instances serveur. Le contenu est empreinté pour refuser un rejeu incohérent.
 */

import { createHash } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { HttpError } from "../http";

/** Empreinte stable du contenu (clés triées) : détecte les rejeux incohérents. */
export function fingerprint(payload: unknown): string {
  const canonical = JSON.stringify(payload ?? null, (key, value) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return Object.keys(value as Record<string, unknown>)
        .sort()
        .reduce<Record<string, unknown>>((accumulator, property) => {
          accumulator[property] = (value as Record<string, unknown>)[property];
          return accumulator;
        }, {});
    }
    return value;
  });

  return createHash("sha256").update(canonical).digest("hex");
}

export type ClaimResult =
  | { state: "new" }
  | { state: "replay"; result: unknown }
  | { state: "conflict" }
  | { state: "in_progress" };

/**
 * Réserve l'opération.
 *  * `new`        → c'est la première fois : le serveur exécute le checkout ;
 *  * `replay`     → opération déjà TERMINÉE : on renvoie le résultat mémorisé ;
 *  * `in_progress`→ une autre requête identique est en cours (concurrence) ;
 *  * `conflict`  → même clé, contenu différent : refus explicite.
 */
export async function claimOperation(
  supabase: SupabaseClient,
  userId: string,
  key: string,
  payloadHash: string,
): Promise<ClaimResult> {
  const { error } = await supabase.from("checkout_operations").insert({
    user_id: userId,
    idempotency_key: key,
    payload_hash: payloadHash,
    status: "pending",
  });

  if (!error) return { state: "new" };

  if (error.code === "42P01" || error.code === "PGRST205") {
    /* Table absente : on refuse plutôt que de risquer une commande en double. */
    throw new HttpError(
      503,
      "La protection anti-double commande n'est pas encore activée sur ce serveur (migration 130).",
      { code: "idempotency_not_installed" },
    );
  }

  if (error.code !== "23505") {
    throw new HttpError(500, "Réservation de l'opération de paiement impossible.");
  }

  const { data } = await supabase
    .from("checkout_operations")
    .select("payload_hash, status, result")
    .eq("user_id", userId)
    .eq("idempotency_key", key)
    .maybeSingle();

  const row = data as { payload_hash?: string; status?: string; result?: unknown } | null;
  if (!row) throw new HttpError(500, "Opération de paiement introuvable.");

  if (String(row.payload_hash ?? "") !== payloadHash) return { state: "conflict" };
  if (row.status === "completed") return { state: "replay", result: row.result };
  if (row.status === "pending") return { state: "in_progress" };

  /* Échec précédent : la reprise est autorisée (même clé, même contenu). */
  const { error: retryError } = await supabase
    .from("checkout_operations")
    .update({ status: "pending", updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("idempotency_key", key)
    .eq("status", "failed");

  if (retryError) throw new HttpError(500, "Reprise de l'opération impossible.");
  return { state: "new" };
}

/** Mémorise le résultat exact à renvoyer lors d'un rejeu. */
export async function completeOperation(
  supabase: SupabaseClient,
  userId: string,
  key: string,
  result: unknown,
): Promise<void> {
  await supabase
    .from("checkout_operations")
    .update({ status: "completed", result: result ?? null, updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("idempotency_key", key);
}

/** Marque l'opération comme échouée : une reprise sûre reste possible. */
export async function failOperation(
  supabase: SupabaseClient,
  userId: string,
  key: string,
): Promise<void> {
  await supabase
    .from("checkout_operations")
    .update({ status: "failed", updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("idempotency_key", key);
}
