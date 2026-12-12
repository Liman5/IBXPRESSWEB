import sharp from "sharp";
import { createHash } from "node:crypto";
import { readR2Settings } from "../storage/config";
import { headObject, putObject } from "../storage/r2Client";

export function categoryBase() {
  const base = readR2Settings().publicBaseUrl;
  if (!base || !base.startsWith("https://"))
    throw Error("URL publique R2 absente");
  return base.replace(/\/$/, "") + "/";
}

export function imageFolder(parent: string, sub?: string) {
  for (const id of [parent, sub ?? "cover"]) {
    if (!/^[a-z0-9_-]+$/i.test(id)) throw Error("Identifiant invalide");
  }
  return "categories/" + parent + "/" + (sub || "cover") + "/";
}

export async function optimizeIcon(input: Buffer) {
  const source = sharp(input, { limitInputPixels: 24000000 });
  const meta = await source.metadata();
  if (!["webp", "png", "jpeg", "avif", "heif"].includes(meta.format ?? ""))
    throw Error("Format invalide");
  if (
    meta.format === "webp" &&
    meta.width === 256 &&
    meta.height === 256 &&
    input.length <= 40960
  ) {
    await source.stats();
    return input;
  }
  return source
    .rotate()
    .resize(256, 256, { fit: "contain", background: "#00000000" })
    .webp({ quality: 88 })
    .toBuffer();
}

export async function verifyIcon(url: string, expected?: Buffer) {
  if (
    !url.startsWith(categoryBase() + "categories/") ||
    !/^categories\/[a-z0-9_-]+\/[a-z0-9_-]+\/[a-z0-9_-]+\.webp$/i.test(
      url.slice(categoryBase().length),
    )
  )
    throw Error("Origine externe à contrôler");
  const response = await fetch(url, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error("HTTP " + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (expected && !bytes.equals(expected))
    throw Error("Contenu public différent");
  const meta = await sharp(bytes).metadata();
  if (meta.width !== 256 || meta.height !== 256 || meta.format !== "webp")
    throw Error("Format inattendu");
  return {
    size: bytes.length,
    alpha:
      meta.hasAlpha &&
      ((await sharp(bytes).stats()).channels[3]?.min ?? 255) < 10,
  };
}

export async function publishIcon(
  folder: string,
  input: Buffer,
  origin: "generated" | "manual",
) {
  const body = await optimizeIcon(input);
  if (
    origin === "generated" &&
    ((await sharp(body).stats()).channels[3]?.min ?? 255) > 10
  )
    throw Error("Fond non transparent. Visuel refusé.");
  const hash = createHash("sha256").update(body).digest("hex").slice(0, 24);
  const objectKey = folder + origin + "-" + hash + ".webp";
  const target = { bucket: "public", objectKey };
  const url = categoryBase() + objectKey;
  const existing = await headObject(target);
  if (!existing) await putObject({ ...target, body, mimeType: "image/webp" });
  const head = existing ?? (await headObject(target));
  if (head?.sizeBytes !== body.length)
    throw Error("Objet à contrôler " + objectKey);
  await verifyIcon(url, body);
  return { url, created: !existing, size: body.length };
}

/** Compare-and-set. A batch import can only claim a still empty field. */
export async function attachIcon(
  db: import("@supabase/supabase-js").SupabaseClient,
  table: "categories" | "subcategories",
  id: string,
  previous: string | null,
  url: string,
) {
  let update = db.from(table).update({ image_url: url }).eq("id", id);
  update =
    previous === null
      ? update.is("image_url", null)
      : update.eq("image_url", previous);
  const { data, error } = await update.select("id");
  if (error) throw error;
  return Boolean(data?.length);
}
