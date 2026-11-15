/**
 * GET /api/maps/autocomplete?q=… — suggestions pendant la saisie.
 *
 * L'autocomplétion est la 1ʳᵉ source de requêtes de géocodage : ici elle est
 * mise en cache (adresse normalisée) et ne renvoie JAMAIS d'erreur bloquante
 * (tableau vide si quota atteint), pour ne pas gêner la saisie.
 *
 * Côté client : debounce ≥ 400 ms, ≥ 3 caractères, annulation des requêtes
 * précédentes (AbortController) — voir `app/lib/maps/client.ts`.
 */

import { NextResponse } from "next/server";
import { HttpError } from "@/app/lib/http";
import { requireUser } from "@/app/lib/supabaseServer";
import { autocomplete } from "@/app/lib/maps";
import { validateQuery } from "@/app/lib/maps/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireUser(request);

    const url = new URL(request.url);
    const parsed = validateQuery(url.searchParams.get("q"));
    if (!parsed.ok) {
      /* Sous 3 caractères : réponse vide normale, pas une erreur. */
      return NextResponse.json({ suggestions: [] }, { status: 200 });
    }

    const suggestions = await autocomplete(parsed.value);
    return NextResponse.json({ suggestions }, { status: 200 });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json({ code: "unauthorized", message: "Connectez-vous pour continuer." }, { status: error.status });
    }
    /* Jamais d'erreur bloquante pour une suggestion. */
    return NextResponse.json({ suggestions: [] }, { status: 200 });
  }
}
