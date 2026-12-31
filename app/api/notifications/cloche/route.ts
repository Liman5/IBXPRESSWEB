/**
 * IBXpress – Cloche de notifications (P3).
 *
 * GET  /api/notifications/cloche?category=&limit=&cursor=
 *   → une page (20 par défaut, 50 max), filtre par catégorie, compteur non-lus.
 *
 * POST /api/notifications/cloche
 *   { action: "mark_all_read" }
 *   { action: "delete", ids: string[] }            → suppression LOGIQUE
 *   { action: "category_preference", category, channel, enabled }
 *
 * Le destinataire vient TOUJOURS de la session. Un événement critique
 * (paiement, sécurité) ne peut être ni supprimé ni désactivé : la réponse
 * l'indique explicitement (`locked`).
 */

import {
  getQueryParam,
  handleApiError,
  jsonError,
  jsonOk,
  readJsonBody,
} from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import {
  listCloche,
  markAllRead,
  setCategoryPreference,
  softDeleteCloche,
} from "../../../lib/notifications/cloche";
import { cancelDue } from "../../../lib/notifications/outbox";
import { pollReceipts } from "../../../lib/notifications/receipts";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();

    const page = await listCloche(supabase, user.id, {
      category: getQueryParam(request, "category"),
      cursor: getQueryParam(request, "cursor"),
      limit: Number(getQueryParam(request, "limit") ?? 0) || undefined,
    });

    /*
     * DÉCLENCHEUR : la personne ouvre la cloche.
     *
     * On PROFITE de l'occasion pour vérifier les accusés Expo en attente.
     * ⚠️ On n'annule PLUS les digests de chat ici : les messages ne figurent plus
     * dans la cloche (règle métier), donc ouvrir la cloche ne signifie pas avoir
     * lu la conversation. Les annuler supprimerait l'alerte légitime.
     */
    void pollReceipts(supabase, { limit: 10 });

    return jsonOk(page);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();
    const action = typeof payload.action === "string" ? payload.action : "";

    if (action === "mark_all_read") {
      const updated = await markAllRead(supabase, user.id);
      return jsonOk({ updated, unread: 0 });
    }

    if (action === "delete") {
      const rawIds = Array.isArray(payload.ids) ? payload.ids : [];
      const ids = rawIds.filter(
        (value): value is string => typeof value === "string" && UUID_RE.test(value),
      );

      const outcome = await softDeleteCloche(supabase, user.id, ids);
      return jsonOk({
        deleted: outcome.deleted,
        locked: outcome.locked,
        message:
          outcome.locked > 0
            ? "Certaines notifications (paiement, sécurité) ne peuvent pas être supprimées : elles restent archivées."
            : undefined,
      });
    }

    if (action === "category_preference") {
      if (typeof payload.category !== "string" || typeof payload.enabled !== "boolean") {
        return jsonError(400, "Précisez « category » et « enabled ».");
      }
      const channel =
        payload.channel === "in_app" || payload.channel === "email" ? payload.channel : "push";

      const outcome = await setCategoryPreference(supabase, {
        userId: user.id,
        category: payload.category,
        channel,
        enabled: payload.enabled,
      });

      if (!outcome.saved) return jsonError(409, outcome.reason ?? "Préférence refusée.");
      return jsonOk({ saved: true });
    }

    if (action === "ack_received"||action==="ack_opened") {
      const field=action==="ack_received"?"received_at":"opened_at";
      /*
       * ACCUSÉ DE RÉCEPTION envoyé par l'application mobile.
       *
       * C'est le SEUL état que seul l'appareil peut attester : Expo sait que le
       * message a été remis à FCM/APNs, jamais qu'il a été affiché. On enregistre
       * donc `payload.received_at` sur la ligne de cloche concernée, ce qui donne
       * une preuve vérifiable côté serveur (et non une supposition).
       */
      const rawIds = Array.isArray(payload.ids) ? payload.ids : [];
      const ids = rawIds
        .filter((value): value is string => typeof value === "string" && UUID_RE.test(value))
        .slice(0, 50);

      if (ids.length === 0) return jsonError(400, "Identifiants manquants.");

      const receivedAt = new Date().toISOString();
      let updated = 0;

      for (const id of ids) {
        const { data } = await supabase
          .from("notifications")
          .select("payload")
          .eq("id", id)
          .eq("user_id", user.id)
          .maybeSingle();

        if (!data) continue;

        const current = ((data as { payload?: Record<string, unknown> }).payload ?? {}) as Record<
          string,
          unknown
        >;
        if (current[field]) continue; // déjà accusé : idempotent

        const { error } = await supabase
          .from("notifications")
          .update({ payload: { ...current, [field]: receivedAt } })
          .eq("id", id)
          .eq("user_id", user.id);

        if (!error) updated += 1;
      }

      return jsonOk({ updated, receivedAt });
    }

    return jsonError(400, "Action inconnue.");
  } catch (error) {
    return handleApiError(error);
  }
}
