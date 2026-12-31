export const initial = {
  interest: 25,
  quality: 20,
  popularity: 15,
  fairness: 15,
  value: 10,
  novelty: 10,
  promotion: 5,
  personal: 40,
  hot: 20,
  rotation: 15,
  newcomers: 15,
  discovery: 10,
  view: 1,
  search: 3,
  favorite: 5,
  cart: 8,
  purchase: 10,
  ignore: -10,
  halfLife: 21,
  retention: 30,
  refresh: 60,
  sellerCap: 3,
  oldDays: 45,
  newDays: 14,
  scale: 20,
  repeats: 7,
  threshold: 45,
  daily: 2,
  latencyAlert: 1500,
  heading: "Sélection IBXpress",
  triggers: "digest,price,stock,new,follow,live,coins,coupon,offer",
  weekly: 10,
  gap: 600,
  quietStart: 22,
  quietEnd: 8,
  rollout: 0,
  template: "Une sélection pour vous · {name} à {price} FCFA",
};
export type Rules = typeof initial;
const weights = [
  "interest",
  "quality",
  "popularity",
  "fairness",
  "value",
  "novelty",
  "promotion",
] as const;
const lanes = [
  "personal",
  "hot",
  "rotation",
  "newcomers",
  "discovery",
] as const;
export function validate(raw: any): Rules {
  const out = { ...initial };
  for (const [k, v] of Object.entries(initial)) {
    const n =
      raw?.[k] ??
      (["latencyAlert", "heading", "triggers"].includes(k) ? v : undefined);
    if (typeof v === "string") {
      if (
        typeof n !== "string" ||
        !n.trim() ||
        n.length > 150 ||
        /[<>]/.test(n)
      )
        throw Error(k);
      if (
        k === "triggers" &&
        !n
          .split(",")
          .every((x) =>
            [
              "digest",
              "price",
              "stock",
              "new",
              "follow",
              "live",
              "coins",
              "coupon",
              "offer",
              "none",
            ].includes(x),
          )
      )
        throw Error(k);
      if (
        k === "template" &&
        /[{}]/.test(n.replaceAll("{name}", "").replaceAll("{price}", ""))
      )
        throw Error(k);
      Object.assign(out, { [k]: n });
      continue;
    }
    const max: Record<string, number> = {
      retention: 180,
      refresh: 1440,
      quietStart: 23,
      quietEnd: 23,
      sellerCap: 10,
      gap: 1440,
      daily: 3,
      latencyAlert: 60000,
      weekly: 10,
      ignore: 0,
    };
    const min =
      k === "ignore"
        ? -100
        : k === "refresh"
          ? 15
          : [
                "oldDays",
                "newDays",
                "scale",
                "sellerCap",
                "retention",
                "halfLife",
                "repeats",
              ].includes(k)
            ? 1
            : 0;
    if (!Number.isInteger(n) || n < min || n > (max[k] ?? 100)) throw Error(k);
    Object.assign(out, { [k]: n });
  }
  for (const group of [weights, lanes])
    if (group.reduce((s, k) => s + out[k], 0) !== 100)
      throw Error("Chaque répartition doit totaliser 100 %");
  if (out.newDays >= out.oldDays || out.quietStart === out.quietEnd)
    throw Error("Intervalles invalides");
  return out;
}
export const clamp = (x: number) => Math.max(0, Math.min(1, x || 0));
export function stable(s: string) {
  let n = 13;
  for (const c of s) n = (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0;
  return n / 4294967296;
}
const day = 86400000;
export type Item = {
  id: string;
  name: string;
  seller: string;
  category: string;
  price: number;
  stock: number;
  joined?: any;
  [k: string]: any;
};
export type Signal = {
  kind: string;
  strength?: number;
  product?: string;
  term?: string;
  at: string;
};
export function rank(
  pool: Item[],
  signals: Signal[],
  seed: string,
  c = initial,
  now = Date.now(),
  limit = 100,
) {
  const index = new Map(pool.map((p) => [p.id, p])),
    aff = new Map<string, number>(),
    avoid = new Set<string>();
  const tags = (p: Item) =>
    [
      p.category && "c:" + p.category,
      p.subcategory && "s:" + p.subcategory,
      p.seller && "v:" + p.seller,
      "p:" + Math.floor(Math.log2(p.price)),
      p.free_shipping && "free",
      p.old_price > p.price && "promo",
      p.brand && "b:" + p.brand,
    ].filter(Boolean) as string[];
  const add = (k: string, n: number) => aff.set(k, (aff.get(k) || 0) + n);
  for (const e of signals.slice(0, 300)) {
    const age = Math.max(0, (now - Date.parse(e.at)) / day);
    if (!(age < (e.strength ? 180 : c.retention))) continue;
    const p = index.get(e.product || "");
    if (
      e.product &&
      (e.kind === "ignore" || (e.kind === "purchase" && age < c.repeats))
    )
      avoid.add(e.product);
    const w =
      (
        {
          view: c.view,
          click: 0.5,
          category: 1,
          search: c.search,
          favorite: c.favorite,
          cart: c.cart,
          remove: -3,
          purchase: c.purchase,
          ignore: c.ignore,
          coins: 2,
          coupon: 2,
          share: 2,
        } as Record<string, number>
      )[e.kind] || 0;
    const n = Math.min(12, e.strength || 1) * w * 2 ** (-age / c.halfLife);
    if (p) for (const k of tags(p)) add(k, n);
    if (e.kind === "search" && e.term) add("q:" + e.term, n);
  }
  const seen = new Set<string>();
  const scored = pool
    .filter(
      (p) =>
        p.stock > 0 &&
        p.price > 0 &&
        !p.sponsored &&
        !avoid.has(p.id) &&
        !seen.has(p.id) &&
        seen.add(p.id),
    )
    .map((p) => {
      const date = Date.parse(p.first_seen || p.created_at);
      const age = Number.isFinite(date) ? Math.max(0, (now - date) / day) : 365;
      const exposure = Number(p.impressions || 0),
        sales = Number(p.sales || 0),
        reviews = Number(p.reviews || 0);
      const affinity =
        tags(p).reduce(
          (s, k) => s + (aff.get(k) || 0) * (k.startsWith("c:") ? 1 : 0.45),
          0,
        ) +
        clean(p.name)
          .split(" ")
          .reduce((s, k) => s + (aff.get("q:" + k) || 0), 0);
      const interest = 0.5 + 0.5 * Math.tanh(affinity / 12);
      const quality =
        (0.65 * ((p.stars * reviews || 0) + 15)) / (reviews + 5) / 5 +
        (0.25 * Number(p.reputation || 3)) / 5 +
        0.1 * (p.free_shipping ? 1 : 0.5);
      const popularity =
        (0.45 * sales) / (sales + c.scale) +
        0.05 * clamp((p.intent || 0) / c.scale) +
        (0.3 * (p.recent || 0)) / ((p.recent || 0) + 5) +
        0.2 * clamp(((sales + 1) / (exposure + 20)) * 5);
      const fairness =
        0.65 / (1 + exposure / c.scale) +
        0.35 *
          (p.last_seen ? clamp((now - Date.parse(p.last_seen)) / day / 7) : 1);
      const value = clamp(
        ((Number(p.median) || p.price) /
          (p.price + (Number(p.median) || p.price))) *
          0.7 +
          quality * 0.3,
      );
      const novelty = 2 ** (-age / c.newDays);
      const promotion =
        p.old_price > p.price ? clamp((1 - p.price / p.old_price) * 3) : 0;
      const factors = {
        interest,
        quality,
        popularity,
        fairness,
        value,
        novelty,
        promotion,
      };
      const score = weights.reduce((s, k) => s + clamp(factors[k]) * c[k], 0);
      const reasons = [...weights]
        .sort((a, b) => factors[b] * c[b] - factors[a] * c[a])
        .slice(0, 3);
      return {
        ...p,
        score: Math.round(score * 100) / 100,
        reasons,
        age,
        ...factors,
        jitter: stable(seed + p.id),
      };
    });
  const queues = lanes.map((_, i) =>
    scored
      .filter((p) =>
        i === 2
          ? p.age >= c.oldDays && p.quality >= 0.45
          : i === 3
            ? p.age < c.newDays || now - Date.parse(p.joined) < day * c.newDays
            : true,
      )
      .map((p) => ({
        p,
        v:
          p.score +
          [
            p.interest * 20,
            p.popularity * 50,
            p.fairness * 45,
            p.novelty * 15,
            p.promotion * 20,
          ][i] +
          p.jitter * (i === 2 || i === 4 ? 15 : 4),
      }))
      .sort((a, b) => b.v - a.v || a.p.id.localeCompare(b.p.id)),
  );
  const used = new Set<string>(),
    debt = lanes.map(() => 0),
    out: ((typeof scored)[number] & { lane: string })[] = [];
  while (out.length < Math.min(scored.length, limit)) {
    lanes.forEach((l, i) => (debt[i] += c[l]));
    const recent = out.slice(-9);
    let picked = false;
    for (const pass of [0, 1, 2]) {
      for (const i of [0, 1, 2, 3, 4].sort((a, b) => debt[b] - debt[a])) {
        const q = queues[i];
        while (q.length && used.has(q[0].p.id)) q.shift();
        const x = q.find(
          ({ p }) =>
            !used.has(p.id) &&
            (pass === 2 ||
              recent.filter((r) => r.seller === p.seller).length <
                c.sellerCap) &&
            (pass > 0 ||
              !recent.slice(-2).every((r) => r.category === p.category) ||
              recent.length < 2),
        );
        if (!x) continue;
        used.add(x.p.id);
        out.push({ ...x.p, lane: lanes[i] });
        debt[i] -= 100;
        picked = true;
        break;
      }
      if (picked) break;
    }
    if (!picked) break;
  }
  return out;
}
export function clean(s: string) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .slice(0, 80);
}
const vocab = [
  "smartphone",
  "telephone",
  "phone",
  "mobile",
  "motorola",
  "samsung",
  "iphone",
  "ordinateur",
  "laptop",
  "pc",
  "tablette",
  "chargeur",
  "ecouteurs",
  "casque",
  "mode",
  "vetement",
  "robe",
  "chaussures",
  "sneakers",
  "shoes",
  "sac",
  "bag",
  "beaute",
  "maison",
  "montre",
  "watch",
  "livraison",
  "accessoires",
  "coque",
  "promo",
  "tv",
  "baskets",
  "accessories",
  "fashion",
  "dress",
  "parfum",
  "jean",
  "bijoux",
  "sport",
  "cuisine",
  "meuble",
  "xiaomi",
  "oppo",
  "tecno",
  "infinix",
  "huawei",
];
export function keyword(s: string) {
  const v = clean(s);
  return vocab.includes(v) ? v : "";
}
const synonyms = [
  "telephone smartphone phone mobile",
  "mode fashion",
  "ordinateur pc laptop",
  "chaussures shoes baskets sneakers",
  "robe dress",
  "sac bag",
  "montre watch",
  "accessoires accessories",
];
export function searchTerms(query: string) {
  const value = clean(query)
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .trim();
  const match =
    synonyms.find((g) => g.split(" ").includes(value))?.split(" ") || [];
  return [...new Set([value, ...match, ...vocab.filter((x) => near(value, x))])]
    .filter((t) => t.length > 1)
    .slice(0, 10);
}
function near(a: string, b: string) {
  if (a.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  if (a.length < b.length) [a, b] = [b, a];
  let i = 0;
  while (i < b.length && a[i] === b[i]) i++;
  return (
    a.slice(i + 1) === b.slice(a.length === b.length ? i + 1 : i) ||
    (a.length === b.length &&
      a[i] === b[i + 1] &&
      a[i + 1] === b[i] &&
      a.slice(i + 2) === b.slice(i + 2))
  );
}
export function relevance(p: any, q: string) {
  const name = clean(p.name),
    words = clean(
      [
        p.name,
        p.brand,
        p.category,
        p.subcategory,
        ...(Array.isArray(p.tags) ? p.tags : []),
      ].join(" "),
    ).split(/[^\p{L}\p{N}]+/u);
  const needle = clean(q);
  if (!needle) return 1;
  if (name.includes(needle)) return 5;
  return Math.min(
    ...needle
      .split(/\s+/)
      .map((t) =>
        words.some((w) => w.startsWith(t))
          ? 4
          : synonyms.some(
                (g) =>
                  g.split(" ").includes(t) &&
                  words.some((w) => g.split(" ").includes(w)),
              )
            ? 3
            : words.some((w) => near(t, w))
              ? 1
              : 0,
      ),
  );
}
