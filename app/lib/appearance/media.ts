import sharp from "sharp";
import { HttpError } from "../http";
import { check } from "./validation";
export async function compress(file: File) {
  check(file.size > 0 && file.size <= 4_000_000, "Image limitée à 4 Mo.");
  const bytes = Buffer.from(await file.arrayBuffer());
  const mime = file.type;
  check(
    ["image/svg+xml", "image/jpeg", "image/png", "image/webp"].includes(mime),
    "Format non pris en charge.",
  );
  if (mime === "image/svg+xml") {
    // Sous-ensemble vectoriel sans scripts, styles, liens, entités ou références externes.
    const s = bytes.toString("utf8").trim();
    check(
      bytes.length < 300000 &&
        /^<svg[\s>]/.test(s) &&
        !/[&!?\\]|url\s*\(|(?:href|style|on\w+)\s*=|<(?!\/?(?:svg|path|rect|g|circle|ellipse|line|polyline|polygon)(?=\s|\/?>))/i.test(
          s,
        ),
      "SVG complexe. Exportez en PNG transparent.",
    );
  }
  try {
    const img = sharp(bytes, { limitInputPixels: 16000000, failOn: "warning" });
    const meta = await img.metadata();
    check(
      mime === "image/" + (meta.format === "svg" ? "svg+xml" : meta.format) &&
        meta.width >= 8 &&
        meta.height >= 8 &&
        meta.width <= 6000 &&
        meta.height <= 6000 &&
        (meta.pages ?? 1) === 1,
      "Format ou dimensions refusés.",
    );
    const { data, info } = await img
      .rotate()
      .resize({
        width: 1600,
        height: 2400,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 84 })
      .toBuffer({ resolveWithObject: true });
    check(
      data.length <= 2500000,
      "Image encore trop lourde après optimisation.",
    );
    return { data, width: info.width, height: info.height };
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, "Image illisible ou trop grande.");
  }
}
