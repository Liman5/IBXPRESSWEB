import { mediaIds } from "./score";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "../http";
import {
  live,
  type Draft,
  type Page,
  type Campaign,
  type PublicCampaign,
} from "./model";
import { unpack, type StockOffer } from "./validation";

export function read<T>({
  data,
  error,
}: {
  data: T;
  error: { code?: string } | null;
}): NonNullable<T> {
  if (error?.code === "23503" || error?.code === "23001")
    throw new HttpError(409, "Ressource utilisée ou déjà supprimée.");
  if (error || !data)
    throw new HttpError(
      503,
      "Campagnes indisponibles. Vérifiez la migration 196.",
    );
  return data;
}
export async function selectOffers(
  db: SupabaseClient,
  d: Draft,
): Promise<StockOffer[]> {
  if (
    (d.kind === "launch" || d.kind === "festive") &&
    !d.studio?.layers.some((l) => l.kind === "product")
  )
    return [];
  let q = db
    .from("ibx_offers")
    .select(
      "id,name,image,price,original,choice,deadline,public_stock,category",
    )
    .gte("price", d.min)
    .gte("discount", d.discount)
    .gte("public_stock", d.stock);
  if (d.category) q = q.eq("category", d.category);
  if (d.sellers.length) q = q.in("seller_id", d.sellers);
  if (d.max) q = q.lte("price", d.max);
  if (d.from) q = q.gte("deadline", d.from);
  if (d.until) q = q.lte("begins", d.until);
  if (d.mode === "manual") q = q.in("id", d.ids);
  if (["promo", "discount", "flash", "ending"].includes(d.mode))
    q = q.gt("discount", 0);
  if (["flash", "ending"].includes(d.mode))
    q = q.gt("deadline", new Date().toISOString());
  if (d.mode === "popular") q = q.gt("sold", 0);
  const order =
    (
      {
        cheap: "price",
        discount: "discount",
        popular: "sold",
        ending: "deadline",
        flash: "deadline",
        stock: "public_stock",
      } as Record<string, string>
    )[d.mode] || "created_at";
  const rows = read(
    await q
      .order(order, { ascending: ["price", "deadline"].includes(order) })
      .order("id")
      .limit(
        d.mode === "manual"
          ? d.ids.length
          : d.mode === "related"
            ? 80
            : d.limit,
      ),
  );
  if (d.mode === "related") {
    const seen = new Set<string>();
    const order = new Map<string, number>();
    for (const row of rows) {
      const tag = row.category + "-" + row.name.split(" ")[0].toLowerCase();
      order.set(row.id, seen.has(tag) ? 1 : 0);
      seen.add(tag);
    }
    rows.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  }
  if (d.mode === "manual")
    rows.sort((a, b) => d.ids.indexOf(a.id) - d.ids.indexOf(b.id));
  return rows.slice(0, d.limit).map((r) => ({
    id: r.id,
    name: r.name,
    image: r.image,
    choice: r.choice,
    price: Number(r.price),
    original: Number(r.original),
    stock: r.public_stock,
    expires: r.deadline ? Date.parse(r.deadline) : null,
  }));
}
export function schedule(db: SupabaseClient, page: Page) {
  const now = new Date().toISOString();
  return db
    .from("ibx_campaigns")
    .select("*")
    .eq("enabled", true)
    .eq("published", true)
    .contains("pages", [page])
    .or("starts.is.null,starts.lte." + now)
    .or("ends.is.null,ends.gt." + now)
    .order("priority", { ascending: false })
    .order("id");
}
export async function feed(db: SupabaseClient, page: Page, launch: boolean) {
  const items = launch
    ? read(await schedule(db, page).eq("kind", "launch").limit(12))
    : read(await schedule(db, page).neq("kind", "launch").limit(100));
  const selected: Campaign[] = [];
  const slots = new Set<string>();
  for (const row of items) {
    let c: Campaign;
    try {
      c = unpack(row);
    } catch {
      continue;
    }
    if (!live(c, Date.now())) continue;
    const key = c.kind + "-" + c.slot;
    if ((c.kind === "widget" || c.kind === "festive") && slots.has(key))
      continue;
    const limit = {
      launch: 12,
      popup: 3,
      festive: 2,
      widget: page === "home" ? 2 : 1,
    }[c.kind];
    if (selected.filter((x) => x.kind === c.kind).length >= limit) continue;
    slots.add(key);
    selected.push(c);
  }
  const ids = [
    ...new Set(
      selected
        .flatMap((c) => [c.image, c.art, ...mediaIds(c.studio)])
        .filter(Boolean),
    ),
  ];
  const assets = new Map(
    ids.length
      ? read(await db.from("ibx_assets").select("id,url").in("id", ids)).map(
          (a) => [a.id, a.url] as const,
        )
      : [],
  );
  const result = await Promise.all(
    selected.map(async (c): Promise<PublicCampaign | null> => {
      const {
        published,
        enabled,
        sellers,
        category,
        from,
        until,
        min,
        max,
        stock,
        discount,
        mode,
        limit,
        ...out
      } = c;
      const image = c.image ? assets.get(c.image) : "",
        art = c.art ? assets.get(c.art) : "";
      if (image === undefined || art === undefined) return null;
      const products = (await selectOffers(db, c)).map(({ stock, ...o }) => o);
      if (!products.length && (c.kind === "widget" || c.kind === "popup"))
        return null;
      if (c.studio) {
        if (mediaIds(c.studio).some((id) => !assets.has(id))) return null;
        const url = (id: string) => assets.get(id) ?? id;
        const s = c.studio;
        out.studio = {
          ...s,
          music: { ...s.music, src: url(s.music.src) },
          layers: s.layers.map((l) => ({ ...l, src: url(l.src) })),
          scenes: s.scenes.map((f) => ({
            ...f,
            image: url(f.image),
            cue: { ...f.cue, src: url(f.cue.src) },
          })),
        };
      }
      return {
        ...out,
        image,
        art,
        ids:
          c.kind === "festive" &&
          (c.slot === "card" || c.studio?.zones.includes("card"))
            ? c.ids
            : [],
        products,
      };
    }),
  );
  return result.filter(Boolean);
}
