/**
 * IBXpress – Administration : ACTIVITÉ RÉELLE DES NOTIFICATIONS.
 *
 * GET /api/admin/notifications/activity?limit=40
 *   → ce qui s'est VRAIMENT passé : derniers envois (cloche et push), statut de
 *     chaque push (`sent` / `failed` + motif), file de rattrapage (outbox) et
 *     jetons d'appareils actifs.
 *
 * POURQUOI CETTE ROUTE : l'onglet « Notifications » de l'administration
 * n'affichait que les RÈGLES. Les tables ajoutées par les migrations 99–101
 * (journal des envois, accusés de remise, file) existaient donc sans jamais
 * être visibles : impossible de savoir si une push était partie, acceptée ou
 * refusée par Google. Ce que renvoie cette route est lu dans la base, sans
 * valeur inventée.
 */

import { handleApiError, jsonOk } from "../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

const DEFAULT_LIMIT = 40;
const MAX_LIMIT = 100;

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();

    const url = new URL(request.url);
    const requested = Number(url.searchParams.get("limit"));
    const limit = Number.isFinite(requested)
      ? Math.min(Math.max(Math.trunc(requested), 1), MAX_LIMIT)
      : DEFAULT_LIMIT;

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const [recentResult, pushStats, inAppStats, tokens, outbox] = await Promise.all([
      supabase
        .from("notifications")
        .select(
          "id, user_id, event_key, notification_type, category, channel, status, title, failure_reason, provider_reference, read_at, created_at, payload",
        )
        .order("created_at", { ascending: false })
        .limit(limit),
      supabase
        .from("notifications")
        .select("id, status", { count: "exact" })
        .eq("channel", "push")
        .gte("created_at", since),
      supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("channel", "in_app")
        .gte("created_at", since),
      supabase.from("push_tokens").select("id, platform, is_active, last_seen_at"),
      supabase
        .from("notification_outbox")
        .select("id, user_id, status, attempts, next_attempt_at, last_error, created_at")
        .in("status", ["pending", "failed", "sending"])
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

    if (recentResult.error) {
      return jsonOk({
        available: false,
        message:
          "Table des notifications indisponible : exécutez les migrations 25 et 99 dans Supabase.",
        recent: [],
        summary: null,
        tokens: null,
        outbox: [],
      });
    }

    const rows = (recentResult.data ?? []) as Array<Record<string, unknown>>;

    /* Nom lisible du destinataire (jamais un UUID à l'écran). */
    const userIds = [...new Set(rows.map((row) => String(row.user_id)).filter(Boolean))];
    const profiles = userIds.length
      ? await supabase.from("profiles").select("id, full_name, email").in("id", userIds)
      : { data: [] as Array<Record<string, unknown>> };

    const nameById = new Map<string, string>();
    for (const profile of (profiles.data ?? []) as Array<Record<string, unknown>>) {
      const id = String(profile.id);
      const full = typeof profile.full_name === "string" ? profile.full_name.trim() : "";
      const email = typeof profile.email === "string" ? profile.email.trim() : "";
      nameById.set(id, full || email || id.slice(0, 8));
    }

    const pushRows = (pushStats.data ?? []) as Array<{ status?: string | null }>;
    const sent = pushRows.filter((row) => row.status === "sent").length;
    const failed = pushRows.filter((row) => row.status === "failed").length;
    const pending = pushRows.filter(
      (row) => row.status !== "sent" && row.status !== "failed",
    ).length;

    const tokenRows = (tokens.data ?? []) as Array<{ platform?: string; is_active?: boolean }>;
    const activeTokens = tokenRows.filter((row) => row.is_active === true);

    return jsonOk({
      available: true,
      recent: rows.map((row) => {
        const payload =
          row.payload && typeof row.payload === "object"
            ? (row.payload as Record<string, unknown>)
            : null;

        return {
          id: String(row.id),
          userId: String(row.user_id),
          userName: nameById.get(String(row.user_id)) ?? "—",
          eventKey: String(row.event_key ?? row.notification_type ?? ""),
          category: (row.category as string | null) ?? null,
          channel: String(row.channel ?? ""),
          status: String(row.status ?? ""),
          title: String(row.title ?? ""),
          failureReason: (row.failure_reason as string | null) ?? null,
          providerReference: (row.provider_reference as string | null) ?? null,
          isRead: Boolean(row.read_at),
          createdAt: String(row.created_at ?? ""),
          celebrate: payload?.celebrate === true,
        };
      }),
      summary: {
        push24h: pushRows.length,
        pushSent24h: sent,
        pushFailed24h: failed,
        pushPending24h: pending,
        inApp24h: Number(inAppStats.count ?? 0),
        activeTokens: activeTokens.length,
        androidTokens: activeTokens.filter((row) => row.platform === "android").length,
        iosTokens: activeTokens.filter((row) => row.platform === "ios").length,
      },
      outbox: (outbox.data ?? []) as Array<Record<string, unknown>>,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
