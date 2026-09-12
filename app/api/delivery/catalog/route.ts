/**
 * IBXpress – Livraison : catalogue public (pays & villes).
 *
 * Lecture seule, aucune authentification requise : c'est la seule route
 * publique de la Phase 1. Aucune donnée vendeur ni livreur n'y transite.
 */

import { handleApiError, jsonOk } from "../../../lib/http";
import { assertDbOk, createServiceClient } from "../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const supabase = createServiceClient();

    const [countriesRes, citiesRes] = await Promise.all([
      supabase
        .from("delivery_countries")
        .select("country_code, name, currency, is_active, supports_national, supports_international, sort_order")
        .order("sort_order", { ascending: true }),
      supabase
        .from("delivery_cities")
        .select("id, country_code, name, region, zone_code, is_active")
        .eq("is_active", true)
        .order("name", { ascending: true }),
    ]);

    assertDbOk(countriesRes.error, "delivery_countries");
    assertDbOk(citiesRes.error, "delivery_cities");

    const countries = (countriesRes.data ?? []).map((row) => ({
      countryCode: String(row.country_code),
      name: String(row.name),
      currency: String(row.currency),
      isActive: row.is_active === true,
      supportsNational: row.supports_national === true,
      supportsInternational: row.supports_international === true,
    }));

    const cities = (citiesRes.data ?? []).map((row) => ({
      id: String(row.id),
      countryCode: String(row.country_code),
      name: String(row.name),
      region: row.region === null ? null : String(row.region),
      zoneCode: row.zone_code === null ? null : String(row.zone_code),
    }));

    return jsonOk({
      countries,
      cities,
      activeCountries: countries.filter((country) => country.isActive).map((c) => c.countryCode),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
