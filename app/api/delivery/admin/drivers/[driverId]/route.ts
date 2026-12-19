/**
 * IBXpress – Livraison : dossier livreur côté administration (§8 étape 7, §30).
 *
 * GET   : dossier complet (profil, documents, véhicules, score, manquants).
 * PATCH : décision d'administration. La transition est vérifiée par la machine
 *         d'état (driverWorkflow) : aucune transition arbitraire n'est possible,
 *         même pour un administrateur.
 */

import {
  handleApiError,
  jsonError,
  jsonOk,
  readJsonBody,
} from "../../../../../lib/http";
import { assertDbOk, createServiceClient, requireDriverReviewer } from "../../../../../lib/supabaseServer";
import { DRIVER_STATUS } from "../../../../../lib/delivery/constants";
import { loadDriverBundle } from "../../../../../lib/delivery/driverQueries";
import {
  assertDriverStatusTransition,
  isDriverStatus,
} from "../../../../../lib/delivery/driverWorkflow";
import { validateDriverAdminActionInput } from "../../../../../lib/delivery/validation";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ driverId: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    await requireDriverReviewer(request);
    const { driverId } = await context.params;

    const supabase = createServiceClient();
    const bundle = await loadDriverBundle(supabase, driverId);
    if (!bundle) return jsonError(404, "Dossier livreur introuvable.");

    return jsonOk({
      driver: bundle.driver,
      levelDefinition: bundle.levelDefinition,
      vehicles: bundle.vehicles,
      documents: bundle.documents,
      score: bundle.score,
      missingDocuments: bundle.missingDocuments,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext): Promise<Response> {
  try {
    const admin = await requireDriverReviewer(request);
    const { driverId } = await context.params;
    const payload = await readJsonBody(request);

    const validation = validateDriverAdminActionInput(payload);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Action invalide.", validation.errors);
    }
    const action = validation.value;

    const supabase = createServiceClient();

    const currentRes = await supabase
      .from("delivery_drivers")
      .select("id, status")
      .eq("id", driverId)
      .maybeSingle();
    assertDbOk(currentRes.error, "delivery_drivers");
    if (!currentRes.data) return jsonError(404, "Dossier livreur introuvable.");

    const currentStatus = isDriverStatus(currentRes.data.status) ? currentRes.data.status : null;
    if (!currentStatus) return jsonError(500, "Statut de livreur incohérent.");

    if (currentStatus !== action.status) {
      try {
        assertDriverStatusTransition(currentStatus, action.status);
      } catch (error) {
        return jsonError(409, error instanceof Error ? error.message : "Transition interdite.", {
          from: currentStatus,
          to: action.status,
        });
      }
    }

    const nowIso = new Date().toISOString();
    const update: Record<string, unknown> = {
      status: action.status,
      review_note: action.reviewNote,
    };

    if (action.level !== null) update.level = action.level;
    if (action.verificationLevel !== null) update.verification_level = action.verificationLevel;

    if (action.status === DRIVER_STATUS.APPROVED) {
      const bundle = await loadDriverBundle(supabase, driverId);
      if (!bundle || bundle.missingDocuments.length)
        return jsonError(409, "Des documents obligatoires sont absents, expirés ou non vérifiés.");
      update.approved_at = nowIso;
      update.suspended_at = null;
    }
    if (action.status === DRIVER_STATUS.SUSPENDED) {
      update.suspended_at = nowIso;
    }

    const { data: changed, error } = await supabase.from("delivery_drivers").update(update)
      .eq("id", driverId).eq("status", currentStatus).select("id").maybeSingle();
    assertDbOk(error, "delivery_drivers");
    if (!changed) return jsonError(409, "Dossier modifié. Actualisez la page.");

    // Historique des suspensions (§10) : compteur tenu par le serveur uniquement.
    if (action.status === DRIVER_STATUS.SUSPENDED && currentStatus !== DRIVER_STATUS.SUSPENDED) {
      const scoreRes = await supabase
        .from("driver_scores")
        .select("suspensions_count")
        .eq("driver_id", driverId)
        .maybeSingle();
      if (!scoreRes.error && scoreRes.data) {
        await supabase
          .from("driver_scores")
          .update({ suspensions_count: Number(scoreRes.data.suspensions_count ?? 0) + 1 })
          .eq("driver_id", driverId);
      }
    }

    const bundle = await loadDriverBundle(supabase, driverId);

    return jsonOk({
      driver: bundle?.driver ?? null,
      levelDefinition: bundle?.levelDefinition ?? null,
      documents: bundle?.documents ?? [],
      missingDocuments: bundle?.missingDocuments ?? [],
      decidedBy: admin.email,
      transitionedFrom: currentStatus,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
