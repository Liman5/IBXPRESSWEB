/**
 * IBXpress – Administration : NETTOYAGE des visuels de bannière inutilisés.
 *
 * POST /api/admin/banners/purge   { dryRun: true }   → compte (aucune suppression)
 * POST /api/admin/banners/purge   { dryRun: false }  → supprime réellement
 *
 * L'écran d'administration montre d'abord le décompte, puis demande
 * confirmation : on ne supprime jamais des fichiers à l'aveugle.
 */

import { handleApiError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../lib/supabaseServer";
import { BANNER_PREFIX, purgeUnusedBannerImages } from "../../../../lib/banners/bannerCleanup";
import { bucketForScope, removeFile } from "../../../../lib/storage/service";
import { listObjects } from "../../../../lib/storage/r2Client";

export const dynamic = "force-dynamic";

type Payload = Record<string, unknown>;

export async function POST(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const payload = (await readJsonBody(request)) as Payload;
    const supabase = createServiceClient();
    const bucket = bucketForScope("banner_image");

    const report = await purgeUnusedBannerImages(
      {
        // On ne liste QUE le dossier des bannières : aucun risque pour les
        // visuels de produits, de boutiques ou de conversations.
        list: () => listObjects({ bucket, prefix: BANNER_PREFIX }),
        referencedKeys: async () => {
          const { data, error } = await supabase
            .from("banner_campaigns")
            .select("image_key")
            .not("image_key", "is", null)
            .limit(5000);
          if (error) return [];
          return ((data ?? []) as Record<string, unknown>[])
            .map((row) => String(row.image_key ?? ""))
            .filter(Boolean);
        },
        remove: (key) => removeFile({ bucket, objectKey: key }),
      },
      { dryRun: payload.dryRun !== false },
    );

    return jsonOk({ ...report, message: report.note });
  } catch (error) {
    return handleApiError(error);
  }
}
