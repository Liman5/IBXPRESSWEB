/** node --env-file=.env.local --import tsx scripts/archive-campaigns.mjs <répertoire des PNG> [--upload]
 * Archivage privé uniquement. Aucun changement des campagnes en ligne.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { headObject, putObject } from "../app/lib/storage/r2Client.ts";
import { templates } from "../app/lib/appearance/model.ts";
import sharp from "sharp";
const root = process.argv[2];
if (!root) throw Error("Répertoire des originaux requis.");
const bucket = "private";
const apply = process.argv.includes("--upload");
for (const key of Object.keys(templates.launch)) {
  for (const original of [true, false]) {
    const body = await readFile(
      original
        ? join(root, key + ".png")
        : "docs/campaigns/posters/" + key + ".webp",
    );
    const meta = await sharp(body).metadata();
    if (
      original
        ? meta.format !== "png"
        : meta.format !== "webp" || meta.width !== 1080 || meta.height !== 2400
    )
      throw Error("Format incorrect " + key);
    const hash = createHash("sha256").update(body).digest("hex").slice(0, 20);
    const objectKey =
      "campaigns/launch/" +
      (original ? "originals/" : "posters/") +
      key +
      "-" +
      hash +
      (original ? ".png" : ".webp");
    const mimeType = original ? "image/png" : "image/webp";
    if (apply) {
      const before = await headObject({ bucket, objectKey });
      if (!before)
        await putObject({ bucket, objectKey, body, mimeType, exclusive: true });
      const result = await headObject({ bucket, objectKey });
      if (result?.sizeBytes !== body.length || result?.mimeType !== mimeType)
        throw Error("Vérification impossible " + key);
    }
    console.log(apply ? "Vérifié" : "Local", objectKey, body.length);
  }
}
