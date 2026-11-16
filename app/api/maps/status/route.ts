/**
 * GET /api/maps/status — diagnostic PUBLIC et SANS SECRET.
 *
 * Sert uniquement à vérifier ce que le serveur a réellement chargé en
 * production : moteur d'itinéraire, géocodeur, style de carte.
 * Ne renvoie AUCUNE clé, aucune URL interne, aucune donnée utilisateur.
 *
 *   provider     : osm | google | none      (MAP_PROVIDER)
 *   routeEngine  : ors = clé présente et moteur OSM actif,
 *                  none = clé absente → repli « tracé direct »
 *
 * `?probe=1` exécute UN appel d'itinéraire réel (Lomé, 2 points fixes) pour
 * vérifier que le fournisseur répond depuis CE déploiement : c'est le seul
 * moyen de distinguer « clé absente » de « fournisseur en erreur ».
 */
import { NextResponse } from "next/server";
import { mapsStatus, getRoute } from "@/app/lib/maps";
import { getMapsConfig } from "@/app/lib/maps/config";
import { MapServiceError } from "@/app/lib/maps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* Deux points fixes à Lomé (~4,6 km) : aucune donnée client. */
const PROBE_ORIGIN = { lat: 6.1319, lng: 1.2228 };
const PROBE_DESTINATION = { lat: 6.1725, lng: 1.2314 };

export async function GET(request: Request) {
  const status = mapsStatus();
  const url = new URL(request.url);

  /* Limites EFFECTIVES (jamais un secret) : permet de diagnostiquer un quota
     refusé sans accéder aux variables d'environnement. */
  const mapsConfig = getMapsConfig();
  const limits = {
    directionsPerMinute: mapsConfig.ors.directionsPerMinute,
    directionsPerDay: mapsConfig.ors.directionsPerDay,
    geocodePerMinute: mapsConfig.ors.geocodePerMinute,
    geocodePerDay: mapsConfig.ors.geocodePerDay,
    orsKeyLength: mapsConfig.ors.apiKey.length,
  };

  if (url.searchParams.get("probe") !== "1") {
    return NextResponse.json({ ...status, limits, checkedAt: new Date().toISOString() }, { status: 200 });
  }

  try {
    const route = await getRoute({ origin: PROBE_ORIGIN, destination: PROBE_DESTINATION });
    return NextResponse.json(
      {
        ...status,
        limits,
        checkedAt: new Date().toISOString(),
        probe: {
          ok: true,
          distanceKm: route.distanceKm,
          durationMin: route.durationMin,
          points: route.points.length,
          cached: route.cached,
        },
      },
      { status: 200 },
    );
  } catch (error) {
    const code = error instanceof MapServiceError ? error.code : "upstream";
    const message = error instanceof Error ? error.message : "Erreur inconnue";
    return NextResponse.json(
      { ...status, limits, checkedAt: new Date().toISOString(), probe: { ok: false, code, message } },
      { status: 200 },
    );
  }
}
