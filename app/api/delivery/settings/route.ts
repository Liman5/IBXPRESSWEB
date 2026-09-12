/**
 * IBXpress – Livraison : paramètres de livraison du vendeur (§2, §3, §6).
 *
 * GET : configuration complète du vendeur connecté (paramètres + zones +
 *       tarifs + points de collecte).
 * PUT : enregistre les paramètres (upsert sur seller_id).
 *
 * Le sellerId provient TOUJOURS du compte authentifié (jamais de la requête) :
 * un vendeur ne peut ni lire ni modifier la configuration d'un autre vendeur.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { assertDbOk, createServiceClient, requireSeller } from "../../../lib/supabaseServer";
import {
  buildDefaultSettings,
  mapPickupPointRow,
  mapRateRow,
  mapSettingsRow,
  mapZoneRow,
  toSettingsRow,
} from "../../../lib/delivery/mappers";
import { validateSellerDeliverySettings } from "../../../lib/delivery/validation";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const supabase = createServiceClient();

    const settingsRes = await supabase
      .from("seller_delivery_settings")
      .select("*")
      .eq("seller_id", sellerId)
      .maybeSingle();
    assertDbOk(settingsRes.error, "seller_delivery_settings");

    const zonesRes = await supabase
      .from("delivery_zones")
      .select("*")
      .eq("seller_id", sellerId)
      .order("name", { ascending: true });
    assertDbOk(zonesRes.error, "delivery_zones");

    const ratesRes = await supabase
      .from("delivery_rates")
      .select("*")
      .eq("seller_id", sellerId)
      .order("created_at", { ascending: true });
    assertDbOk(ratesRes.error, "delivery_rates");

    const pointsRes = await supabase
      .from("seller_pickup_points")
      .select("*")
      .eq("seller_id", sellerId)
      .order("created_at", { ascending: true });
    assertDbOk(pointsRes.error, "seller_pickup_points");

    return jsonOk({
      settings: settingsRes.data ? mapSettingsRow(settingsRes.data) : buildDefaultSettings(sellerId),
      isConfigured: Boolean(settingsRes.data),
      zones: (zonesRes.data ?? []).map((row) => mapZoneRow(row)),
      rates: (ratesRes.data ?? []).map((row) => mapRateRow(row)),
      pickupPoints: (pointsRes.data ?? []).map((row) => mapPickupPointRow(row)),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const payload = await readJsonBody(request);

    const validation = validateSellerDeliverySettings(payload, sellerId);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Configuration de livraison invalide.", validation.errors);
    }

    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("seller_delivery_settings")
      .upsert(toSettingsRow(validation.value), { onConflict: "seller_id" })
      .select("*")
      .maybeSingle();

    assertDbOk(error, "seller_delivery_settings");

    return jsonOk({
      settings: data ? mapSettingsRow(data) : validation.value,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
