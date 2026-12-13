export const FAMILIES = [
  "Technologie",
  "Promotions",
  "Mode",
  "Maison",
  "Alimentation",
  "Commerce général"
] as const;

const entries = [
  ["T01", "Tech Horizon", "split", "#0B2C78", "#2667E8", "#FFFFFF", "circuit"],
  ["T02", "Digital Focus", "center", "#EAF3FF", "#225BB2", "#122C54", "rings"],
  ["T03", "Future Edition", "diagonal", "#121636", "#6349C7", "#FFFFFF", "circuit"],
  ["B01", "Smart Minimal", "editorial", "#F3F6FA", "#334155", "#15243A", "frame"],
  ["P01", "Prix Choc", "price", "#9A241B", "#EC511A", "#FFFFFF", "tickets"],
  ["P02", "Flash Deal", "diagonal", "#7F231F", "#D93826", "#FFFFFF", "clock"],
  ["P03", "Super Offre", "grid", "#FFF1DA", "#B84118", "#732414", "tickets"],
  ["L01", "Discount Premium", "menu", "#22201C", "#96733C", "#FFEBBF", "frame"],
  ["M01", "Fashion Editorial", "editorial", "#F6E9DD", "#915A46", "#402820", "frame"],
  ["M02", "Urban Style", "diagonal", "#DFEBCF", "#394938", "#162818", "stripes"],
  ["M03", "Élégance", "center", "#F9EAF1", "#754B65", "#412F39", "rings"],
  ["B03", "Collection Signature", "gallery", "#F0DEF0", "#864776", "#4C2345", "frame"],
  ["H01", "Home Comfort", "panorama", "#EDE6DA", "#836A4D", "#312B21", "frame"],
  ["H02", "Luxury Interior", "split", "#27382F", "#9A7748", "#F9F0DF", "rings"],
  ["H03", "Natural Living", "gallery", "#E6EBD9", "#66704A", "#263F30", "leaves"],
  ["B02", "Modern Habitat", "grid", "#EDF1F5", "#3E657D", "#23384B", "stripes"],
  ["F01", "Fresh Market", "panorama", "#18432E", "#397455", "#FFFFFF", "leaves"],
  ["F03", "Gourmet", "menu", "#30221E", "#9C6334", "#FFF2DD", "frame"],
  ["F02", "Food Express", "price", "#FFE8CB", "#AC3B1E", "#601C11", "tickets"],
  ["L03", "Saveurs Locales", "gallery", "#563428", "#AF7445", "#FFEFD2", "leaves"],
  ["S01", "Business Premium", "split", "#173152", "#2A6C9F", "#FFFFFF", "store"],
  ["L02", "Boutique Signature", "editorial", "#F8F4EA", "#705A3B", "#382918", "frame"],
  ["S02", "Essential", "center", "#E7EEF2", "#39586F", "#203644", "rings"],
  ["S03", "Modern Commerce", "grid", "#DBECEB", "#286760", "#173E3A", "store"],
] as const;
export const STUDIO_VERSION = 1;
export const STUDIO_RULES =
  "Les publicités IBXpress doivent présenter des images nettes, des textes lisibles et des informations commerciales exactes. IBXpress peut refuser ou retirer une création non conforme. Les conditions de remboursement en vigueur s’appliquent.";

export const templates = entries.map(
  ([id, name, layout, background, accent, ink, motif], index) => ({
    id,
    name,
    layout,
    background,
    accent,
    ink,
    motif,
    family: FAMILIES[Math.floor(index / 4)],
  }),
);
export type Design = {
  templateId: string;
  title: string;
  subtitle: string;
  offer: string;
  cta: string;
  background?: string;
  accent?: string;
  ink?: string;
  transparent?: boolean;
  position?: number;
  showPrice?: boolean;
};
export function escapeXml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[c] || "",
  );
}
const color = (value: unknown, fallback: string) =>
  typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
const shorten = (value: string, n: number) =>
  Array.from(value).length > n
    ? Array.from(value)
        .slice(0, n - 1)
        .join("") + "…"
    : value;
