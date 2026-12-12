// Shared presentation contract for the web and mobile catalogues.
export const paths = {
  leaf: "M4 18Q0 4 21 3Q21 23 6 19M3 22l12-12m-5 5v-5",
  clock: "M21 13a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 2h6m-3 6v5l4 2",
  pin: "M12 22Q4 13 4 9a8 8 0 1 1 16 0q0 4-8 13M15 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  truck:
    "M2 6h12v11H8m-4 0H2m12-8h4l4 5v3h-2m-4 0h-2M1 10h6m-5 3h3m3 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0m12 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  box: "M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5V14",
  bolt: "M14 2 4 14h7l-1 8 10-13h-7z",
  trophy:
    "M6 3h12v6a6 6 0 0 1-12 0zM6 5H2q0 7 5 7m11-7h4q0 7-5 7m-5 3v5m-5 1h10",
  crown: "M3 6l5 5 4-8 4 8 5-5-2 11H5zM6 20h12",
  medal:
    "M4 2l5 8m11-8-5 8M9 2l3 5 3-5M19 15a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-9-1 2-2v6",
  tag: "M3 4l9-1 10 10-9 9L3 12zM9 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0m2 8 5-5",
  speaker:
    "M3 9h5l9-5v15l-9-5H3zM8 9v5m-3 0 2 6h3l-2-6m12-6 2-2m-2 6h2m-2 4 2 2",
  flame:
    "M12 22C2 22 1 12 8 7q-1 5 2 5Q15 7 12 2c10 6 12 20 0 20zm0 0q-5-3 1-8 4 5-1 8",
  rocket:
    "M7 13Q11 3 21 3q0 10-10 14zM9 9H5l-3 5 5-1m8 2v4l-5 3 1-5m-5 0-3 4m14-12a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  bag: "M4 8h16l1 13H3zM8 10V7a4 4 0 0 1 8 0v3M9 14q3 4 6 0",
  ticket:
    "M2 5h20v5a2 2 0 0 0 0 4v5H2v-5a2 2 0 0 0 0-4zM8 5v2m0 4v2m0 4v2m4-4 5-6m-5 0h.2m4.8 6h.2",
};

export type Glyph = keyof typeof paths;
function theme(
  icon: Glyph,
  fr: string,
  en: string,
  edge: string,
  start: string,
  end: string,
  ink: string,
) {
  return { icon, fr, en, edge, start, end, ink };
}

export const themes = {
  local: theme(
    "pin",
    "Produit local",
    "Local product",
    "#a3dbcd",
    "#ecfdf5",
    "#caf5e5",
    "#047857",
  ),
  eco: theme(
    "leaf",
    "Éco-responsable",
    "Eco-friendly",
    "#a3dbcd",
    "#edffe4",
    "#bef2c3",
    "#397314",
  ),
  craft: theme(
    "bag",
    "Fait main",
    "Handmade",
    "#f9becc",
    "#fff1f2",
    "#ffdadf",
    "#be2359",
  ),
  limited: theme(
    "clock",
    "Offre limitée",
    "Limited offer",
    "#fecaaa",
    "#fff1dd",
    "#ffddb7",
    "#ad4008",
  ),
  flash: theme(
    "bolt",
    "Vente flash",
    "Flash sale",
    "#ff8a39",
    "#ba3806",
    "#ed5808",
    "#fff",
  ),
  promo: theme(
    "tag",
    "Bonne affaire",
    "Deal",
    "#ffb7a5",
    "#fff2ec",
    "#ffdbd3",
    "#a72819",
  ),
  exceptional: theme(
    "ticket",
    "Prix choc",
    "Price drop",
    "#ed454f",
    "#ad102b",
    "#e22338",
    "#fff",
  ),
  exclusive: theme(
    "crown",
    "Offre exclusive",
    "Exclusive",
    "#d6aa52",
    "#fff4d3",
    "#efcb77",
    "#694300",
  ),
  sponsored: theme(
    "speaker",
    "Sponsorisé",
    "Sponsored",
    "#c6b6ef",
    "#f5f1ff",
    "#e1d6fe",
    "#56359a",
  ),
  best: theme(
    "trophy",
    "Top ventes",
    "Best seller",
    "#edc376",
    "#fff7dc",
    "#ffe2a2",
    "#824006",
  ),
  trend: theme(
    "flame",
    "Tendance",
    "Trending",
    "#ffc399",
    "#fff3e8",
    "#ffdbba",
    "#a33e0b",
  ),
  fresh: theme(
    "box",
    "Nouveau",
    "New arrival",
    "#bad8fa",
    "#eff8ff",
    "#d6eaff",
    "#185099",
  ),
  shipping: theme(
    "truck",
    "Livraison offerte",
    "Free shipping",
    "#9edbbf",
    "#ebfcf5",
    "#c8f3df",
    "#09633f",
  ),
  featured: theme(
    "rocket",
    "Coup de cœur",
    "Top pick",
    "#ccc5ff",
    "#f5f3ff",
    "#e6dfff",
    "#503b9d",
  ),
  price: theme(
    "medal",
    "Meilleur prix",
    "Best price",
    "#a2ded6",
    "#edfffc",
    "#cdf5ee",
    "#075c54",
  ),
  special: theme(
    "bag",
    "Offre spéciale",
    "Special offer",
    "#c0cfff",
    "#eff4ff",
    "#dce5ff",
    "#37478d",
  ),
};

