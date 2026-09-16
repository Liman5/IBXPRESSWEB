/**
 * IBXpress – Livraison PUBLIQUE d'un vendeur (fiche produit).
 *
 * GET /api/sellers/{sellerId}/delivery
 *
 * Un acheteur doit savoir AVANT d'acheter : le vendeur livre-t-il chez lui ?
 * en dehors de sa ville ? à l'étranger ? en combien de jours ? à quel prix ?
 *
 * Ces informations sont publiques par nature (elles concernent l'achat), mais la
 * lecture directe de `delivery_zones` est réservée au vendeur par la RLS : cette
 * route sert donc de point d'accès contrôlé et ne renvoie QUE des données
 * destinées aux acheteurs (aucun tarif interne, aucun identifiant sensible).
 */

import { handleApiError, jsonError, jsonOk } from "../../../../lib/http";
import { createServiceClient } from "../../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ sellerId: string }>;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  try {
    const { sellerId } = await context.params;
    if (!UUID_RE.test(sellerId)) return jsonError(400, "Vendeur invalide.");

    const supabase = createServiceClient();

    const [settingsRes, zonesRes, countriesRes] = await Promise.all([
      supabase.from("seller_delivery_settings").select("*").eq("seller_id", sellerId).maybeSingle(),
      supabase.from("delivery_zones").select("*").eq("seller_id", sellerId).eq("is_active", true),
      supabase.from("delivery_countries").select("country_code, name, is_active"),
    ]);

    if (settingsRes.error) {
      return jsonError(500, `Livraison indisponible : ${settingsRes.error.message}`);
    }

    const settings = settingsRes.data ?? null;
    const zones = zonesRes?.error ? [] : zonesRes?.data ?? [];
    const countries = countriesRes?.error ? [] : countriesRes?.data ?? [];

    const countryName = (code: string) =>
      countries.find((row) => String(row.country_code) === code)?.name ?? code;

    // Un pays n'est annoncé « desservi » que s'il est ACTIF côté plateforme et
    // qu'un vendeur y propose réellement une zone : aucune promesse inventée.
    const activeCountries = new Set(
      countries.filter((row) => row.is_active !== false).map((row) => row.country_code),
    );

    const byLevel = (level: string) =>
      zones
        .filter((zone) => zone.coverage_level === level && activeCountries.has(zone.country_code))
        .map((zone) => ({
          id: String(zone.id),
          name: zone.name,
          countryCode: zone.country_code,
          country: countryName(zone.country_code),
          city: zone.name,
          minDays: zone.min_days ?? null,
          maxDays: zone.max_days ?? null,
        }));

    const local = byLevel("local");
    const national = byLevel("national");
    const international = byLevel("international");

    return jsonOk({
      // Modes proposés par le vendeur (livreurs IBXpress, son équipe, lui-même…).
      modes: Array.isArray(settings?.enabled_modes) ? settings.enabled_modes : [],
      defaultMode: settings?.default_mode ?? null,
      coverage: {
        local: settings ? settings.supports_local !== false : false,
        national: settings?.supports_national === true,
        international: settings?.supports_international === true,
      },
      pickupCountry: settings?.country_code ?? null,
      pickupCountryName: settings?.country_code ? countryName(settings.country_code) : null,
      currency: settings?.currency ?? "XOF",
      freeDeliveryAbove: settings?.free_delivery_above ?? null,
      cashOnDelivery: settings?.accepts_cod === true,
      requiresQuote: settings?.requires_quote === true,
      notes: settings?.notes ?? null,
      zones: { local, national, international },
      /** Le vendeur expédie-t-il hors de son pays ? (calculé, jamais supposé) */
      shipsInternational: international.length > 0,
      /** Délais réels annoncés sur les zones, sinon ceux du réglage général. */
      estimatedDays: buildEstimate([...local, ...national, ...international], settings),
      hasConfiguration: Boolean(settings) || zones.length > 0,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * Fourchette de délais la plus large annoncée par le vendeur, sur toutes ses
 * zones actives. `null` quand rien n'est renseigné (on n'invente pas de délai).
 */
function buildEstimate(
  zones: Array<{ minDays: number | null; maxDays: number | null }>,
  settings: { min_days?: number | null; max_days?: number | null } | null,
) {
  const mins = zones.map((zone) => zone.minDays).filter((value) => typeof value === "number");
  const maxes = zones.map((zone) => zone.maxDays).filter((value) => typeof value === "number");

  const min = mins.length > 0 ? Math.min(...mins) : (settings?.min_days ?? null);
  const max = maxes.length > 0 ? Math.max(...maxes) : (settings?.max_days ?? null);

  if (min === null && max === null) return null;
  return { minDays: min, maxDays: max };
}
