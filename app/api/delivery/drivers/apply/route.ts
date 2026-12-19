/**
 * IBXpress – Livraison : soumission de la candidature livreur (§8 étapes 1 à 6).
 *
 * PUT : crée ou met à jour la fiche livreur de l'utilisateur connecté et la
 *       place en `pending` (soumission). Le véhicule est enregistré dans la
 *       même opération, et la ligne de score (§10) est créée si nécessaire.
 *
 * Sécurité : l'identité provient de la session ; le statut, le niveau et le
 * niveau de vérification ne peuvent JAMAIS être fixés par le client.
 */

import { HttpError, handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { assertDbOk, createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import { DRIVER_STATUS, type DriverStatus } from "../../../../lib/delivery/constants";
import { missingRequiredDocuments } from "../../../../lib/delivery/driverDocuments";
import { mapDriverRow, toVehicleRow } from "../../../../lib/delivery/driverMappers";
import {
  canDriverSubmitApplication,
  isDriverStatus,
} from "../../../../lib/delivery/driverWorkflow";
import { validateDriverApplicationInput } from "../../../../lib/delivery/validation";

export const dynamic = "force-dynamic";

type ServiceClient = ReturnType<typeof createServiceClient>;

/**
 * Rôle applicatif : un simple acheteur devient livreur. On ne rétrograde
 * jamais un vendeur ni un administrateur (aucune confiance dans le client).
 */
async function assignDriverRole(supabase: ServiceClient, userId: string): Promise<void> {
  const profileRes = await supabase.from("profiles").select("role").eq("id", userId).maybeSingle();
  if (profileRes.error || !profileRes.data) return; // non bloquant
  if (profileRes.data.role === "buyer") {
    await supabase.from("profiles").update({ role: "delivery_driver" }).eq("id", userId);
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const payload = await readJsonBody(request);

    const validation = validateDriverApplicationInput(payload);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Candidature invalide.", validation.errors);
    }
    const value = validation.value;

    const supabase = createServiceClient();

    const existingRes = await supabase
      .from("delivery_drivers")
      .select("id, status")
      .eq("user_id", user.id)
      .maybeSingle();
    assertDbOk(existingRes.error, "delivery_drivers");

    const existing = existingRes.data as { id: string; status: string } | null;
    const currentStatus: DriverStatus | null =
      existing && isDriverStatus(existing.status) ? existing.status : null;

    if (!canDriverSubmitApplication(currentStatus)) {
      return jsonError(
        409,
        currentStatus === DRIVER_STATUS.SUSPENDED
          ? "Votre compte livreur est suspendu. Contactez le support IBXpress."
          : "Votre dossier est déjà en cours d'examen ou approuvé. Vos informations se modifient depuis votre espace livreur.",
        { status: currentStatus },
      );
    }

    const driverPayload = {
      user_id: user.id,
      full_name: value.fullName,
      phone: value.phone,
      city: value.city,
      country_code: value.countryCode,
      status: DRIVER_STATUS.PENDING,
      terms_accepted_at: new Date().toISOString(),
    };

    let driverId: string;
    if (existing) {
      const updated = await supabase
        .from("delivery_drivers")
        .update(driverPayload)
        .eq("id", existing.id)
        .select("id")
        .maybeSingle();
      assertDbOk(updated.error, "delivery_drivers");
      if (!updated.data?.id) throw new HttpError(500, "La candidature n'a pas pu être mise à jour.");
      driverId = String(updated.data.id);
    } else {
      const inserted = await supabase
        .from("delivery_drivers")
        .insert(driverPayload)
        .select("id")
        .maybeSingle();
      assertDbOk(inserted.error, "delivery_drivers");
      if (!inserted.data?.id) throw new HttpError(500, "La candidature n'a pas pu être créée.");
      driverId = String(inserted.data.id);
    }

    // Véhicule (§8 étape 3) : les anciens véhicules sont désactivés.
    const deactivate = await supabase
      .from("driver_vehicles")
      .update({ is_active: false })
      .eq("driver_id", driverId);
    assertDbOk(deactivate.error, "driver_vehicles");

    const vehicleInsert = await supabase.from("driver_vehicles").insert(
      toVehicleRow(
        {
          vehicleType: value.vehicle.vehicleType,
          brand: value.vehicle.brand,
          model: value.vehicle.model,
          plateNumber: value.vehicle.plateNumber,
          capacityWeightKg: value.vehicle.capacityWeightKg,
          isActive: true,
        },
        driverId,
      ),
    );
    assertDbOk(vehicleInsert.error, "driver_vehicles");

    // Score de performance (§10) : ligne créée une fois, lecture seule côté livreur.
    const scoreUpsert = await supabase
      .from("driver_scores")
      .upsert({ driver_id: driverId }, { onConflict: "driver_id", ignoreDuplicates: true });
    assertDbOk(scoreUpsert.error, "driver_scores");

    await assignDriverRole(supabase, user.id);

    const docsRes = await supabase
      .from("driver_documents")
      .select("doc_type, status, expires_at")
      .eq("driver_id", driverId);
    assertDbOk(docsRes.error, "driver_documents");

    const documents = (docsRes.data ?? []).map((row) => ({
      docType: String(row.doc_type),
      expiresAt: row.expires_at,
      status: String(row.status),
    }));
    const missingDocuments = missingRequiredDocuments(documents);

    const driverRes = await supabase
      .from("delivery_drivers")
      .select("*")
      .eq("id", driverId)
      .maybeSingle();
    assertDbOk(driverRes.error, "delivery_drivers");

    return jsonOk(
      {
        driver: driverRes.data ? mapDriverRow(driverRes.data) : null,
        missingDocuments,
        message:
          missingDocuments.length > 0
            ? "Candidature enregistrée. Déposez les documents exigés pour lancer la vérification."
            : "Candidature soumise. IBXpress va l'examiner.",
      },
      existing ? 200 : 201,
    );
  } catch (error) {
    return handleApiError(error);
  }
}