export type CardVariant = {
  imageUrl?: string | null;
  price?: number | null;
  oldPrice?: number | null;
  stock?: number | null;
  isActive?: boolean | null;
  option1Value?: string | null;
  option2Value?: string | null;
  option3Value?: string | null;
};

export type CommercialData = {
  variants?: CardVariant[];
  isSponsored?: boolean;
  sponsoredUntil?: string | null;
  flashDiscount?: number;
  flashEnd?: number | null;
  freeShipping?: boolean;
  rank?: number;
  trending?: boolean;
  featured?: boolean;
};

export function flashDeadline(end?: string | null) {
  if (!end) return null;
  // seller_promos.end_date is inclusive through the last day (UTC).
  return Date.parse(
    /^\d{4}-\d\d-\d\d$/.test(end) ? end + "T23:59:59.999Z" : end,
  );
}

export function activeFlash(
  row: {
    promo_type?: string;
    is_active?: boolean;
    discount?: number;
    end_date?: string | null;
    min_order?: number;
    start_date?: string | null;
  },
  now = Date.now(),
) {
  return (
    row.promo_type === "flash" &&
    row.is_active === true &&
    Number(row.discount) > 0 &&
    Number(row.discount) <= 100 &&
    !Number(row.min_order) &&
    (!row.start_date || Date.parse(row.start_date) <= now) &&
    (flashDeadline(row.end_date) ?? Infinity) > now
  );
}

type Item = CommercialData & {
  price: number;
  originalPrice?: number | null;
  stock?: number;
  totalStock?: number;
  sold?: number;
  badges?: { presetId: string; text: string; animation?: string }[];
};

export function commercialCard(product: Item, now = Date.now()) {
  const active = (product.variants ?? []).filter((v) => v.isActive !== false);
  const tracksStock = active.some((v) => Number(v.stock) > 0);
  const choices = active.filter(
    (v) => Number(tracksStock ? v.stock : product.stock) > 0,
  );
  const lowest = choices.reduce<CardVariant | undefined>(
    (best, v) =>
      !best || (v.price ?? product.price) < (best.price ?? product.price)
        ? v
        : best,
    undefined,
  );
  const price = lowest?.price ?? product.price;
  const before =
    lowest?.oldPrice ??
    (price === product.price ? product.originalPrice : null);
  const oldPrice = before && before > price && price >= 0 ? before : null;
  const discount = oldPrice
    ? Math.min(price > 0 ? 99 : 100, Math.round((1 - price / oldPrice) * 100))
    : 0;
  const badges = Array.isArray(product.badges) ? product.badges : [];
  const has = (id: string) => badges.some((b) => b.presetId === id);
  const sponsorEnd = product.sponsoredUntil
    ? Date.parse(product.sponsoredUntil)
    : Infinity;
  const sponsored = product.isSponsored === true && sponsorEnd > now;
  const flash =
    has("flash_sale") &&
    Number(product.flashDiscount) > 0 &&
    (product.flashEnd ?? Infinity) > now;
  const shipping = product.freeShipping === true && has("free_delivery");
  const best =
    Number(product.sold) > 0 &&
    Number.isInteger(product.rank) &&
    Number(product.rank) > 0;
  const other = badges.find((b) =>
    ["local_product", "handmade", "eco_friendly", "special_offer"].includes(
      b.presetId,
    ),
  );

  function primary() {
    if (flash) return "flash";
    if (discount > 0 && has("exceptional")) return "exceptional";

    if (has("exclusive")) return "exclusive";
    if (sponsored) return "sponsored";
    if (best) return "best";
    if (discount > 0) return "promo";
    if (product.trending || has("trending")) return "trend";
    if (shipping) return "shipping";
    if (has("new_arrival")) return "fresh";
    if (product.featured || has("top_pick")) return "featured";
    if (has("best_price")) return "price";
    if (other) return "special";
    return null;
  }
  const kind = primary();
  const secondary = badges.find(
    (b) =>
      (b.presetId === "new_arrival" && kind !== "fresh") ||
      (b.presetId === "top_pick" && kind !== "featured") ||
      (b.presetId === "best_price" && kind !== "price"),
  );
  const extra =
    secondary?.presetId === "new_arrival"
      ? themes.fresh
      : secondary?.presetId === "top_pick"
        ? themes.featured
        : secondary?.presetId === "best_price"
          ? themes.price
          : null;
  const expires = Math.min(
    sponsored ? sponsorEnd : Infinity,
    flash ? (product.flashEnd ?? Infinity) : Infinity,
  );
  const photos = [
    ...new Set(
      choices.map((v) => v.imageUrl).filter((url): url is string => !!url),
    ),
  ];
  const values = choices.map((v) =>
    [v.option1Value, v.option2Value, v.option3Value]
      .filter(Boolean)
      .join(" · "),
  );
  return {
    kind,
    extra,
    theme: kind ? themes[kind] : null,
    price,
    oldPrice,
    discount,
    choices,
    photos,
    values,
    needsChoice: active.length > 0,
    sponsored,
    shipping,
    expires,
    other,
    from: choices.some((v) => (v.price ?? product.price) !== price),
  };
}

