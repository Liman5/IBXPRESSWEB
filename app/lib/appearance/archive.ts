import manifest from "./archive.json";
import { createHash } from "node:crypto";
import { getObjectBody, headObject } from "../storage/r2Client";
import { check } from "./validation";
export const archived = manifest.map(({ id, label, folder }) => ({
  id,
  label,
  folder,
}));
export async function readArchive(id: string) {
  const item = manifest.find((x) => x.id === id);
  check(item, "Référence privée inconnue.");
  const params = { bucket: "private", objectKey: item.key };
  const meta = await headObject(params);
  check(
    meta && meta.sizeBytes === item.bytes && meta.mimeType === item.mime,
    "Archive modifiée.",
  );
  const body = await getObjectBody(params);
  check(
    body &&
      body.length === item.bytes &&
      createHash("sha256").update(body).digest("hex") === item.digest,
    "Archive incomplète.",
  );
  return new File([new Uint8Array(body)], item.label, { type: item.mime });
}
