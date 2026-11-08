/**
 * IBXpress – Notifications : accusés de remise Expo (push receipts).
 *
 * ÉTATS À NE PAS CONFONDRE (vérifié dans la doc Expo) :
 *   1. ticket `ok`      = Expo a ACCEPTÉ le message pour l'appareil ;
 *   2. receipt `ok`     = Expo a bien REMIS le message à FCM/APNs ;
 *   3. affichage        = décidé par Google/Apple — **jamais** prouvé par nous.
 *
 * Ce module ne vérifie que l'étape 2, et seulement quand on a une occasion de le
 * faire (Vercel Hobby : pas de cron fréquent). Le résultat est écrit dans
 * `notifications.payload.receipt` — aucune migration nécessaire.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

type ServiceClient = SupabaseClient;

const RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";

/** Délai minimal avant de demander un accusé (Expo a besoin de quelques instants). */
export const RECEIPT_MIN_AGE_MS = 2 * 60_000;

export interface ReceiptOutcome {
  checked: number;
  delivered: number;
  failed: number;
}

/**
 * Interroge Expo pour les envois récents et enregistre l'accusé.
 * Best-effort : ne lève jamais, ne bloque jamais l'appelant.
 */
export async function pollReceipts(
  supabase: ServiceClient,
  options: { limit?: number; now?: Date } = {},
): Promise<ReceiptOutcome> {
  const now = options.now ?? new Date();
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 10), 1), 50);
  const outcome: ReceiptOutcome = { checked: 0, delivered: 0, failed: 0 };

  try {
    const { data, error } = await supabase
      .from("notifications")
      .select("id, provider_reference, payload, sent_at")
      .eq("channel", "push")
      .eq("status", "sent")
      .not("provider_reference", "is", null)
      .order("sent_at", { ascending: false })
      .limit(limit);

    if (error) return outcome;

    const rows = ((data ?? []) as Array<{
      id: string;
      provider_reference: string;
      payload: Record<string, unknown> | null;
      sent_at: string | null;
    }>).filter((row) => {
      const payload = row.payload ?? {};
      if (payload.receipt) return false;
      const sentAt = Date.parse(row.sent_at ?? "");
      return Number.isFinite(sentAt) && now.getTime() - sentAt >= RECEIPT_MIN_AGE_MS;
    });

    if (rows.length === 0) return outcome;

    const response = await fetch(RECEIPTS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ ids: rows.map((row) => row.provider_reference) }),
    });

    if (!response.ok) return outcome;

    const body = (await response.json()) as {
      data?: Record<string, { status?: string; message?: string; details?: { error?: string } }>;
    };
    const receipts = body.data ?? {};

    for (const row of rows) {
      const receipt = receipts[row.provider_reference];
      if (!receipt) continue;

      const delivered = receipt.status === "ok";
      const detail =
        receipt.details?.error ??
        receipt.message ??
        (delivered ? null : "accusé en erreur");

      const payload = {
        ...(row.payload ?? {}),
        receipt: {
          status: delivered ? "ok" : "error",
          error: detail,
          checkedAt: now.toISOString(),
        },
      };

      await supabase
        .from("notifications")
        .update({
          payload,
          failure_reason: delivered ? null : detail,
        })
        .eq("id", row.id);

      outcome.checked += 1;
      if (delivered) outcome.delivered += 1;
      else outcome.failed += 1;
    }
  } catch {
    /* Aucun impact : l'état 4 reste simplement inconnu. */
  }

  return outcome;
}