const maps = {
  split: [57, 3, 41, 94, 2, 41, 53],
  center: [35, 28, 30, 42, 5, 13, 90],
  diagonal: [49, 8, 46, 84, 6, 46, 41],
  price: [50, 11, 43, 78, 7, 31, 41],
  editorial: [3, 4, 53, 92, 60, 43, 36],
  grid: [49, 18, 47, 65, 6, 38, 38],
  panorama: [29, 0, 71, 100, 4, 41, 38],
  gallery: [51, 8, 45, 84, 6, 36, 40],
  menu: [51, 6, 45, 88, 6, 29, 40],
} as const;
const marks = {
  circuit:
    '<path d="M0 160h185l110-110h175m-470 350h190l90-90h100m330 235h220l70-70" fill="none" stroke-width="4"/>',
  rings:
    '<circle cx="660" cy="265" r="225" fill="none" stroke-width="12"/><circle cx="660" cy="265" r="280" fill="none" stroke-width="3"/>',
  tickets: '<path d="M410 0l160 600h100L500 0Zm390 0l150 600h50L850 0Z"/>',
  clock:
    '<circle cx="850" cy="120" r="71" fill="none" stroke-width="12"/><path d="M850 80v44l34 21m-60-112h52" fill="none" stroke-width="10"/>',
  frame:
    '<rect x="27" y="24" width="946" height="552" rx="12" fill="none" stroke-width="3"/>',
  stripes: '<path d="M435 0h85L360 600h-95zm470 0h28L780 600h-35z"/>',
  leaves:
    '<path d="M80 600Q50 190 290 65 335 340 80 600m800 0q-100-240 50-410 105 235-50 410"/>',
  store:
    '<path d="M0 0h1000v75H0zM50 0v110m130-110v110m130-110v110m130-110v110m130-110v110m130-110v110m130-110v110m130-110v110" stroke-width="15"/>',
};
export type StudioText = { value: string; x: number; y: number; size: number; width: number; ink: string; centered: boolean; bold: boolean };

export function studioSvg(
  design: Design,
  images: string[],
  width: number,
  height: number,
  paintText?: (line: StudioText) => string,
) {
  const template =
    templates.find((t) => t.id === design.templateId) ?? templates[0];
  const background = color(design.background, template.background),
    accent = color(design.accent, template.accent),
    ink = color(design.ink, template.ink);
  const [ix, iy, iw, ih, tx, ty, tw] = maps[template.layout];
  const stacked = template.layout === "grid" || template.layout === "gallery";
  const centered = template.layout === "center";
  const serif = ["editorial", "menu"].includes(template.layout);
  const size = Math.min(64, height * 0.119, width * 0.085);
  const labelSize = Math.max(10, size * 0.57);
  const step = size * (template.layout==="split" ? .93 : 1.12);
  const textX = width * (centered ? 0.5 : tx / 100);
  const textY = (height * ty) / 100;
  const photoList = images.filter(Boolean).slice(0, stacked ? 3 : 1);
  const box = (width * iw) / 100;
  const frameWidth = stacked && photoList.length > 1 ? box * 0.62 : box;
  const price = design.showPrice !== false ? design.offer : "";
  const cta = shorten(design.cta, 24);
  const ctaY = centered
    ? height * 0.9
    : Math.min(height * 0.89, textY + step * (price ? 3.05 : 2.15));
  const titleLimit = Math.max(12,Math.floor((width*tw/100)/(size*.29)));
  const reference = "ads-" + template.id + "-" + width + "-" + height + "-";
  const photoAlign =
    design.position === 0
      ? "xMinYMid"
      : design.position === 2
        ? "xMaxYMid"
        : "xMidYMid";
  const opacity = template.layout === "panorama" ? 0.93 : 1;
  const frame = (
    x: number,
    y: number,
    w: number,
    h: number,
    src: string,
    index: number,
  ) => {
    const radius = Math.min(w, h) * 0.075;
    return `<clipPath id="${reference}${index}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}"/></clipPath>
  ${design.transparent ? "" : `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}" fill="#ffffff"/>`}
  <image x="${x}" y="${y}" width="${w}" height="${h}" href="${escapeXml(src)}" preserveAspectRatio="${photoAlign} meet" clip-path="url(#${reference}${index})"/>`;
  };
  const bit = photoList
    .map((src, index) => {
      const x = (width * ix) / 100,
        y = (height * iy) / 100,
        h = (height * ih) / 100;
      if (index === 0) return frame(x, y, frameWidth, h, src, index);
      const rest = box - frameWidth - size * 0.15;
      const smallH = photoList.length === 2 ? h : (h - size * 0.15) / 2;
      return frame(
        x + frameWidth + size * 0.15,
        y + (index - 1) * (smallH + size * 0.15),
        rest,
        smallH,
        src,
        index,
      );
    })
    .join("");
  const buttonWidth = Math.min(
    (width * tw) / 100,
    Math.max(width * tw / 100 * .98, cta.length * labelSize * .72),
  );
  const buttonX = centered ? textX - buttonWidth / 2 : textX;
  const line = (value: string, x: number, y: number, size: number, width: number, ink: string, centered: boolean, bold = false) => {
    if (!value.trim()) return "";
    value=value.normalize("NFC").replace(/[\p{Zs}\p{Cc}]/gu," ");
    size=Math.min(size,width/(Math.max(1,Array.from(value).length)*.56));
    if (paintText) return paintText({ value, x, y, size, width, ink, centered, bold });
    return '<text x="' + x + '" y="' + y + '" text-anchor="' + (centered ? "middle" : "start") +
      '" font-family="' + (serif ? "Georgia,serif" : "sans-serif") + '" font-size="' + size +
      '" font-weight="' + (bold ? 700 : 400) + '" fill="' + ink + '">' + escapeXml(value) + '</text>';
  };
  const column = width * tw / 100;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
 <rect width="100%" height="100%" fill="${background}"/><g transform="scale(${width / 1000} ${height / 600})" fill="${accent}" stroke="${accent}" opacity=".18">${marks[template.motif]}</g>
 ${bit}
 ${template.layout === "panorama" ? `<rect width="${width * 0.43}" height="${height}" fill="${background}" opacity="${opacity}"/>` : ""}
 ${line(shorten(design.title, titleLimit), textX, textY, size, column, ink, centered, true)}
 ${line(shorten(design.subtitle, titleLimit * 2), textX, textY + step * 0.74, labelSize, column, ink, centered)}
 ${price ? line(price, textX, centered ? height * 0.78 : textY + step * 1.55, size * (template.layout === "price" ? 1.08 : 0.69), column, ink, centered, true) : ""}
 ${cta ? `<rect x="${buttonX}" y="${ctaY - size * 0.62}" width="${buttonWidth}" height="${size * 0.9}" rx="${size * 0.23}" fill="${accent}"/>${line(cta, buttonX + buttonWidth * .45, ctaY, labelSize * 0.82, buttonWidth * .77, "#ffffff", true, true)}<path transform="translate(${buttonX+buttonWidth*.87} ${ctaY-size*.18}) scale(${size*.017})" d="M-10 0H9M2 -7L9 0L2 7" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>` : ""}
</svg>`;
}

