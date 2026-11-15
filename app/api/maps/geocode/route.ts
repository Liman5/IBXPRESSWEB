/**
 * GET /api/maps/geocode?q=… — géocodage d'une adresse (3 caractères minimum).
 * Cache par adresse normalisée : une adresse n'est géocodée qu'UNE fois.
 */

import { NextResponse } from "next/server";
import { HttpError } from "@/app/lib/http";
import { requireUser } from "@/app/lib/supabaseServer";
import { MapServiceError, geocode } from "@/app/lib/maps";
import { validateQuery } from "@/app/lib/maps/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireUser(request);

    const url = new URL(request.url);
    const parsed = validateQuery(url.searchParams.get("q"));
    if (!parsed.ok) {
      return NextResponse.json({ code: parsed.code, message: parsed.message }, { status: 400 });
    }

    const results = await geocode(parsed.value);
    return NextResponse.json({ results, cached: results.length > 0 }, { status: 200 });
  } catch (error) {
    if (error instanceof MapServiceError) {
      return NextResponse.json(error.toBody(), { status: error.status });
    }
    if (error instanceof HttpError) {
      return NextResponse.json({ code: "unauthorized", message: "Connectez-vous pour continuer." }, { status: error.status });
    }
    console.error("[maps] geocode : erreur inattendue");
    return NextResponse.json({ code: "upstream", message: "Recherche d'adresse momentanément indisponible." }, { status: 502 });
  }
}
