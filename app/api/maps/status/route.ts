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
 */
import { NextResponse } from "next/server";
import { mapsStatus } from "@/app/lib/maps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ ...mapsStatus(), checkedAt: new Date().toISOString() }, { status: 200 });
}
