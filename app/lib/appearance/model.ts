import { direction, type Motion, type Finish } from "./art";
export const templates = {
  launch: {
    shopper: "Shopping en ville",
    tech: "Électronique",
    fashion: "Duo mode",
    orbit: "Objets en orbite",
    beauty: "Beauté et accessoires",
    home: "Maison et décoration",
    delivery: "Livraison",
    event: "Grand événement",
    gold: "Collection noir et or",
    mix: "Shopping entre amis",
  },
  popup: {
    gift: "Coffret cadeau",
    wheel: "Roue découverte",
    flash: "Vente flash",
    reveal: "Révélation progressive",
    scratch: "Carte à gratter",
    carousel: "Carrousel",
    confetti: "Coffret de fête",
    best: "Meilleures réductions",
    low: "Petits prix",
    bundle: "Offres groupées",
  },
  festive: {
    christmas: "Guirlande de Noël",
    newyear: "Nouvel An",
    snow: "Neige légère",
    lantern: "Lanternes du Ramadan",
    party: "Festival commercial",
  },
  widget: {
    black: "Black Friday Premium",
    flash: "Vente flash",
    cyber: "Cyber Monday",
    outlet: "Déstockage exceptionnel",
    festival: "Festival des bonnes affaires",
  },
} as const;
export type Kind = keyof typeof templates;
export const sections = {
  launch: "Écrans de lancement",
  popup: "Pop-up de campagne",
  festive: "Effets festifs",
  widget: "Widgets commerciaux",
};
export const pages = {
  home: "Accueil",
  search: "Recherche",
  categories: "Catégories",
};
export const effects = {
  top: "Haut de l’écran",
  left: "Bord gauche",
  right: "Bord droit",
  bottom: "Bas de l’écran",
  status: "Bord de la barre d’état",
  header: "En-tête",
  search: "Barre de recherche",
  banner: "Bannière",
  card: "Cartes produits",
  commercial: "Zone commerciale",
};
export const slots = {
  search: "Sous la recherche",
  before: "Avant les catégories",
  after: "Après les catégories",
  between: "Entre catégories et produits",
  banner: "Sous la bannière",
  promo: "Espace promotionnel",
  middle: "Entre deux sections",
  bottom: "Au-dessus de la navigation",
};
export const modes = {
  discount: "Meilleures réductions",
  cheap: "Petits prix",
  promo: "Prix en promotion",
  flash: "Ventes flash",
  new: "Nouveautés",
  popular: "Populaires",
  ending: "Fin prochaine",
  manual: "Sélection manuelle",
  stock: "En stock",
  related: "Articles complémentaires",
};
export type Page = keyof typeof pages;
export type Draft = {
  studio?: import("./score").Score;
  finish: Finish;
  motion: Motion;
  typeSize: number;
  kind: Kind;
  template: string;
  title: string;
  subtitle: string;
  action: string;
  color: string;
  accent: string;
  published: boolean;
  enabled: boolean;
  starts: string;
  ends: string;
  priority: number;
  pages: Page[];
  slot: string;
  duration: number;
  transition: "fade" | "zoom" | "slide" | "none";
  intensity: number;
  speed: number;
  frequency: number;
  // Popup only: absent = legacy hourly cooldown; 0 = each opening; positive = total per account/device.
  maxViews?: number;
  rotate: boolean;
  destination: "cart" | "product" | "home" | "search" | "categories";
  mode: keyof typeof modes;
  min: number;
  max: number;
  discount: number;
  category: string;
  sellers: string[];
  ids: string[];
  limit: number;
  stock: number;
  from: string;
  until: string;
  image: string;
  art: string;
  poster: boolean;
};
export const productLimit = (kind: Kind) => kind === "popup" ? 24 : 12;
export type Campaign = Draft & { id: string; revision: number };
export type Offer = {
  id: string;
  name: string;
  price: number;
  original: number;
  image: string;
  choice: boolean;
  expires: number | null;
};
export type PublicCampaign = Omit<
  Campaign,
  | "published"
  | "enabled"
  | "sellers"
  | "category"
  | "from"
  | "until"
  | "min"
  | "max"
  | "stock"
  | "discount"
  | "mode"
  | "limit"
