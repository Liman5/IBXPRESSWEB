export const finishes = {
  gold: "Or poli",
  chrome: "Chrome glacé",
  copper: "Cuivre",
  pearl: "Nacre",
  neon: "Néon",
  candy: "Mandarine 3D",
  editorial: "Éditorial ivoire",
  impact: "Affiche impact",
  outline: "Contour givré",
  digital: "Numérique mono",
};
export const motions = {
  lift: "Ascension",
  shine: "Reflet mobile",
  spring: "Rebond",
  sweep: "Glissement",
  still: "Fixe",
};
export type Finish = keyof typeof finishes;
export type Motion = keyof typeof motions;
// Highlight, face, bevel, light bounce and extrusion.
export const metal: Record<Finish, string[]> = {
  gold: ["#fffef3", "#ffdf80", "#d48a1d", "#fff7bd", "#7a3600"],
  chrome: ["#ffffff", "#a2dfff", "#597eb2", "#eaffff", "#21305a"],
  copper: ["#fff0da", "#ff9c6f", "#cf491b", "#ffd0a6", "#772409"],
  pearl: ["#ffffff", "#ffe7df", "#dc9c93", "#fff7e8", "#692e43"],
  neon: ["#e5ffff", "#65fff5", "#4995ec", "#c4ffff", "#3e1684"],
  candy: ["#fff8dc", "#ffcc62", "#ff7316", "#ffda7e", "#a62b04"],
  editorial: ["#fffefa", "#f0e5d2", "#bba17a", "#fdf3dc", "#35271e"],
  impact: ["#fff4ee", "#ffc44a", "#ff6a17", "#ffdf6d", "#742307"],
  outline: ["#f5ffff", "#9eefff", "#3bb7f9", "#e3fbff", "#092538"],
  digital: ["#ebfff8", "#7effb8", "#458aef", "#d9e9ff", "#15204d"],
};
export const direction: Record<
  string,
  [string, string, string, Finish, Motion]
