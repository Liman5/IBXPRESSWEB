/** node --env-file=.env.local --import tsx scripts/archive-campaigns.mjs <répertoire des PNG> [--studio] [--upload]
 * Archivage privé uniquement. Aucun changement des campagnes en ligne.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { headObject, putObject } from "../app/lib/storage/r2Client.ts";
import { templates } from "../app/lib/appearance/model.ts";
import sharp from "sharp";

const root = process.argv[2];
if (!root || root.startsWith("--")) throw Error("Répertoire des originaux requis.");
const bucket = "private";
const apply = process.argv.includes("--upload");
async function archive(key, path, folder, format) {
  const body = await readFile(path);
  const meta = await sharp(body).metadata();
  if (meta.format !== format ||
      (folder === "launch/posters" && (meta.width !== 1080 || meta.height !== 2400)))
    throw Error("Format incorrect " + key);
  const hash = createHash("sha256").update(body).digest("hex").slice(0, 20);
  const objectKey = `campaigns/${folder}/${key}-${hash}.${format}`;
  const mimeType = "image/" + format;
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

if (process.argv.includes("--studio")) {
  // Explicit allowlist so unrelated local files can never be included.
  for (const key of ["garlands", "sets", "stories", "extra", "lids"])
    await archive(key, join(root, key + ".png"), "studio/originals", "png");
  const files = ["gift-box", "gift-lid", "confetti-box", "confetti-lid"];
  for (const kind of ["widget", "popup", "festive"])
    for (const id of Object.keys(templates[kind])) files.push(kind + "-" + id);
  for (const key of files)
    await archive(key, "public/campaigns/studio/" + key + ".webp", "studio/webp", "webp");
} else {
  for (const key of Object.keys(templates.launch)) {
    await archive(key, join(root, key + ".png"), "launch/originals", "png");
    await archive(key, "docs/campaigns/posters/" + key + ".webp", "launch/posters", "webp");
  }
}
