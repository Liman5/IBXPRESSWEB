"use client";

/**
 * IBXpress – Actions du vendeur sur une commande (client web).
 *
 * Aujourd'hui : l'annulation. Le serveur décide (vendeur concerné ou admin), le
 * stock est rendu par la fonction SQL `cancel_order` (migration 54), et une
 * trace est ajoutée dans la conversation liée. Le navigateur ne fait que
 * demander l'action — il ne modifie jamais un statut lui-même.
 */

import { getAccessToken } from "../delivery/clientApi";

export async function cancelSellerOrder(orderId, reason = null) {
  const token = await getAccessToken();
  if (!token) {
    return { ok: false, error: "Connectez-vous pour annuler une commande." };
  }

  try {
    const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ reason }),
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.ok !== true) {
      return {
        ok: false,
        error:
          (typeof payload?.error === "string" && payload.error) ||
          `Annulation impossible (${response.status}).`,
      };
    }

    return { ok: true, data: payload.data ?? null };
  } catch {
    return { ok: false, error: "Serveur injoignable : la commande n'a pas été annulée." };
  }
}
