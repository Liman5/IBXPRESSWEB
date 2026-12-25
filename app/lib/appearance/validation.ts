import { scoreError, faults } from "./checks";
import { finishes, motions } from "./art";
import { HttpError } from "../http";
import {
  templates,
  sections,
  modes,
  pages,
  positions,
  preset, productLimit,
  type Draft,
  type Kind,
  type Campaign,
  type Offer,
} from "./model";

export function check(
  value: unknown,
  message = "Paramètre de campagne invalide.",
): asserts value {
  if (!value) throw new HttpError(400, message);
}
export function uuid(id: unknown): id is string {
  return (
    typeof id === "string" &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)
  );
}
function date(v: string) {
  check(
    !v ||
      (/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v) &&
        Number.isFinite(Date.parse(v)) &&
        new Date(v).toISOString() === v),
    "Date invalide.",
  );
}
export function parse(input: unknown): Draft {
  check(input && typeof input === "object");
  const data = input as Draft;
  check(typeof data.kind === "string" && Object.hasOwn(sections, data.kind));
  const base = preset(data.kind);
  const d = Object.fromEntries(
    Object.keys(base).filter(k => k !== "maxViews").map((k) => {
      const key = k as keyof Draft;
      check(
        typeof data[key] === typeof base[key] &&
          Array.isArray(data[key]) === Array.isArray(base[key]),
        "Champ invalide • " + k,
      );
      return [key, data[key]];
    }),
  ) as Draft;
  if (data.maxViews !== undefined) {
    check(d.kind === "popup" && Number.isInteger(data.maxViews) && data.maxViews >= 0 && data.maxViews <= 1000 && d.frequency === 0, "maxViews · Nombre d’affichages invalide.");
    d.maxViews = data.maxViews;
  }
  if (data.studio !== undefined) {
    const e = scoreError(data.studio);
    check(!e, "studio • " + e);
    d.studio = data.studio;
  }
  check(
    Object.hasOwn(templates[d.kind], d.template) &&
      Object.hasOwn(modes, d.mode),
  );
  check(
    Object.hasOwn(finishes, d.finish) &&
      Object.hasOwn(motions, d.motion) &&
      Number.isInteger(d.typeSize) &&
      d.typeSize >= 65 &&
      d.typeSize <= 115,
    "Typographie invalide.",
  );
  check(!d.enabled || d.published);
  check(
    d.title.trim() &&
      d.title.length <= 65 &&
      d.subtitle.length <= 150 &&
      d.action.trim() &&
      d.action.length <= 36,
    "Vérifiez les textes et le bouton.",
  );
  for (const c of [d.color, d.accent])
    check(/^#[a-f0-9]{6}$/i.test(c), "Couleur invalide.");
  for (const a of [d.image, d.art]) check(!a || uuid(a), "Ressource invalide.");
  check(!d.poster || d.image, "Choisissez une affiche.");
  for (const v of [d.starts, d.ends, d.from, d.until]) date(v);
  check(
    (!d.starts || !d.ends || d.starts < d.ends) &&
      (!d.from || !d.until || d.from < d.until),
    "Vérifiez la chronologie.",
  );
  check(
    d.pages.length > 0 &&
      d.pages.length <= 3 &&
      d.pages.every((p) => typeof p === "string" && Object.hasOwn(pages, p)),
  );
  check(d.kind !== "launch" || d.pages.join() === "home");
  if (d.kind === "widget" || d.kind === "festive")
    check(
      positions(d.kind, d.pages).some(([s]) => s === d.slot),
      "Emplacement incompatible.",
    );
  check(
    ["fade", "zoom", "slide", "none"].includes(d.transition) &&
      ["cart", "home", "search", "product", "categories"].includes(
        d.destination,
      ),
  );
  for (const a of [d.sellers, d.ids])
    check(
      a.length <= 40 && a.every(uuid) && new Set(a).size === a.length,
      "Identifiants invalides ou en double.",
    );
  check(d.category.length <= 90);
  for (const [k, v, min, max] of [
    ["priorité", d.priority, 0, 9999],
    ["durée", d.duration, 250, d.kind === "launch" ? 60000 : 6000],
    ["intensité", d.intensity, 0, 10],
    ["vitesse", d.speed, 0.5, 2],
    ["fréquence", d.frequency, 0, 8760],
    ["nombre", d.limit, 1, productLimit(d.kind)],
    ["stock", d.stock, 1, 999999],
    ["réduction", d.discount, 0, 100],
    ["minimum", d.min, 0, 1e10],
    ["maximum", d.max, 0, 1e10],
  ] as const)
    check(
      Number.isFinite(v) &&
        v >= min &&
        v <= max &&
        (k === "vitesse" || Number.isInteger(v)),
      "Valeur hors limites • " + k,
    );
  check(!d.max || d.min <= d.max, "Plage de prix invalide.");
  if (d.kind === "widget" || d.kind === "popup") {
    check(!d.published || d.ends, "Indiquez une fin avant publication.");
    check(d.mode !== "manual" || d.ids.length, "Sélectionnez des produits.");
  }
  const issue = faults(d)[0];
  if (issue) check(false, issue.field + " • " + issue.message);
  return d;
}
export function unpack(row: Record<string, any>): Campaign {
  return {
    ...parse({
      ...row.config,
      kind: row.kind,
      pages: row.pages,
      priority: row.priority,
      published: row.published,
      enabled: row.enabled,
      starts: row.starts ? new Date(row.starts).toISOString() : "",
      ends: row.ends ? new Date(row.ends).toISOString() : "",
      image: row.image || "",
      art: row.art || "",
    }),
    id: row.id,
    revision: row.revision,
  };
}
export function pack(d: Draft, actor: string) {
  const {
    kind,
    pages,
    priority,
    enabled,
    published,
    starts,
    ends,
    image,
    art,
    ...config
  } = d;
  return {
    kind,
    pages,
    priority,
    enabled,
    published,
    starts: starts || null,
    ends: ends || null,
    image: image || null,
    art: art || null,
    config,
    actor,
  };
}
export type StockOffer = Offer & { stock: number };
export function verifyLines(lines: unknown, offers: StockOffer[], kind: Kind = "widget") {
  check(Array.isArray(lines) && lines.length && lines.length <= productLimit(kind));
  const seen = new Set<string>();
  return lines.map((line) => {
    check(
      line &&
        uuid(line.id) &&
        !seen.has(line.id) &&
        Number.isSafeInteger(line.quantity) &&
        line.quantity > 0 &&
        line.quantity <= 999,
    );
    seen.add(line.id);
    const item = offers.find((o) => o.id === line.id);
    if (
      !item ||
      item.choice ||
      item.price !== line.price ||
      item.original !== line.original ||
      item.stock < line.quantity ||
      (item.expires && item.expires <= Date.now())
    )
      throw new HttpError(
        409,
        "Offre modifiée ou stock insuffisant. Actualisez la sélection.",
      );
    return {
      id: item.id,
      name: item.name,
      image: item.image,
      price: item.price,
    };
  });
}
