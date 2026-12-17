/**
 * IBXpress – Livraison : espace livreur (§8, §9, §10).
 *
 * GET   : état complet du dossier du livreur connecté (profil, documents,
 *         véhicules, score, niveau, ce qu'il reste à fournir).
 * PATCH : mise à jour des SEULS champs autorisés par le statut courant.
 *
 * Aucun `storage_path` de document n'est renvoyé : la consultation passe par
 * /api/delivery/drivers/me/documents (URL signée temporaire).
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { assertDbOk, createServiceClient, requireDriver } from "../../../../lib/supabaseServer";
import { loadDriverBundle } from "../../../../lib/delivery/driverQueries";
import {
  DRIVER_EDITABLE_FIELDS,
  canDriverEditField,
  canDriverSubmitApplication,
  canDriverUploadDocuments,
  isDriverActiveForMissions,
  type DriverProfileField,
} from "../../../../lib/delivery/driverWorkflow";
import { isDriverStatus } from "../../../../lib/delivery/driverWorkflow";
import {
  ALL_DRIVER_DOCUMENT_TYPES,
  DRIVER_DOCUMENT_LABELS,
  OPTIONAL_DRIVER_DOCUMENTS,
  REQUIRED_DRIVER_DOCUMENTS,
} from "../../../../lib/delivery/driverDocuments";
import { validateDriverContactInput } from "../../../../lib/delivery/validation";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const { driverId } = await requireDriver(request);
    const supabase = createServiceClient();

    const bundle = await loadDriverBundle(supabase, driverId);
    if (!bundle) return jsonError(404, "Aucune candidature livreur n'existe pour ce compte.");

    const [activity,coverage,settings,avatar,policies,accepted,calendar] = await Promise.all([
      supabase.rpc("delivery_activity",{p_driver:driverId}),
      supabase.from("delivery_coverage").select("cities,intercity").eq("driver_id",driverId).maybeSingle(),
      supabase.from("delivery_network_settings").select("banner,slides").single(),
      supabase.from("profiles").select("avatar_url,full_name").eq("id",bundle.driver.userId).maybeSingle(),
      supabase.from("delivery_current_rules").select("id").eq("required",true),
      supabase.from("delivery_rule_receipts").select("rule_id").eq("user_id",bundle.driver.userId),
      supabase.rpc("delivery_calendar",{p_driver:driverId})
    ]);
    const status = bundle.driver.status;

    return jsonOk({
      driver: bundle.driver,calendar:calendar.data,
      levelDefinition: bundle.levelDefinition,
      vehicles: bundle.vehicles,
      documents: bundle.documents,
      score: bundle.score,
      activity:activity.data??null,coverage:coverage.error?null:coverage.data??{cities:[],intercity:false},
      reviewRules:policies.data?.some(p=>!accepted.data?.some(a=>a.rule_id===p.id)),
      slides:settings.data?.slides??undefined,banner: settings.data?.banner??null,avatar:avatar.data?.avatar_url??null, displayName:avatar.data?.full_name??null,
      missingDocuments: bundle.missingDocuments,
      submittedDocuments: bundle.submittedDocuments,
      application: {
        complete: bundle.missingDocuments.length === 0,
        missing: bundle.missingDocuments,
      },
      editableFields: DRIVER_EDITABLE_FIELDS[status] ?? [],
      canUploadDocuments: canDriverUploadDocuments(status),
      canSubmitApplication: canDriverSubmitApplication(status),
      activeForMissions: isDriverActiveForMissions(status),
      /**
       * Politique documentaire exposée telle quelle : l'application mobile
       * affiche ainsi EXACTEMENT la même liste que le site (une seule source de
       * vérité, aucun doublon de règle métier côté client).
       */
      requiredDocuments: REQUIRED_DRIVER_DOCUMENTS.map((docType) => ({
        docType,
        label: DRIVER_DOCUMENT_LABELS[docType],
        required: true,
      })),
      optionalDocuments: OPTIONAL_DRIVER_DOCUMENTS.map((docType) => ({
        docType,
        label: DRIVER_DOCUMENT_LABELS[docType],
        required: false,
      })),
      allDocumentTypes: ALL_DRIVER_DOCUMENT_TYPES.map((docType) => ({
        docType,
        label: DRIVER_DOCUMENT_LABELS[docType],
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const { driverId } = await requireDriver(request);
    const payload = await readJsonBody(request);

    const validation = validateDriverContactInput(payload);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Informations invalides.", validation.errors);
    }
    const value = validation.value;

    const supabase = createServiceClient();

    const currentRes = await supabase
      .from("delivery_drivers")
      .select("status,user_id")
      .eq("id", driverId)
      .maybeSingle();
    assertDbOk(currentRes.error, "delivery_drivers");
    if (!currentRes.data) return jsonError(404, "Fiche livreur introuvable.");

    const rawStatus = currentRes.data.status;
    if (!isDriverStatus(rawStatus)) {
      return jsonError(500, "Statut de livreur incohérent.");
    }

    // Seuls les champs autorisés pour ce statut sont écrits (§8).
    const update: Record<string, unknown> = {};
    const rejected: string[] = [];

    const assignments: Array<[DriverProfileField, unknown]> = [
      ["phone", value.phone],
      ["city", value.city],
    ];

    for (const [field, fieldValue] of assignments) {
      if (fieldValue === null || fieldValue === undefined) continue;
      if (!canDriverEditField(rawStatus, field)) {
        rejected.push(field);
        continue;
      }
      update[field] = fieldValue;
    }

    if (value.isAvailable !== null) {
      update.is_available = value.isAvailable;
    }

    if (rejected.length > 0 && Object.keys(update).length === 0) {
      return jsonError(403, "Ces informations ne sont pas modifiables avec votre statut actuel.", {
        rejectedFields: rejected,
      });
    }

    if (Object.keys(update).length === 0) {
      return jsonError(400, "Aucune modification fournie.");
    }

    if(update.is_available===true){
      const photo=await supabase.from("profiles").select("avatar_url").eq("id",currentRes.data.user_id).maybeSingle();
      if(!photo.data?.avatar_url)return jsonError(409,"Ajoutez votre photo dans Profil avant de vous rendre disponible.");
    }
    const { error } = await supabase.from("delivery_drivers").update(update).eq("id", driverId);
    assertDbOk(error, "delivery_drivers");

    return jsonOk({ updated: Object.keys(update), rejectedFields: rejected });
  } catch (error) {
    return handleApiError(error);
  }
}
