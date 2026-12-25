import type { Draft, Offer, PublicCampaign } from "./model";
import type { Finish } from "./art";

// Legacy drafts used a fixed SVG and stored the layer label as its text.
export const officialLogo = {
  text: "IBXpress",
  color: "#F97316",
  accent: "#000000",
  logo: { mode: "official" as "official" | "text" | "image", split: 3, background: "#ffffff", alpha: 100, radius: 19, gradient: false, to: "#ffb35e", outline: "#ffffff", shadow: "#27100b" },
  style: {},
};
export function logoContent(l?: Layer) {
  if (!l?.logo || l.logo.mode === "official") return officialLogo;
  return {text:l.text, color:l.color, accent:l.accent, logo:l.logo, style:l.style};
}
function escapeLogo(value: string) {
  return value.replace(/[\u0000-\u001f]/g, " ").replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}
export function logoSvg(l?: Layer) {
  const {text, color, accent, logo, style}: Pick<Layer,"text"|"color"|"accent"|"style"> & {logo: NonNullable<Layer["logo"]>} = logoContent(l);
  const chars = Array.from(text);
  const font = style.font || "sans-serif";
  const weight = style.weight ?? 800;
  // The view box grows with the lettering. The image always fits the layer.
  const units = chars.reduce((sum,c) => sum + (font === "monospace" ? 0.64 :
    /[ilI .,'!|]/.test(c) ? 0.4 : /[MW@%œ]/.test(c) || c.codePointAt(0)! > 0x2ff ? 1.15 :
    /[A-Z]/.test(c) ? 0.84 : 0.71), 0);
  const width = text === "IBXpress" && font === "sans-serif" && !style.italic && weight === 800
    ? 248 : Math.max(70,Math.ceil(units * 49 + (style.italic ? 42 : 28)));
  const left = escapeLogo(chars.slice(0,logo.split).join(""));
  const right = escapeLogo(chars.slice(logo.split).join(""));
  const defs = logo.gradient ? `<defs><linearGradient id="paper" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0" stop-color="${logo.background}"/><stop offset="1" stop-color="${logo.to}"/></linearGradient></defs>` : "";
  const edge = style.edge ?? 0;
  const depth = style.depth ?? 0;
  const line = (ink: string) => `<text x="${width/2}" y="47" font-family="${font}" font-size="49" font-weight="${weight}"${style.italic ? ' font-style="italic"' : ""} text-anchor="middle"${edge && !ink ? ' stroke="' + logo.outline + '" stroke-width="' + edge + '"' : ""}><tspan fill="${ink || color}">${left}</tspan><tspan fill="${ink || accent}">${right}</tspan></text>`;
  const shadow = depth ? `<g transform="translate(${depth/2} ${depth})" opacity="0.6">${line(logo.shadow)}</g>` : "";
  const paper = logo.alpha === 0 ? "" :
    `<rect width="${width}" height="70" rx="${logo.radius}" fill="${logo.gradient ? "url(#paper)" : logo.background}"${logo.alpha < 100 ? ' fill-opacity="' + logo.alpha / 100 + '"' : ""}/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="70" viewBox="0 0 ${width} 70">${defs}${paper}${shadow}${line("")}</svg>`;
}
export const signature = logoSvg();

// Compact slots in interactive scenes must never restore a hidden or deleted logo.
export function sceneLogo(plan: Score, frame: Scene, percent = 0) {
  return plan.layers.find(l => l.kind === "logo" && !l.hidden && l.opacity > 0 &&
    (!l.scene || l.scene === frame.id) && l.start <= percent && (percent < l.end || l.end === 100));
}
export const layerNames = {
  logo: "Logo IBXpress",
  title: "Titre principal",
  subtitle: "Sous-titre",
  text: "Lettrage",
  image: "Image ou personnage",
  product: "Produit",
  badge: "Badge",
  button: "Bouton",
  shape: "Forme",
  gradient: "Dégradé",
  timer: "Compte à rebours",
  decor: "Décoration",
  background: "Arrière-plan",
};
export const moves = {
  fade: "Fondu",
  zoom: "Zoom",
  turn: "Rotation",
  slide: "Glissement",
  reveal: "Révélation",
  float: "Flottement",
  open: "Ouverture",
  glow: "Lueur",
  bounce: "Rebond",
  cinema: "Cinématique",
  type: "Lettrage",
  number: "Chiffres",
  none: "Fixe",
};
export const sounds = {
  intro: "Lever de rideau",
  open: "Ouverture",
  product: "Apparition",
  deal: "Réduction",
  select: "Sélection",
  done: "Confirmation",
  velours: "Velours · instrumental",
  "gift-open": "Ouverture du coffret",
  "gift-product": "Apparition d’un article",
  "gift-all": "Révélation de la sélection",
  wheel: "Cliquetis de la roue",
  scratch: "Frottement de grattage",
  carousel: "Glissement du carrousel",
};
export const soundFile = (key: string) => "/campaigns/studio/" + key + (["gift-open","gift-product","gift-all","wheel","scratch","carousel"].includes(key) ? ".wav" : ".mp3");
export const roles = {
  intro: "Introduction",
  gate: "Interaction",
  product: "Présentation",
  deal: "Avantage",
  select: "Choix des articles",
  done: "Confirmation",
  free: "Scène libre",
};
export type Move = keyof typeof moves;
export type Cue = {
  src: string;
  volume: number;
  delay: number;
  length: number;
};
export type TypeOptions = {
  font?: "serif" | "sans-serif" | "monospace";
  weight?: number;
  tracking?: number;
  italic?: boolean;
  edge?: number;
  depth?: number;
  shadow?: string;
  face?: string;
  shine?: string;
  glint?: boolean;
};
export type Layer = {
  id: string;
  kind: keyof typeof layerNames;
  logo?: typeof officialLogo.logo;
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
  opacity: number;
  hidden: boolean;
  locked: boolean;
  text: string;
  src: string;
  rank: number;
  color: string;
  accent: string;
  finish: Finish;
  size: number;
  style: TypeOptions;
  move: Move;
  scene: string;
  start: number;
  end: number;
};
export type Scene = {
  id: string;
  name: string;
  role: keyof typeof roles;
  ms: number;
  text: string;
  image: string;
  color: string;
  rank: number;
  move: Move;
  transition: "fade" | "zoom" | "slide" | "none";
  trigger: "auto" | "tap";
  cue: Cue;
};
export type Score = {
  version: 1;
  layers: Layer[];
  scenes: Scene[];
  clock: "ring" | "number" | "bar" | "skip";
  corner: "tl" | "tr" | "bl" | "br";
  music: Cue;
  zone: string;
  repeat: "once" | "daily" | "weekly";
  window: number;
  zones: string[];
  thickness: number;
  density: number;
  alpha: number;
  scale: number;
  shift: number;
};
export type Design = Draft | PublicCampaign;
export const assetPath = (kind: string, t: string) =>
  "/campaigns/" +
  (kind === "launch" ? "" : "studio/" + kind + "-") +
  t +
  ".webp";
export function cue(src = "", length = 1200, volume = 32): Cue {
  return { src, length, volume, delay: 0 };
}
export function layer(
  kind: Layer["kind"],
  id: string,
  opts: Partial<Layer> = {},
): Layer {
  return {
    id,
    kind,
    x: 10,
    y: 40,
    w: 80,
    h: 15,
    angle: 0,
    opacity: 100,
    hidden: false,
    locked: false,
    text: layerNames[kind],
    src: "",
    rank: 0,
    color: "#ff7200",
    accent: "#ffdc84",
    finish: "gold",
    size: 100,
    style: {},
    move: "fade",
    scene: "",
    start: 0,
    end: 100,
    ...(kind === "logo" ? officialLogo : {}),
    ...opts,
  };
}
const launchDesign: Record<string, [number, number, number, number, string]> = {
  shopper: [4, 61, 85, -5, "Votre sélection mode"],
  tech: [6, 60, 88, 0, "La technologie à portée de main"],
  fashion: [4, 63, 92, 0, "COLLECTION  •  DUO"],
  orbit: [3, 53, 94, -7, "Mode   /   Son   /   Photo"],
  beauty: [4, 55, 92, 0, "Le rituel beauté"],
  home: [5, 59, 90, 0, "Des idées pour votre intérieur"],
  delivery: [5, 63, 90, -4, "Vos achats, jusqu’à vous"],
  event: [3, 57, 94, -3, "Les offres du moment"],
  gold: [6, 59, 88, 0, "La sélection prestige"],
  mix: [3, 62, 94, -6, "La sélection du moment"],
};
const stories: Record<string, [Move, Move, Move, string, string]> = {
  gift: [
    "cinema",
    "open",
    "bounce",
    "Une surprise vous attend",
    "Ouvrir le coffret",
  ],
  wheel: ["zoom", "turn", "float", "La roue découverte", "Faire tourner"],
  flash: ["slide", "glow", "number", "Le temps presse", "Voir la vente"],
  reveal: ["fade", "reveal", "slide", "Le rideau se lève", "Découvrir"],
  scratch: [
    "glow",
    "reveal",
    "zoom",
    "À vous de jouer",
    "Révéler sans gratter",
  ],
  carousel: ["turn", "slide", "float", "La galerie du moment", "Entrer"],
  confetti: ["bounce", "open", "turn", "C’est la fête", "Ouvrir le coffret"],
  best: [
    "cinema",
    "glow",
    "bounce",
    "Le podium des offres",
    "Voir le classement",
  ],
  low: ["float", "bounce", "slide", "Sélection petit budget", "Découvrir"],
  bundle: ["type", "zoom", "open", "À vous de composer", "Créer mon lot"],
};
export function scene(
  id: string,
  role: Scene["role"],
  ms: number,
  move: Move,
  text = "",
  sound = "",
  tap = false,
): Scene {
  return {
    id,
    name: roles[role],
    role,
    ms,
    move,
    text,
    image: "",
    color: "",
    rank: 0,
    transition: "fade",
    trigger: tap ? "tap" : "auto",
    cue: cue(sound, Math.min(1200, ms)),
  };
}
export function defaults(d: Design): Score {
  const launch = d.kind === "launch",
    popup = d.kind === "popup",
    festive = d.kind === "festive",
    widget = d.kind === "widget";
  const [x, y, w, angle, caption] = launchDesign[d.template] ?? [
    4,
    8,
    92,
    0,
    "",
  ];
  const [a, b, c, tag, action] = stories[d.template] ?? stories.gift;
  const gate = ["wheel", "gift", "confetti", "scratch"].includes(d.template);
  const lower = ["shopper", "fashion", "delivery", "mix"].includes(d.template);
  const layers = festive
    ? []
    : [
        layer("logo", "logo", {
          x: launch ? (lower ? 33 : 6) : widget ? 5 : 34,
          y: launch ? (lower ? y - 6 : 7) : 5,
          w: launch ? 34 : widget ? 25 : 32,
          h: launch ? 4.5 : 14,
          move: "fade",
        }),
        layer("title", "title", {
          x: launch ? x : widget ? 3 : 4,
          y: launch ? y : widget ? 20 : 20,
          w: launch ? w : widget ? 61 : 92,
          h: launch ? 21 : widget ? 58 : 24,
          angle: launch ? angle : widget ? -4 : 0,
          move: (
            {
              lift: "reveal",
              shine: "glow",
              spring: "bounce",
              sweep: "slide",
              still: "none",
            } as const
          )[d.motion],
        }),
        layer("subtitle", "subtitle", {
          text: caption,
          x: launch ? 7 : 4,
          y: launch ? y + 22 : widget ? 78 : 50,
          w: widget ? 59 : 86,
          h: launch ? 6 : 12,
          move: "slide",
          color: "#ffffff",
        }),
        ...(widget
          ? [
              layer("product", "product", {
                x: 65,
                y: 18,
                w: 30,
                h: 58,
                angle: 5,
                move: "float",
              }),
            ]
          : []),
        ...(d.art
          ? [layer("image", "art", { src: d.art, x: 68, y: 11, w: 25, h: 20 })]
          : []),
      ];
  const scenes = popup
    ? [
        scene("s1", "intro", 950, a, tag, "intro"),
        scene("s2", "gate", 850, b, action, "open", gate),
        scene("s3", "product", 1350, c, "", "product"),
        scene("s4", "deal", 1250, "number", "", "deal"),
        scene("s5", "select", 900, "reveal", "", "select", true),
        scene("s6", "done", 1800, "bounce", "Sélection ajoutée", "done", true),
      ]
    : [scene("s1", "free", launch ? d.duration : 3500, "fade")];
  return {
    version: 1,
    layers,
    scenes,
    clock: "skip",
    corner: "tr",
    zone: "Africa/Abidjan",
    repeat: "once",
    window: 60,
    music: cue("", 12000, 15),
    zones: [],
    thickness: 28,
    density: 6,
    alpha: 100,
    scale: 100,
    shift: 0,
  };
}
export function score(d: Design) {
  return d.studio ?? defaults(d);
}
// Runtime-only story adaptation. Never write the expanded sequence into a saved draft.
export function playbackScore(d: Design, count: number): Score {
  const base=score(d);
  if(d.kind!=="popup") return base;
  const gift=["gift","confetti"].includes(d.template);
  const productScenes=base.scenes.filter(f=>f.role==="product");
  const genericProduct=gift && productScenes.length===1 && productScenes[0].id==="s3" && productScenes[0].rank===0 && productScenes[0].cue.src==="product" && productScenes[0].cue.delay===0;
  const replace=(f: Scene, sound: string, ms: number, length: number): Scene=>({...f,ms,cue:{...f.cue,src:sound,length:Math.min(length,ms)}});
  const scenes=base.scenes.flatMap(f=>{
    if(genericProduct && f===productScenes[0] && count>0)
      return Array.from({length:Math.min(4,count)},(_,rank)=>({...replace(f,"gift-product",Math.max(1800,f.ms),720),id:"s3-p"+(rank+1),rank}));
    if(f.id==="s1"&&f.role==="intro"&&f.ms===950&&f.cue.src==="intro") return [{...f,ms:1600}];
    if(f.id==="s2"&&f.role==="gate"&&f.cue.src==="open"&&f.cue.delay===0){
      if(gift) return [replace(f,"gift-open",Math.max(1500,f.ms),1050)];
      if(d.template==="wheel") return [replace(f,"wheel",Math.min(4200,Math.max(2500,f.ms)),2500)];
      if(d.template==="scratch") return [replace(f,"scratch",Math.max(1800,f.ms),1200)];
      if(d.template==="carousel") return [replace(f,"carousel",Math.max(1800,f.ms),500)];
    }
    if(f.id==="s4"&&f.role==="deal"&&f.ms===1250&&f.cue.src==="deal")return [{...f,ms:1800}];
    if(f.id==="s5"&&f.role==="select"&&f.cue.src==="select"){
      if(gift)return [replace(f,"gift-all",Math.max(1500,f.ms),1150)];
      if(f.ms===900)return [{...f,ms:1500}];
    }
    return [f];
  });
  const repeats=scenes.filter(f=>f.id.startsWith("s3-p"));
  const layers=repeats.length ? base.layers.flatMap(l=>l.scene==="s3"?repeats.map(f=>({...l,id:l.id+"-p"+(f.rank+1),scene:f.id,...(l.kind==="product"&&l.rank===0?{rank:f.rank}:{})})): [l]) : base.layers;
  return {...base,scenes,layers};
}
export function mediaIds(s?: Score) {
  return s
    ? [
        ...new Set(
          [
            s.music.src,
            ...s.layers.map((l) => l.src),
            ...s.scenes.flatMap((f) => [f.image, f.cue.src]),
          ].filter((x) => x && !Object.hasOwn(sounds, x)),
        ),
      ]
    : [];
}
export const duration = (s: Score) =>
  s.scenes.reduce((sum, f) => sum + f.ms, 0);
export function caption(l: Layer, d: Design) {
  return l.kind === "title"
    ? d.title
    : l.kind === "subtitle"
      ? d.subtitle || l.text
      : l.kind === "button"
        ? l.text || d.action
        : l.text;
}
export function pointInTime(at: number, s: Score) {
  let start = 0;
  for (const [index, f] of s.scenes.entries()) {
    if (at < start + f.ms || index === s.scenes.length - 1)
      return {
        index,
        start,
        percent: Math.max(0, Math.min(100, (100 * (at - start)) / f.ms)),
      };
    start += f.ms;
  }
  return { index: 0, start: 0, percent: 0 };
}
export function zoneInput(value: string, zone: string) {
  if (!value) return "";
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("sv-SE", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(value))
      .map((p) => [p.type, p.value]),
  );
  return p.year + "-" + p.month + "-" + p.day + "T" + p.hour + ":" + p.minute;
}
export function fromZone(value: string, zone: string) {
  if (!value) return "";
  const t = Date.parse(value + ":00Z");
  let n = t;
  for (let i = 0; i < 3; i++)
    n += t - Date.parse(zoneInput(new Date(n).toISOString(), zone) + ":00Z");
  return new Date(n).toISOString();
}
export function inWindow(
  d: { starts: string; ends: string; studio?: Score },
  now: number,
) {
  if (
    !Number.isFinite(now)||(d.starts&&!(Date.parse(d.starts)<=now))||(d.ends&&!(Date.parse(d.ends)>now))
  )
    return false;
  const s = d.studio;
  if (!s || s.repeat === "once" || !d.starts) return true;
  const local = (iso: string) => Date.parse(zoneInput(iso, s.zone) + ":00Z");
  const period = s.repeat === "daily" ? 1440 : 10080;
  return (
    ((((local(new Date(now).toISOString()) - local(d.starts)) / 60000) %
      period) +
      period) %
      period <
    s.window
  );
}
export function overlaps(
  d: Draft & { id?: string },
  other: Draft & { id?: string },
) {
  if (
    !other.enabled ||
    !other.published ||
    (d.id && other.id === d.id) ||
    d.kind !== other.kind ||
    !d.pages.some((p) => other.pages.includes(p)) ||
    d.priority !== other.priority
  )
    return false;
  if (d.kind === "launch" && d.rotate && other.rotate) return false;
  if (d.kind === "widget" && d.slot !== other.slot) return false;
  if (
    d.kind === "festive" &&
    ![d.slot, ...(d.studio?.zones ?? [])].some((z) =>
      [other.slot, ...(other.studio?.zones ?? [])].includes(z),
    )
  )
    return false;
  const start = Math.max(
      Date.parse(d.starts) || 0,
      Date.parse(other.starts) || 0,
    ),
    end = Math.min(
      Date.parse(d.ends) || Infinity,
      Date.parse(other.ends) || Infinity,
    );
  if (start >= end) return false;
  if (
    (!d.studio || d.studio.repeat === "once") &&
    (!other.studio || other.studio.repeat === "once")
  )
    return true;
  for (const v of [d, other]) {
    const s = v.studio;
    if (!s || s.repeat === "once" || !v.starts) continue;
    const per = s.repeat === "daily" ? 86400000 : 604800000,
      base = Date.parse(zoneInput(v.starts, s.zone) + ":00Z"),
      i = Math.max(0, Math.floor((start - Date.parse(v.starts)) / per) - 1);
    for (let k = i; k < i + 10; k++) {
      const t = Math.max(
        start,
        Date.parse(
          fromZone(new Date(base + k * per).toISOString().slice(0, 16), s.zone),
        ),
      );
      if (t < end && inWindow(d, t) && inWindow(other, t)) return true;
    }
  }
  return false;
}

export function flare(accent: string) {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 96"><defs><linearGradient id="line"><stop stop-color="' +
    accent +
    '" stop-opacity="0"/><stop offset="50%" stop-color="' +
    accent +
    '"/><stop offset="100%" stop-color="' +
    accent +
    '" stop-opacity="0"/></linearGradient></defs><path fill="url(#line)" opacity=".58" d="M0 12Q115 116 360 24Q119 118 0 12M0 39Q180 109 360 41Q176 107 0 39"/><path fill="' +
    accent +
    '" d="M180 61L182 69L193 71L182 73L180 81L178 73L167 71L178 69Z"/></svg>'
  );
}
