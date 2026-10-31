/**
 * IBXpress – Live : capacités techniques exposées au client.
 *
 * GET /api/live/config → { enabled, maxVideoHeight, qualities }
 *
 * Aucun secret : uniquement le plafond vidéo décidé par le serveur, pour que
 * les interfaces ne proposent jamais une qualité que l'infrastructure refuse.
 */

import { jsonOk } from "../../../lib/http";
import { isLiveEnabled, readLiveKitConfig } from "../../../lib/live/config";
import { availableQualities } from "../../../lib/live/quality";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  const config = readLiveKitConfig();
  const maxVideoHeight = config?.maxVideoHeight ?? 1080;

  return jsonOk({
    enabled: isLiveEnabled(),
    maxVideoHeight,
    qualities: availableQualities(maxVideoHeight),
  });
}
