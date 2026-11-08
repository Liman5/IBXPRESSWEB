/**
 * IBXpress – Tâche planifiée de maintenance des notifications (P7).
 *
 * POST /api/cron/notifications-purge   (ou GET pour les planificateurs simples)
 * En-tête : Authorization: Bearer <CRON_SECRET>  (ou x-cron-secret)
 *
 * Actions, toutes IDEMPOTENTES et PAR LOTS :
 *   1. `notifications_purge_expired` : supprime les notifications expirées
 *      (plancher de 365 jours conservé pour les critiques) ;
 *   2. `chat_archive_inactive` : archive (jamais supprime) les conversations
 *      ordinaires inactives ; les fils de commande sont épargnés ;
 *   3. purge des lignes d'outbox déjà envoyées (plus de 30 jours).
 *
 * Sécurité : sans `CRON_SECRET` configuré, la route refuse tout (503).
 * Aucune donnée personnelle n'est renvoyée, uniquement des compteurs.
 */

import { jsonError, jsonOk } from "../../../lib/http";
import { createServiceClient } from "../../../lib/supabaseServer";
import { expireStale } from "../../../lib/notifications/outbox";

export const dynamic = "force-dynamic";

function readSecret(): string {
  return (process.env.CRON_SECRET ?? "").trim();
}

function isAuthorized(request: Request): boolean {
  const secret = readSecret();
  if (secret.length === 0) return false;

  const header = request.headers.get("authorization") ?? "";
  const bearer = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  const direct = request.headers.get("x-cron-secret") ?? "";

  return bearer === secret || direct === secret;
}

async function run(): Promise<Response> {
  const secret = readSecret();
  if (secret.length === 0) {
    return jsonError(
      503,
      "Tâche de purge désactivée : définissez CRON_SECRET côté serveur pour l'activer.",
    );
  }

  const supabase = createServiceClient();
  const report: Record<string, number | string> = {};

  /* 1. Notifications expirées (par lots de 5 000). */
  try {
    const { data, error } = await supabase.rpc("notifications_purge_expired", { p_batch: 5000 });
    report.notificationsPurged = error ? `erreur: ${error.message}` : Number(data ?? 0);
  } catch (error) {
    report.notificationsPurged = error instanceof Error ? error.message : "erreur";
  }

  /* 2. Conversations inactives archivées (aucune suppression). */
  try {
    const { data, error } = await supabase.rpc("chat_archive_inactive", {
      p_days: 180,
      p_batch: 1000,
    });
    report.conversationsArchived = error ? `erreur: ${error.message}` : Number(data ?? 0);
  } catch (error) {
    report.conversationsArchived = error instanceof Error ? error.message : "erreur";
  }

  /* 3. Outbox : digests de rafale trop anciens → clos AVEC MOTIF (jamais perdus). */
  try {
    const expired = await expireStale(supabase);
    report.digestsExpired = expired;
  } catch (error) {
    report.digestsExpired = error instanceof Error ? error.message : "erreur";
  }

  /* 4. Outbox : lignes envoyées depuis plus de 30 jours. */
  try {
    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const { data, error } = await supabase
      .from("notification_outbox")
      .delete()
      .eq("status", "sent")
      .lt("updated_at", cutoff)
      .select("id");

    report.outboxPurged = error ? `erreur: ${error.message}` : (data ?? []).length;
  } catch (error) {
    report.outboxPurged = error instanceof Error ? error.message : "erreur";
  }

  return jsonOk({ ok: true, ranAt: new Date().toISOString(), ...report });
}

export async function POST(request: Request): Promise<Response> {
  if (!isAuthorized(request)) return jsonError(401, "Tâche non autorisée.");
  return run();
}

export async function GET(request: Request): Promise<Response> {
  if (!isAuthorized(request)) return jsonError(401, "Tâche non autorisée.");
  return run();
}
