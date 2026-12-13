import path from "node:path";
import sharp from "sharp";
import { studioSvg, type Design, type StudioText } from "./studio";

// Geist est distribué par la version de Next.js déjà installée.
const bundledFont = path.join(process.cwd(), "node_modules", "next", "dist", "compiled", "@vercel", "og", "Geist-Regular.ttf");
const textFont = () => process.env.IBX_ADS_FONT_FILE || bundledFont;
const escape = (value: string) => value.replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;",
})[char] ?? char);

export async function exportStudioBanner(design: Design, images: string[], width: number, height: number) {
  const lines: StudioText[] = [];
  const backdrop = studioSvg(design, images, width, height, (line) => {
    lines.push(line);
    return "";
  });
  const overlays = await Promise.all(lines.map(async (line) => {
    const text = '<span foreground="' + line.ink + '" weight="' + (line.bold ? "bold" : "normal") + '">' +
      escape(line.value.normalize("NFC").replace(/[\p{Cc}]/gu, " ").trim()) + '</span>';
    let bitmap = await sharp({ text: {
      text, font: "Geist " + Math.max(8, Math.round(line.size)), fontfile: textFont(), rgba: true,
    } }).png().toBuffer({ resolveWithObject: true });
    const maxWidth = Math.max(1, Math.floor(line.width));
    if (bitmap.info.width > maxWidth) {
      bitmap = await sharp(bitmap.data).resize({ width: maxWidth }).png().toBuffer({ resolveWithObject: true });
    }
    return {
      input: bitmap.data,
      left: Math.max(0, Math.min(width - bitmap.info.width, Math.round(line.x - (line.centered ? bitmap.info.width / 2 : 0)))),
      top: Math.max(0, Math.min(height - bitmap.info.height, Math.round(line.y - bitmap.info.height * 0.92))),
    };
  }));
  return sharp(Buffer.from(backdrop)).composite(overlays).webp({ quality: 92 }).toBuffer();
}
