/**
 * IBXpress – Contrôles d'accès du portefeuille (SERVEUR).
 *
 * Un portefeuille VENDEUR n'est pas ouvert à tout le monde : il faut un compte
 * vendeur approuvé et non banni. Sans ce contrôle, n'importe quel compte pourrait
 * se créer un portefeuille vendeur et y déplacer des fonds.
 */

import type { ServiceClient } from "./walletService";

export interface GuardResult {
  ok: boolean;
  message: string;
}

export async function ensureSellerAllowed(
  supabase: ServiceClient,
  userId: string,
): Promise<GuardResult> {
  const { data, error } = await supabase
    .from("seller_profiles")
    .select("application_status, is_banned")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    return { ok: false, message: "Impossible de vérifier votre statut de vendeur." };
  }

  if (!data) {
    return { ok: false, message: "Le portefeuille vendeur nécessite un compte vendeur." };
  }

  if (data.application_status !== "approved") {
    return {
      ok: false,
      message: "Votre dossier vendeur doit être approuvé avant d'utiliser le portefeuille vendeur.",
    };
  }

  if (data.is_banned === true) {
    return { ok: false, message: "Ce compte vendeur est suspendu." };
  }

  return { ok: true, message: "" };
}

/** Vérifie qu'un portefeuille appartient bien à l'utilisateur du jeton. */
export async function ensureWalletOwnership(
  supabase: ServiceClient,
  walletId: string,
  userId: string,
): Promise<GuardResult> {
  const { data, error } = await supabase
    .from("wallets")
    .select("owner_id")
    .eq("id", walletId)
    .maybeSingle();

  if (error || !data) {
    return { ok: false, message: "Portefeuille introuvable." };
  }

  if (String(data.owner_id) !== userId) {
    // Autorisation par objet : connaître l'identifiant ne donne aucun droit.
    return { ok: false, message: "Ce portefeuille ne vous appartient pas." };
  }

  return { ok: true, message: "" };
}
