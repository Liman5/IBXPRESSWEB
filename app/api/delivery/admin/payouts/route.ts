/**
 * IBXpress – Livraison : rémunérations vues par l'administration (§21, §30).
 *
 * GET  : liste les rémunérations (filtre `?status=pending|available|paid|withheld`).
 * POST : action explicite —
 *   { action: "release",    deliveryId, force?, note? }
 *   { action: "mark_paid",  deliveryId, provider, reference, note? }
 *   { action: "withhold",   deliveryId, reason }
 *
 * RÈGLE : AUCUN versement n'est simulé. « mark_paid » exige la référence réelle
 * du prestataire ; « release » applique le délai de sécurité, sauf dérogation
 * administrative MOTIVÉE (journalisée).
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../lib/supabaseServer";
import {
  listPayoutsForAdmin,
  markPayoutPaid,
  releaseEarning,
  withholdEarning,
} from "../../../../lib/delivery/payoutService";
import { explainPayoutState } from "../../../../lib/delivery/payoutPolicy";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();

    const url = new URL(request.url);
    const status = asText(url.searchParams.get("status"));

    const payouts = await listPayoutsForAdmin(supabase, { status });

    return jsonOk({
      payouts: payouts.map((payout) => ({ ...payout, explanation: explainPayoutState(payout) })),
      /** Aucun prestataire de paiement n'est intégré : l'enregistrement est manuel. */
      payoutProviderConfigured: false,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const admin = await requireAdmin(request);
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    const action = asText(payload.action);
    const deliveryId = asText(payload.deliveryId);

    if (!deliveryId || !UUID_RE.test(deliveryId)) {
      return jsonError(400, "Identifiant de livraison invalide.");
    }

    if (action === "release") {
      const payout = await releaseEarning(supabase, {
        deliveryId,
        actorId: admin.id,
        force: payload.force === true,
        note: asText(payload.note),
      });
      return jsonOk({ payout, explanation: explainPayoutState(payout) });
    }

    if (action === "mark_paid") {
      const provider = asText(payload.provider);
      const reference = asText(payload.reference);

      if (!provider || !reference) {
        return jsonError(
          400,
          "Le prestataire et la référence du versement réel sont obligatoires (aucun paiement n'est simulé).",
        );
      }

      const payout = await markPayoutPaid(supabase, {
        deliveryId,
        actorId: admin.id,
        provider,
        reference,
        note: asText(payload.note),
      });
      return jsonOk({ payout, explanation: explainPayoutState(payout) });
    }

    if (action === "withhold") {
      const reason = asText(payload.reason);
      if (!reason) return jsonError(400, "Un motif écrit est obligatoire pour une retenue.");

      const payout = await withholdEarning(supabase, {
        deliveryId,
        actorId: admin.id,
        reason,
      });
      return jsonOk({ payout, explanation: explainPayoutState(payout) });
    }

    return jsonError(400, "Action inconnue : utilisez « release », « mark_paid » ou « withhold ».");
  } catch (error) {
    return handleApiError(error);
  }
}
