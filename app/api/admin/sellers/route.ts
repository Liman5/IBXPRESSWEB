/**
 * IBXpress – Administration : CANDIDATURES VENDEURS (lecture serveur).
 *
 * GET /api/admin/sellers?status=pending|approved|rejected|banned
 *   → toutes les candidatures avec le compte associé (nom, e-mail), le statut
 *     réel et les compteurs par statut.
 *
 * POURQUOI : la page `/admin` lisait `seller_profiles` depuis le NAVIGATEUR.
 * La politique `seller_profiles_public_read` ne laisse voir que les boutiques
 * publiques : une candidature `pending` n'était donc pas visible, et l'écriture
 * était refusée sans erreur. Ici, la lecture est faite côté serveur après
 * vérification de l'administrateur.
 */

import { handleApiError, jsonOk } from "../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

const STATUSES = ["pending", "approved", "rejected", "banned", "all"] as const;

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();

    const url = new URL(request.url);
    const requested = (url.searchParams.get("status") ?? "all").trim().toLowerCase();
    const status = (STATUSES as readonly string[]).includes(requested) ? requested : "all";

    let query = supabase
      .from("seller_profiles")
      .select(
        "id, user_id, shop_name, description, contact_phone, application_country, application_status, is_verified, is_banned, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(200);

    if (status === "banned") query = query.eq("is_banned", true);
    else if (status !== "all") query = query.eq("application_status", status);

    const { data, error } = await query;
    if (error) throw new Error(`Candidatures illisibles : ${error.message}`);

    const rows = (data ?? []) as Array<Record<string, unknown>>;

    /* Nom du compte : un administrateur doit savoir QUI se cache derrière. */
    const userIds = [...new Set(rows.map((row) => String(row.user_id ?? "")).filter(Boolean))];
    const profiles = userIds.length
      ? await supabase.from("profiles").select("id, full_name, email").in("id", userIds)
      : { data: [] as Array<Record<string, unknown>> };

    const byId = new Map<string, { fullName: string; email: string }>();
    for (const profile of (profiles.data ?? []) as Array<Record<string, unknown>>) {
      byId.set(String(profile.id), {
        fullName: typeof profile.full_name === "string" ? profile.full_name : "",
        email: typeof profile.email === "string" ? profile.email : "",
      });
    }

    const items = rows.map((row) => {
      const account = byId.get(String(row.user_id ?? "")) ?? null;
      return {
        id: String(row.id),
        userId: (row.user_id as string | null) ?? null,
        shopName: String(row.shop_name ?? "Boutique sans nom"),
        description: (row.description as string | null) ?? null,
        contactPhone: (row.contact_phone as string | null) ?? null,
        country: (row.application_country as string | null) ?? null,
        status: String(row.application_status ?? "pending"),
        isVerified: row.is_verified === true,
        isBanned: row.is_banned === true,
        createdAt: String(row.created_at ?? ""),
        accountName: account?.fullName || account?.email || "Compte inconnu",
        accountEmail: account?.email ?? "",
      };
    });

    return jsonOk({
      items,
      counts: {
        pending: items.filter((item) => item.status === "pending" && !item.isBanned).length,
        approved: items.filter((item) => item.status === "approved" && !item.isBanned).length,
        rejected: items.filter((item) => item.status === "rejected").length,
        banned: items.filter((item) => item.isBanned).length,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
