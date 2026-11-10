/**
 * IBXpress – Administration : DÉCISION SUR UNE CANDIDATURE VENDEUR.
 *
 * POST /api/admin/sellers/{sellerId}/decision   { decision, reason? }
 *   decision ∈ approved | rejected | banned | unbanned
 *
 * CE QUI ÉTAIT CASSÉ : la décision était écrite depuis le navigateur avec le
 * client Supabase public. La RLS de `seller_profiles` n'autorise l'écriture
 * qu'au PROPRIÉTAIRE de la fiche (et à l'administration via `is_admin()`), donc
 * l'UPDATE ne touchait AUCUNE ligne — sans erreur, donc sans explication.
 * Ici l'écriture est faite côté serveur (service role), après `requireAdmin`.
 *
 * L'APPROBATION NOTIFIE LE VENDEUR : cloche + push de félicitations
 * (`notifySellerDecision`), avec le drapeau `celebrate` qui déclenche les
 * confettis dans l'interface. La notification ne peut jamais faire échouer la
 * décision : elle est « best-effort » et son résultat est retourné pour l'audit.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../../lib/supabaseServer";
import { notifySellerDecision } from "../../../../../lib/notifications/integrations";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

const DECISIONS = ["approved", "rejected", "banned", "unbanned"] as const;
type Decision = (typeof DECISIONS)[number];

interface RouteContext {
  params: Promise<{ sellerId: string }>;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAdmin(request);
    const { sellerId } = await context.params;
    if (!UUID_RE.test(sellerId)) return jsonError(400, "Identifiant de boutique invalide.");

    const payload = await readJsonBody(request);
    const decision = (typeof payload.decision === "string" ? payload.decision : "")
      .trim()
      .toLowerCase();

    if (!(DECISIONS as readonly string[]).includes(decision)) {
      return jsonError(
        400,
        "Décision inconnue : utilisez « approved », « rejected », « banned » ou « unbanned ».",
      );
    }

    const supabase = createServiceClient();

    const { data: seller, error: readError } = await supabase
      .from("seller_profiles")
      .select("id, user_id, shop_name, application_status, is_banned")
      .eq("id", sellerId)
      .maybeSingle();

    if (readError) throw new Error(`Candidature illisible : ${readError.message}`);
    if (!seller) return jsonError(404, "Cette candidature n'existe plus.");

    const row = seller as {
      user_id: string | null;
      shop_name: string | null;
      application_status: string | null;
      is_banned: boolean | null;
    };

    const patch =
      decision === "approved"
        ? { application_status: "approved", is_verified: true, is_banned: false }
        : decision === "rejected"
          ? { application_status: "rejected", is_verified: false }
          : decision === "banned"
            ? { is_banned: true }
            : { is_banned: false };

    const { data: updated, error: writeError } = await supabase
      .from("seller_profiles")
      .update(patch)
      .eq("id", sellerId)
      .select("id, user_id, shop_name, application_status, is_verified, is_banned")
      .maybeSingle();

    if (writeError) return jsonError(500, `Décision non enregistrée : ${writeError.message}`);
    if (!updated) return jsonError(409, "La candidature n'a pas pu être mise à jour.");

    /*
     * Le RÔLE du compte suit la décision : un vendeur approuvé doit pouvoir
     * ouvrir son tableau de bord, un refus le ramène à « acheteur ».
     * Un compte administrateur ou livreur n'est jamais rétrogradé ici.
     */
    if (row.user_id && (decision === "approved" || decision === "rejected")) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", row.user_id)
        .maybeSingle();

      const currentRole = (profile as { role?: string | null } | null)?.role ?? null;
      const roleEditable =
        currentRole === null || currentRole === "buyer" || currentRole === "seller";

      if (roleEditable) {
        const { error: roleError } = await supabase
          .from("profiles")
          .update({ role: decision === "approved" ? "seller" : "buyer" })
          .eq("id", row.user_id);

        if (roleError) {
          console.warn(`[admin] rôle non mis à jour pour ${row.user_id} : ${roleError.message}`);
        }
      }
    }

    /* Notification du vendeur : cloche + push (best-effort, jamais bloquante). */
    if (decision === "approved" || decision === "rejected" || decision === "banned") {
      await notifySellerDecision(supabase, {
        sellerId,
        shopName: row.shop_name,
        decision,
        reason: typeof payload.reason === "string" ? payload.reason : null,
      });
    }

    return jsonOk({
      seller: updated,
      decision,
      notified: decision !== "unbanned",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