export function footerText(
  card: ReturnType<typeof commercialCard>,
  product: Item,
  lang: "en" | "fr",
) {
  if (!card.theme) return "";
  const label = card.theme[lang];
  if (card.kind === "featured" && product.featured)
    return lang === "fr" ? "À la une" : "Featured";
  if (card.kind === "flash") return label + " −" + product.flashDiscount + "%";
  if (card.kind === "best" && product.rank)
    return label + " · Nº " + product.rank;
  if (card.kind === "special" && card.other) {
    const english: Record<string, string> = {
      local_product: "Local product",
      handmade: "Handmade",
      eco_friendly: "Eco-friendly",
    };
    return lang === "en"
      ? (english[card.other.presetId] ?? label)
      : card.other.text || label;
  }
  return label;
}

export function remaining(end: number, now: number) {
  const minutes = Math.max(0, Math.ceil((end - now) / 60000));
  const hours = Math.floor(minutes / 60);
  return hours + "h" + String(minutes % 60).padStart(2, "0");
}
export const badgeKinds: Record<string, keyof typeof themes> = {
  flash_sale: "flash",
  limited_time: "limited",
  low_stock: "trend",
  free_delivery: "shipping",
  new_arrival: "fresh",
  top_pick: "featured",
  best_price: "price",
  local_product: "local",
  handmade: "craft",
  eco_friendly: "eco",
  exclusive: "exclusive",
  exceptional: "exceptional",
  best_seller: "best",
};
export type Benefit = {
  theme: (typeof themes)[keyof typeof themes];
  text: string;
  animation?: string;
  special?: boolean;
  end?: number | null;
};
export function benefits(
  product: Item,
  lang: "fr" | "en",
  card = commercialCard(product),
): Benefit[] {
  const result: Benefit[] = [];
  const special =
    card.kind &&
    [
      "flash",
      "promo",
      "exceptional",
      "exclusive",
      "best",
      "sponsored",
    ].includes(card.kind);
  const badges = product.badges ?? [];
  if (special && card.theme) {
    const badge = badges.find((b) => badgeKinds[b.presetId] === card.kind);
    result.push({
      theme: card.theme,
      text:
        card.kind === "flash" && badge?.text && lang === "fr"
          ? badge.text
          : footerText(card, product, lang) +
            (card.kind === "exceptional" ? " −" + card.discount + "%" : ""),
      special: true,
      animation: badge?.animation,
      end: card.kind === "flash" ? product.flashEnd : null,
    });
  }
  for (const badge of badges) {
    const kind = badgeKinds[badge.presetId];
    if (
      !kind ||
      (special && kind === card.kind) ||
      ["best", "exclusive", "exceptional"].includes(kind)
    )
      continue;
    if (kind === "shipping" && !card.shipping) continue;
    if (kind === "flash" && card.kind !== "flash") continue;
    if (
      kind === "limited" &&
      (!product.flashEnd ||
        product.flashEnd <= Date.now() ||
        !product.flashDiscount)
    )
      continue;
    if (
      badge.presetId === "low_stock" &&
      !(
        Number(product.totalStock ?? product.stock) > 0 &&
        Number(product.totalStock ?? product.stock) <= 5
      )
    )
      continue;
    const theme = themes[kind];
    const text =
      lang === "fr"
        ? badge.text || theme.fr
        : kind === "trend"
          ? product.stock + " left"
          : theme.en;
    result.push({
      theme,
      text,
      animation: badge.animation,
      end: kind === "limited" ? product.flashEnd : null,
    });
  }
  return result;
}