> & { products: Offer[] };
export type Asset = {
  previous_id?:string|null; archive_id?:string|null;created_at?:string;
  id: string;
  name: string;
  kind: Kind | "shared" | "audio";
  url: string;
  width: number;
  height: number;
  bytes: number;
};
export function positions(kind: Kind, targets: Page[]) {
  const options = kind === "widget" ? slots : effects;
  return Object.entries(options).filter(([key]) =>
    targets.every(
      (p) =>
        p === "home" ||
        (kind === "widget"
          ? ["search", "bottom"]
          : [
              "top",
              "left",
              "right",
              "bottom",
              "status",
              "header",
              "search",
              ...(p === "search" ? ["card"] : []),
            ]
        ).includes(key),
    ),
  );
}
export function preset(
  kind: Kind,
  template = Object.keys(templates[kind])[0],
): Draft {
  const [color, accent] = (
    {
      black: ["#171512", "#ffbd48"],
      gold: ["#160f0b", "#efca79"],
      cyber: ["#15153e", "#67f7fb"],
      flash: ["#991b32", "#ffda52"],
      outlet: ["#922d12", "#ffdcab"],
      festival: ["#502078", "#ffad59"],
      lantern: ["#053a38", "#ffcf66"],
      christmas: ["#135441", "#ee3842"],
      snow: ["#397697", "#b5dcff"],
      newyear: ["#251252", "#ffcf5a"],
    } as Record<string, string[]>
  )[template] ?? ["#231811", "#ff7519"];
  const design = kind === "launch" ? direction[template] : undefined;
  return {
    finish:
      design?.[3] ??
      (
        {
          cyber: "neon",
          flash: "impact",
          festival: "digital",
          outlet: "gold",
          black: "gold",
          gift: "gold",
          wheel: "pearl",
          scratch: "chrome",
          low: "impact",
          confetti: "digital",
          best: "gold",
          bundle: "pearl",
          reveal: "editorial",
          carousel: "chrome",
        } as Record<string, Finish>
      )[template] ??
      "candy",
    motion: design?.[4] ?? "lift",
    typeSize: 100,
    kind,
    template,
    title: design?.[0] ?? (kind==="widget"?({festival:"Festival",outlet:"Déstockage",black:"Black Friday",cyber:"Cyber Monday",flash:"Vente flash"} as Record<string,string>)[template]:undefined)??(templates[kind] as Record<string, string>)[template],
    subtitle: kind==="widget"?(template==="festival"?"DES BONNES AFFAIRES":template==="black"?"ÉDITION PREMIUM":template==="outlet"?"SÉLECTION EXCEPTIONNELLE":""):"",
    action: kind === "widget" ? "Voir les offres" : "Ajouter au panier",
    color: design?.[1] ?? color,
    accent: design?.[2] ?? accent,
    published: false,
    enabled: false,
    starts: "",
    ends: "",
    priority: 10,
    pages: ["home"],
    slot: kind === "widget" ? "banner" : "header",
    duration: kind === "launch" ? 5000 : 900,
    transition: "zoom",
    intensity: 6,
    speed: 1,
    frequency: kind === "popup" ? 0 : 24,
    ...(kind === "popup" ? { maxViews: 0 } : {}),
    rotate: true,
    destination: "cart",
    mode:
      template === "low"
        ? "cheap"
        : template === "best"
          ? "discount"
          : template === "flash"
            ? "flash"
            : "promo",
    min: 0,
    max: 0,
    discount: 0,
    category: "",
    sellers: [],
    ids: [],
    limit: kind === "popup" ? 12 : 6,
    stock: 1,
    from: "",
    until: "",
    image: "",
    art: "",
    poster: false,
  };
}
export function totals(products: Offer[]) {
  const original = products.reduce(
    (s, p) => s + Math.round(p.original * 100),
    0,
  );
  const price = products.reduce((s, p) => s + Math.round(p.price * 100), 0);
  return {
    original: original / 100,
    price: price / 100,
    saved: (original - price) / 100,
    percent: original
      ? Math.floor(((original - price) * 10000) / original) / 100
      : 0,
  };
}
export { inWindow as live } from "./score";
export function remaining(end: string, now: number) {
  const seconds = Math.max(0, Math.ceil((Date.parse(end) - now) / 1000));
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
}
