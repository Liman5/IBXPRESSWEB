/**
 * IBXpress – Live : jeton de TEST (vérification avant de passer en direct).
 *
 * POST /api/live/test-token
 *   → { token, url, expiresIn, roomName }
 *
 * Objectif : le vendeur teste sa caméra, son micro et sa qualité réseau AVANT
 * d'ouvrir un vrai live. La salle est temporaire, sans base de données, sans
 * spectateur autorisé, et le jeton expire en quelques minutes.
 *
 * Réservé à un compte vendeur (ou admin) : aucune donnée n'est créée.
 */

import { randomUUID } from "node:crypto";

import { handleApiError, jsonError, jsonOk } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import { assertLiveEnabled } from "../../../lib/live/config";
import { createLiveToken } from "../../../lib/live/livekit";
import { loadLiveSeller } from "../../../lib/live/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  try {
    assertLiveEnabled();

    const user = await requireUser(request);
    const supabase = createServiceClient();
    const seller = await loadLiveSeller(supabase, user.id);

    if (!seller) {
      return jsonError(403, "Seul un vendeur peut tester la diffusion.");
    }

    const roomName = `live-test-${seller.sellerId.slice(0, 8)}-${randomUUID().slice(0, 8)}`;

    const result = await createLiveToken({
      identity: `user:${user.id}`,
      displayName: seller.shopName || "Test",
      roomName,
      canPublish: true,
      metadata: { role: "publisher", test: true },
    });

    return jsonOk({ ...result, roomName }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