export function placementSvg(code: string) {
  const positions: Record<string, number> = {
    HOME_HERO: 16,
    HOME_SECONDARY: 37,
    PRODUCT_BANNER: 45,
    SHOP_BANNER: 21,
    MOBILE_HERO: 14,
    HOME_PREMIUM: 12,
    CATEGORY_MAIN: 20,
    CATEGORY_BANNER: 20,
    CATEGORY_INLINE: 44,
    CATEGORY_SIDE: 44,
  };
  const y = positions[code] ?? 24;
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 52 70" width="52" height="70"><rect x="2" y="1" width="48" height="68" rx="7" fill="#fff" stroke="#cad4e3"/><path d="M8 10h36M8 60h36" stroke="#dfe6ed" stroke-width="3"/><rect x="8" y="17" width="36" height="12" rx="2" fill="#ebeff5"/><rect x="8" y="31" width="16" height="25" rx="2" fill="#ebeff5"/><rect x="28" y="31" width="16" height="25" rx="2" fill="#ebeff5"/><rect x="7" y="' +
    y +
    '" width="38" height="10" rx="2" fill="#e86a13"/><path d="M14 ' +
    (y + 5) +
    'h24" stroke="white" stroke-width="2" stroke-linecap="round"/></svg>'
  );
}

export type StudioTemplate = (typeof templates)[number];
export type TemplateOverrides = Record<
  string,
  {
    enabled?: boolean;
    order?: number;
    background?: string;
    accent?: string;
    ink?: string;
  }
>;
export function validateTemplateOverrides(input: unknown): TemplateOverrides {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const raw = input as Record<string, Record<string, unknown>>;
  return Object.fromEntries(
    templates.flatMap((template, index) => {
      const entry = raw[template.id];
      if (!entry || typeof entry !== "object") return [];
      return [
        [
          template.id,
          {
            enabled: entry.enabled !== false,
            order:
              typeof entry.order === "number" &&
              Number.isInteger(entry.order) &&
              entry.order >= 0 &&
              entry.order < 1000
                ? entry.order
                : index,
            background: color(entry.background, template.background),
            accent: color(entry.accent, template.accent),
            ink: color(entry.ink, template.ink),
          },
        ],
      ];
    }),
  );
}
export function configuredTemplates(input: unknown) {
  const overrides = validateTemplateOverrides(input);
  return templates
    .map((template, index) => ({
      ...template,
      ...overrides[template.id],
      order: overrides[template.id]?.order ?? index,
      enabled: overrides[template.id]?.enabled ?? true,
    }))
    .sort((a, b) => a.order - b.order);
}
