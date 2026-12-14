/**
 * IBXpress – Régie publicitaire : événements de diffusion (statistiques).
 *
 * POST /api/banners/events  { campaignId, kind: "impression"|"click", placementCode?, page? }
 *
 * C'est la SEULE source des statistiques : impressions, clics, taux de clic. Rien
 * n'est estimé. L'adresse IP n'est jamais stockée en clair : on enregistre une
 * empreinte (IP + navigateur), qui suffit à repérer les clics répétés d'une même
 * session sans conserver de donnée personnelle.
 *
 * Route PUBLIQUE (un visiteur n'est pas forcément connecté) : l'appel ne peut
 * qu'INCRÉMENTER un compteur, jamais modifier une campagne.
 */

import { createHash } from "node:crypto";

import {
  handleApiError,
  jsonError,
  jsonOk,
  readJsonBody,
} from "../../../lib/http";
import {
  createServiceClient,
  getRequestUser,
} from "../../../lib/supabaseServer";
import { trackEvent } from "../../../lib/banners/bannerService";
import { BANNER_EVENT_KINDS } from "../../../lib/banners/constants";

export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** Empreinte de session : jamais l'IP seule, jamais l'IP en clair. */
function sessionHash(request: Request): string {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "0.0.0.0";
  const agent = request.headers.get("user-agent") ?? "unknown";
  return createHash("sha256")
    .update(`${ip}|${agent}`)
    .digest("hex")
    .slice(0, 64);
}

export async function POST(request: Request): Promise<Response> {
  try {
    const payload = await readJsonBody(request);

    const campaignId =
      typeof payload.campaignId === "string" ? payload.campaignId : "";
    if (!UUID_RE.test(campaignId)) return jsonError(400, "Campagne invalide.");

    const kind = typeof payload.kind === "string" ? payload.kind : "";
    if (kind==="order"||!(BANNER_EVENT_KINDS as readonly string[]).includes(kind)) {
      return jsonError(400, "Type d'événement inconnu.");
    }

    const supabase = createServiceClient();
    const user = await getRequestUser(request).catch(() => null);

    const session = sessionHash(request);
    if (kind === "click" || kind === "impression") {
      const guard = await supabase.rpc("consume_rate_limit", {
        p_key: ["ads", kind, campaignId, user?.id ?? session].join(":"),
        p_limit: 1,
        p_window_seconds: kind === "click" ? 3 : 30,
      });
      if (guard.error) return jsonError(503, "Mesure indisponible.");
      if (!guard.data) return jsonOk({ recorded: false });
    }
    await trackEvent(supabase, {
      campaignId,
      kind,
      placementCode:
        typeof payload.placementCode === "string"
          ? payload.placementCode
          : null,
      page:
        typeof payload.page === "string" ? payload.page.slice(0, 120) : null,
      sessionHash: session,
      userId: user?.id ?? null,
    });

    return jsonOk({ recorded: true });
  } catch (error) {
    return handleApiError(error);
  }
}
