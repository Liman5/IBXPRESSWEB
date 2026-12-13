import { commercialCard, themes, type CommercialData } from "./commercialCard";
export const templates = {
  deals: ["IBXpress Deals", "promo", "#b32339"],
  shock: ["Prix choc", "exceptional", "#c41532"],
  flash: ["Vente flash", "flash", "#c14d0a"],
  best: ["Top ventes", "best", "#794601"],
  rating: ["Mieux notés", "price", "#5B21A8"],
  fresh: ["Nouveautés", "fresh", "#185099"],
  gadgets: ["Nouveaux gadgets", "featured", "#493995"],
  shipping: ["Livraison offerte", "shipping", "#09633f"],
  exclusive: ["Exclusivités", "exclusive", "#865005"],
  mix: ["Notre sélection", "special", "#4930a0"],
} as const;
export type CampaignKind = keyof typeof templates;
export type CampaignConfig = {
  id: string;
  title: string;
  kind?: string;
  enabled?: boolean;
  starts?: string;
  ends?: string;
  productIds?: string[];
  manual?: boolean;
  image?: string | null;
  tone?: string;
  link?: string | null;
  animate?: boolean;
  autoScroll?: boolean;
  subtitle?: string | null;
};
export const defaults = Object.entries(templates).map(
  ([kind, [title, , tone]]) => ({ id: "ibx-" + kind, title, tone, kind }),
);
type Product = CommercialData & {
  id: string;
  price: number;
  originalPrice?: number;
  category?: string;
  stock?: number;
  totalStock?: number;
  sold?: number;
  rating?: number;
  reviewCount?: number;
  badges?: { presetId: string; text: string }[];
  image?: string;
  images?: string[];
  isDemo?: boolean;
  createdAt?: string | null;
};
export function campaigns<T extends Product>(
  products: T[],
  configs: CampaignConfig[],
  now = Date.now(),
) {
  const data = products
    .filter(
      (p) =>
        !p.isDemo &&
        (p.image || p.images?.[0]) &&
        (p.totalStock ?? p.stock) !== 0,
    )
    .map((p) => ({ p, c: commercialCard(p, now) }));
  return configs.flatMap((config) => {
    if (
      config.enabled === false ||
      (config.starts && !(Date.parse(config.starts) <= now)) ||
      (config.ends && !(Date.parse(config.ends) > now))
    )
      return [];
    const kind = (
      config.kind && Object.hasOwn(templates, config.kind) ? config.kind : "mix"
    ) as CampaignKind;
    const [, key, tone] = templates[kind];
    const ids = config.productIds ?? [];
    const list = data
      .filter(({ p, c }) => {
        if (config.manual && !ids.includes(p.id)) return false;
        const has = (id: string) => p.badges?.some((b) => b.presetId === id);
        switch (kind) {
          case "deals":
            return c.discount > 0;
          case "shock":
            return c.discount > 0;
          case "best":
            return Number(p.sold) > 0;
          case "rating":
            return Number(p.reviewCount) > 0 && Number(p.rating) > 0;
          case "flash":
            return c.kind === "flash" && Boolean(p.flashEnd && p.flashEnd > now);
          case "shipping":
            return c.shipping;
          case "gadgets":
            return (
              has("new_arrival") &&
              /electron|phone|informat|gadget|computer/i.test(p.category ?? "")
            );
          case "fresh":
            return has("new_arrival");
          case "exclusive":
            return has("exclusive");
          default:
            return true;
        }
      })
      .map(({ p }) => p);
    if (kind === "best") list.sort((a, b) => Number(b.sold) - Number(a.sold));
    else if (kind === "rating")
      list.sort(
        (a, b) =>
          Number(b.rating) - Number(a.rating) ||
          Number(b.reviewCount) - Number(a.reviewCount),
      );
    else if (config.manual)
      list.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    const external =
      !config.kind &&
      config.link &&
      /^(?:\/(?!\/)|https?:\/\/)/i.test(config.link)
        ? config.link
        : null;
    if (!list.length && !external) return [];
    return [
      {
        ...config,
        kind,
        tone: config.tone || tone,
        theme: themes[key],
        products:
          kind === "best" ? list.map((p, i) => ({ ...p, rank: i + 1 })) : list,
        external,
      },
    ];
  });
}
export function filterCampaign<T extends Product>(
  items: T[],
  category: string,
  sort: string,
) {
  const list = items.filter((p) => !category || p.category === category);
  return sort === "price"
    ? list.sort((a, b) => commercialCard(a).price - commercialCard(b).price)
    : sort === "rating"
      ? list.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0))
      : list;
}