> = {
  shopper: ["Le style en tête", "#381308", "#ff7823", "candy", "spring"],
  tech: ["Futur immédiat", "#040f28", "#69ddff", "chrome", "shine"],
  fashion: ["Duo de style", "#1b100e", "#f2ae47", "gold", "lift"],
  orbit: ["En orbite", "#531e13", "#ffb270", "copper", "spring"],
  beauty: ["Éclat nacré", "#461227", "#ffc1c5", "pearl", "shine"],
  home: ["Maison solaire", "#2b1a0c", "#ffd295", "gold", "lift"],
  delivery: ["En chemin", "#112222", "#ff9939", "candy", "sweep"],
  event: ["Le grand rendez-vous", "#450604", "#ffb234", "gold", "spring"],
  gold: ["Édition prestige", "#100f10", "#fcce71", "gold", "shine"],
  mix: ["À chacun son style", "#121c49", "#73e3ff", "neon", "sweep"],
};
export function splitTitle(value: string) {
  const text = value.trim().toUpperCase();
  if (text.length <= 12) return [text];
  const lines: string[] = [];
  let current = "";
  const goal = Math.ceil(
    text.length / Math.min(3, Math.ceil(text.length / 12)),
  );
  for (const word of text.split(/\s+/)) {
    if (
      current &&
      current.length + word.length > goal + 2 &&
      lines.length < 2
    ) {
      lines.push(current);
      current = "";
    }
    current = (current + " " + word).trim();
  }
  return [...lines, current];
}
function escape(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
type Layer = {
  dy: number;
  dx?: number;
  stroke: number | "face";
  strokeWidth: number;
  fill: number | "face" | "none";
};
type TypeStyle = {
  family: "serif" | "sans-serif" | "monospace";
  weight: 600 | 700 | 800 | 900;
  italic: boolean;
  spacing?: number;
  widthFactor?: number;
  layers: Layer[];
  stops: [number, number][];
};
const beveled: Layer[] = [
  { dy: 12, stroke: 4, strokeWidth: 7, fill: 4 },
  { dy: 7, stroke: 0, strokeWidth: 4, fill: 4 },
  { dy: 0, stroke: 1, strokeWidth: 1, fill: "face" },
];
const reflective: [number, number][] = [[0,0],[42,1],[51,2],[56,3],[100,1]];
const classic: TypeStyle = { family: "sans-serif", weight: 900, italic: true, layers: beveled, stops: reflective };
const vintage: TypeStyle = { ...classic, family: "serif", italic: false };
/** Different letterforms, outlines and dimensional treatments, not just colors. */
export const typography: Record<Finish, TypeStyle> = {
  gold: vintage,
  chrome: classic,
  copper: classic,
  pearl: vintage,
  neon: classic,
  candy: classic,
  // Elegant editorial serif: slender, tracked, only a fine outline and soft shadow.
  editorial: {
    family: "serif", weight: 600, italic: false, spacing: 2, widthFactor: 1.06,
    layers: [
      { dy: 4, stroke: 4, strokeWidth: 3, fill: 4 },
      { dy: 0, stroke: 4, strokeWidth: 1.4, fill: "face" },
    ],
    stops: [[0,0],[100,1]],
  },
  // Upright poster type: thick offset print silhouette, no reflective bevel.
  impact: {
    family: "sans-serif", weight: 900, italic: false, spacing: -0.5, widthFactor: 1.06,
    layers: [
      { dy: 9, dx: 5, stroke: 4, strokeWidth: 9, fill: 4 },
      { dy: 0, stroke: 4, strokeWidth: 4.5, fill: "face" },
    ],
    stops: [[0,3],[100,2]],
  },
  // Hollow, icy double contour: a dark outer keyline behind a luminous inner stroke.
  outline: {
    family: "sans-serif", weight: 800, italic: false, spacing: 2.5, widthFactor: 1.05,
    layers: [
      { dy: 0, stroke: 4, strokeWidth: 11, fill: "none" },
      { dy: 0, stroke: "face", strokeWidth: 4.5, fill: "none" },
    ],
    stops: [[0,0],[48,1],[100,2]],
  },
  // Pixel-inspired mono lettering: upright, spaced cells with a two-axis offset.
  digital: {
    family: "monospace", weight: 700, italic: false, spacing: 1.6, widthFactor: 1.12,
    layers: [
      { dy: 7, dx: -4, stroke: 4, strokeWidth: 2, fill: 4 },
      { dy: 0, stroke: 4, strokeWidth: 2, fill: "face" },
    ],
    stops: [[0,0],[46,1],[52,3],[100,2]],
  },
};
export function lettering(c: {
  title: string;
  finish: Finish;
  typeSize: number;
}) {
  // An older app or a damaged cache must not crash the screen on a new enum.
  const finish = Object.hasOwn(typography, c.finish) ? c.finish : "candy";
  const style = typography[finish];
  const colors = metal[finish];
  const lines = splitTitle(c.title);
  const typeSize = Number.isFinite(c.typeSize) ? Math.max(65, Math.min(115, c.typeSize)) : 100;
  const width = 720;
  const height = lines.length * 116 + 38;
  const paint = (value: Layer["fill"]) =>
    value === "face" ? "url(#face)" : value === "none" ? "none" : colors[value];
  const text = lines
    .map((line, i) => {
      const chars = [...line];
      const units = chars.reduce(
        (s, ch) =>
          s + ("I1'. ".includes(ch) ? 0.43 : "WMO".includes(ch) ? 1.08 : 0.81),
        0,
      ) * (style.widthFactor ?? 1);
      const spacing = Math.max(0, style.spacing ?? 0) * Math.max(0, chars.length - 1);
      const size = Math.min(
        (118 * typeSize) / 100,
        (650 - spacing) / Math.max(1, units),
        119,
      );
      const y = i * 116 + 112;
      return style.layers
        .map((layer) =>
            '<text x="' + (360 + (layer.dx ?? 0)) + '" y="' +
            (y + layer.dy) +
            '" text-anchor="middle" font-family="' +
            style.family +
            '" font-size="' +
            Math.max(1, size) +
            '" font-weight="' + style.weight + '" font-style="' +
            (style.italic ? "italic" : "normal") +
            (style.spacing ? '" letter-spacing="' + style.spacing : "") +
            '" stroke-linejoin="round" stroke="' +
            paint(layer.stroke) +
            '" stroke-width="' +
            layer.strokeWidth +
            '" fill="' +
            paint(layer.fill) +
            '">' +
            escape(line) +
            "</text>",
        )
        .join("");
    })
    .join("");
  const xml =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 ' +
    height +
    '" width="720" height="' +
    height +
    '"><defs><linearGradient id="face" x1="0%" y1="0%" x2="0%" y2="100%">' +
    style.stops
      .map(([offset,k]) =>
          '<stop offset="' + offset + '%" stop-color="' + colors[k] + '"/>',
      )
      .join("") +
    "</linearGradient></defs>" +
    text +
    "</svg>";
  return { xml, ratio: width / height, height };
}
