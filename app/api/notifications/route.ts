/**
 * IBXpress – Notifications (§35, §34).
 *
 * GET  : matérialise (depuis le journal) puis renvoie les notifications de
 *        l'utilisateur connecté + compteur non lues + état des canaux.
 * POST : { action: "mark_read", ids?: string[] }        → marque comme lues
 *        { action: "preference", channel, enabled }     → consentement par canal
 *
 * Le destinataire provient TOUJOURS de la session : aucun `userId` n'est accepté
 * depuis la requête (§33). Aucun envoi n'est simulé : un canal non configuré
 * reste `skipped` avec un motif lisible.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../lib/http";
import { createServiceClient, requireUser } from "../../lib/supabaseServer";
import {
  countUnread,
  listChannelPreferences,
  listNotifications,
  markNotificationsRead,
  materializeForUser,
  setChannelPreference,
} from "../../lib/delivery/notificationService";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();

    // Les notifications sont dérivées du journal immuable : la matérialisation
    // est idempotente, donc sans effet si elle a déjà été faite.
    await materializeForUser(supabase, user.id);

    const [notifications, unread, channels] = await Promise.all([
      listNotifications(supabase, user.id, { limit: 50 }),
      countUnread(supabase, user.id),
      listChannelPreferences(supabase, user.id),
    ]);

    return jsonOk({ notifications, unread, channels });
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

    if (action === "mark_read") {
      const rawIds = Array.isArray(payload.ids) ? payload.ids : [];
      const ids = rawIds
        .filter((value): value is string => typeof value === "string" && UUID_RE.test(value))
        .slice(0, 200);

      const updated = await markNotificationsRead(supabase, user.id, ids.length > 0 ? ids : null);
      const unread = await countUnread(supabase, user.id);

      return jsonOk({ updated, unread });
    }

    if (action === "preference") {
      if (typeof payload.channel !== "string" || typeof payload.enabled !== "boolean") {
        return jsonError(400, "Précisez « channel » et « enabled ».");
      }

      const channels = await setChannelPreference(supabase, {
        userId: user.id,
        channel: payload.channel,
        enabled: payload.enabled,
      });

      return jsonOk({ channels });
    }

    return jsonError(400, "Action inconnue : utilisez « mark_read » ou « preference ».");
  } catch (error) {
    return handleApiError(error);
  }
}
