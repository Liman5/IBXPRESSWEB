/**
 * POST /api/maps/route — itinéraire (web + mobile, contrat unique).
 *
 * Sécurité : session OBLIGATOIRE (les coordonnées viennent d'adresses privées),
 * validation stricte, cache + quota gérés par le service. Aucune clé exposée.
 */

import { NextResponse } from "next/server";
import { HttpError } from "@/app/lib/http";
import { requireUser } from "@/app/lib/supabaseServer";
import { MapServiceError, getRoute } from "@/app/lib/maps";
import { validateRouteInput } from "@/app/lib/maps/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await requireUser(request);

    let payload: unknown = null;
    try {
      payload = await request.json();
    } catch {
      return NextResponse.json({ code: "bad_input", message: "Requête illisible." }, { status: 400 });
    }

    const parsed = validateRouteInput(payload);
    if (!parsed.ok) {
      return NextResponse.json({ code: parsed.code, message: parsed.message }, { status: 400 });
    }

    const route = await getRoute({
      origin: parsed.value.origin,
      destination: parsed.value.destination,
      profile: parsed.value.profile,
      leg: parsed.value.leg,
    });

    return NextResponse.json(route, { status: 200 });
  } catch (error) {
    if (error instanceof MapServiceError) {
      return NextResponse.json(error.toBody(), { status: error.status });
    }
    if (error instanceof HttpError) {
      return NextResponse.json({ code: "unauthorized", message: "Connectez-vous pour continuer." }, { status: error.status });
    }
    console.error("[maps] route : erreur inattendue");
    return NextResponse.json({ code: "upstream", message: "Service de carte momentanément indisponible." }, { status: 502 });
  }
}
