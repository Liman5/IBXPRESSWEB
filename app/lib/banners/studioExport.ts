import { readFileSync } from "node:fs";
import { HttpError } from "../http";

// Vérifier la table Unicode de la police livrée avant de composer les calques Pango.
function coverage(font: Buffer) {
  const u16 = (i: number) => font.readUInt16BE(i);
  for (let i = 0; i < u16(4); i++) {
    const entry = 12 + 16 * i;
    if (font.toString("ascii", entry, entry + 4) !== "cmap") continue;
    const base = font.readUInt32BE(entry + 8);
    for (let j = 0; j < u16(base + 2); j++) {
      const sub = base + font.readUInt32BE(base + 8 + 8 * j);
      if (u16(sub) !== 4) continue;
      const count = u16(sub + 6) / 2;
      return (cp: number) => {
        for (let k = 0; k < count; k++) {
          const end = sub + 14 + k * 2;
          if (cp > u16(end)) continue;
          const start = u16(end + 2 + count * 2);
          if (cp < start) return false;
          const delta = u16(end + 2 + count * 4);
          const range = end + 2 + count * 6,
            offset = u16(range);
          const glyph = offset ? u16(range + offset + 2 * (cp - start)) : cp;
          return glyph !== 0 && ((glyph + delta) & 65535) !== 0;
        }
        return false;
      };
    }
  }
  throw new HttpError(
    503,
    "Le studio ne peut pas vérifier la police. Réessayez plus tard.",
  );
}
let supports: ReturnType<typeof coverage> | undefined;
const substitutions: Record<string, string> = {
  "₣": "F",
  "₦": "NGN",
  "₵": "GHS",
  "₹": "INR",
  "₺": "TRY",
  "₽": "RUB",
  "€": "EUR",
  "£": "GBP",
  "¥": "JPY",
  "−": "-",
  "…": "...",
  "’": "'",
  "–": "-",
  "—": "-",
};
export function printable(value: string) {
  const has = (supports ??= coverage(readFileSync(textFont())));
  return Array.from(
    value
      .normalize("NFC")
      .replace(/[\p{Zs}\p{Cc}]/gu, " ")
      .trim(),
    (ch) => {
      if (has(ch.codePointAt(0)!)) return ch;
      if (substitutions[ch]) return substitutions[ch];
      throw new HttpError(
        422,
        "Caractère non pris en charge dans le visuel : " +
          ch +
          ". Modifiez le texte avant l’export.",
      );
    },
  ).join("");
}
import path from "node:path";
import sharp from "sharp";
import { studioSvg, type Design, type StudioText } from "./studio";

// Geist est distribué par la version de Next.js déjà installée.
const bundledFont = path.join(
  process.cwd(),
  "node_modules",
  "next",
  "dist",
  "compiled",
  "@vercel",
  "og",
  "Geist-Regular.ttf",
);
const textFont = () => process.env.IBX_ADS_FONT_FILE || bundledFont;
const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[char] ?? char,
  );

export async function exportStudioBanner(
  design: Design,
  images: string[],
  width: number,
  height: number,
) {
  const lines: StudioText[] = [];
  const backdrop = studioSvg(design, images, width, height, (line) => {
    lines.push(line);
    return "";
  });
  const overlays = await Promise.all(
    lines.map(async (line) => {
      const text =
        '<span foreground="' +
        line.ink +
        '" weight="' +
        (line.bold ? "bold" : "normal") +
        '">' +
        escape(printable(line.value)) +
        "</span>";
      let bitmap = await sharp({
        text: {
          text,
          font: "Geist " + Math.max(8, Math.round(line.size)),
          fontfile: textFont(),
          rgba: true,
        },
      })
        .png()
        .toBuffer({ resolveWithObject: true });
      const maxWidth = Math.max(1, Math.floor(line.width));
      if (bitmap.info.width > maxWidth) {
        bitmap = await sharp(bitmap.data)
          .resize({ width: maxWidth })
          .png()
          .toBuffer({ resolveWithObject: true });
      }
      return {
        input: bitmap.data,
        left: Math.max(
          0,
          Math.min(
            width - bitmap.info.width,
            Math.round(line.x - (line.centered ? bitmap.info.width / 2 : 0)),
          ),
        ),
        top: Math.max(
          0,
          Math.min(
            height - bitmap.info.height,
            Math.round(line.y - bitmap.info.height * 0.92),
          ),
        ),
      };
    }),
  );
  return sharp(Buffer.from(backdrop))
    .composite(overlays)
    .webp({ quality: 92 })
    .toBuffer();
}
