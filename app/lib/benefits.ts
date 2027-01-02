import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { quote, type Listing, type AffiliateRules } from "./affiliate";
import {salesCommissionRate,type SalesCommissionPolicy} from "./salesCommission";
import { check, uuid } from "./appearance/validation";
import { HttpError } from "./http";
import { validatePromoInput } from "./seller/shopService";
export function result<T>(r: { data: T; error: any }): NonNullable<T> {
  if (r.error || r.data == null) {
    const msg = String(r.error?.message || "");
    if (msg.includes("DUPLICATE_CODE"))
      throw new HttpError(409, "Code déjà réservé. Choisissez un autre code.");
    if (msg.includes("SHOP_INACTIVE"))
      throw new HttpError(
        403,
        "Publication réservée aux boutiques approuvées et actives.",
      );
    if (msg.includes("COMMITTED"))
      throw new HttpError(409, "Coupon engagé. Dupliquez cette offre.");
    throw new HttpError(
      409,
      "Données indisponibles ou version modifiée. Actualisez la page.",
    );
  }
  return r.data!;
}
export const defaultTiles = [
  ["coins", "IBX Coins", "#ffed9e", "#743d02", "spin"],
  ["affiliation", "Affiliation", "#ccf5db", "#124a32", "float"],
  ["coupons", "Coupons", "#ffdcc7", "#962e09", "reveal"],
].map(([kind, title, color, ink, motion], rank) => ({
  kind,
  title,
  color,
  ink,
  motion,
  rank,
  enabled: true,
  destination: kind,
  image: "",
  starts: "",
  ends: "",
}));
export function tiles(value: any) {
  check(
    Array.isArray(value) &&
      value.length === 3 &&
      new Set(value.map((x) => x?.kind)).size === 3,
    "Trois activités distinctes requises.",
  );
  const valid = (k: string) => defaultTiles.some((t) => t.kind === k);
  return value.map((x) => {
    check(
      x &&
        valid(x.kind) &&
        valid(x.destination) &&
        typeof x.title === "string" &&
        x.title.trim() &&
        x.title.length <= 14 &&
        ["spin", "float", "reveal", "still"].includes(x.motion) &&
        typeof x.enabled === "boolean" &&
        Number.isInteger(x.rank) &&
        x.rank >= 0 &&
        x.rank < 100 &&
        [x.color, x.ink].every((c) => /^#[a-f\d]{6}$/i.test(c)) &&
        (!x.image || uuid(x.image)),
      "Vérifiez le titre, les couleurs et la destination.",
    );
    for (const t of [x.starts, x.ends])
      check(
        t === "" ||
          (/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(t) &&
            Number.isFinite(Date.parse(t + "Z"))),
        "Date UTC incorrecte.",
      );
    check(
      !x.starts || !x.ends || x.ends > x.starts,
      "La fin doit suivre le début.",
    );
    return Object.fromEntries(
      Object.keys(defaultTiles[0]).map((k) => [k, x[k]]),
    );
  });
}
export function integer(v: unknown, name: string, min = 0, max = 1e9) {
  const x = Number(v);
  check(
    (typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v))) &&
      Number.isSafeInteger(x) &&
      x >= min &&
      x <= max,
    name + " · entier de " + min + " à " + max + " requis.",
  );
  return x;
}
export function settings(v: any) {
  const out: Record<string, string> = {};
  for (const k of ["budget", "unit", "maximum", "expiry", "limit", "share"])
    if (v[k])
      out[k] = String(
        integer(v[k], k, k === "share" ? 0 : 1, k === "share" ? 100 : 1e9),
      );
  if (v.week) {
    const a = String(v.week).split(",");
    check(a.length === 7, "Saisissez sept récompenses.");
    out.week = a.map((x) => integer(x.trim(), "Récompense")).join(",");
  }
  check(
    ["best", "coupon", "coins"].includes(v.priority || "coupon"),
    "Choix de priorité incorrect.",
  );
  return {
    ...out,
    priority: v.priority || "coupon",
    missions: String(v.missions || "").slice(0, 1200),
  };
}
export async function products(db: SupabaseClient, seller: string) {
  return result(
    await db
      .from("products")
      .select("id,name,price,category")
      .eq("seller_id", seller)
      .order("name")
      .limit(1000),
  );
}
export function offerTerms(x: any, goods: any[], coins: boolean) {
  check(
    Array.isArray(x.product_ids) && x.product_ids.every(uuid),
    "Sélection invalide.",
  );
  const ids = [...new Set<string>(x.product_ids)];
  // Les anciens clients n'envoyaient pas scope_mode. Les nouveaux doivent
  // pouvoir distinguer une liste vide d'un choix explicite de toute la boutique.
  if (x.scope_mode !== undefined) {
    check(
      ["all", "category", "products"].includes(x.scope_mode) &&
        (x.scope_mode === "all" ? !ids.length && !x.category
          : x.scope_mode === "category" ? !ids.length && typeof x.category === "string" && !!x.category.trim()
          : ids.length > 0 && !x.category),
      "Choisissez les produits concernés, une catégorie ou toute la boutique.",
    );
  }
  const selected = goods.filter((p) =>
    ids.length ? ids.includes(p.id) : !x.category || x.category === p.category,
  );
  check(
    selected.length > 0 && (!ids.length || selected.length === ids.length),
    "Produit ou catégorie introuvable dans cette boutique.",
  );
  const targets =
    ids.length || x.category || coins ? selected.map((p) => p.id) : [];
  check(targets.length <= 100, "Limitez la sélection à 100 produits.");
  const discount =
    x.fixed && !coins ? 1 : integer(x.discount, "Pourcentage", 1, 100);
  const cap = coins || x.cap ? integer(x.cap, "Plafond", 1) : null;
  const budget = coins ? integer(x.budget, "Budget", 1) : 0;
  const max_uses =
    coins || x.max_uses ? integer(x.max_uses, "Ventes", 1, 1000000) : null;
  return { selected, targets, discount, cap, budget, max_uses };
}
export function estimate(x: any, goods: any[], rate: number | SalesCommissionPolicy) {
  const t = offerTerms(x, goods, true);
  return {
    rate:typeof rate==="number"?rate:rate.default_bps/100,
    budget: t.budget,
    rows: t.selected.map((p) => {
      const max = Math.min(
          t.cap!,
          Math.floor((p.price * t.discount) / 100),
          t.budget,
        ),
        actualRate=typeof rate==="number"?rate:salesCommissionRate(rate,p.category),
        fee = Math.max(0,Math.min(p.price-max-1,Math.round(((p.price - max) * actualRate) / 100)));
      return {
        id: p.id,
        name: p.name,
        price: p.price,
        max,
        fee,
        rate:actualRate,
        net: p.price - max - fee,
      };
    }),
  };
}
export async function saveOffer(
  db: SupabaseClient,
  uid: string,
  seller: string,
  body: any,
  admin = false,
) {
  const x = body.offer,
    action = body.action;
  check(
    x &&
      body.confirm === true &&
      ["pause", "publish", "draft"].includes(action),
    "Confirmation manquante.",
  );
  const coins = x.coins === true;
  check(!(admin && coins), "Réservé au vendeur.");
  const table = coins ? "ibx_coin_offers" : "seller_promos";
  const scoped = (query: any) => {
    if (coins && action !== "pause") query = query.eq("used", 0);
    if (!coins) query = query.eq("promo_type", "coupon").is("live_id", null);
    if (!admin) query = query.eq("seller_id", seller);
    if (!coins && !admin) query = query.eq("issuer", "seller");
    if (admin && action !== "pause")
      query = query.neq("issuer", "seller").eq("seller_id", seller);
    return query.eq("id", x.id).eq("updated_at", x.updated_at);
  };
  if (x.id || action === "pause")
    check(
      uuid(x.id) && typeof x.updated_at === "string",
      "Version de l’offre manquante.",
    );
  if (action === "pause")
    return result(
      await scoped(
        db.from(table).update({
          is_active: false,
          phase: "paused",
          updated_at: new Date().toISOString(),
          benefit_actor: uid,
        }),
      )
        .select("id")
        .single(),
    );
  check(uuid(seller), "Identifiant boutique requis.");
  const t = offerTerms(x, await products(db, seller), coins);
  const label = String(x.label || "").trim();
  check(
    label.length >= 2 && label.length <= 100,
    "Nom · 2 à 100 caractères requis.",
  );
  for (const [key, name] of [
    ["start_on", "Début"],
    ["end_date", "Fin"],
  ])
    if (coins || x[key])
      check(
        /^\d{4}-\d\d-\d\d$/.test(x[key]) &&
          Number.isFinite(Date.parse(x[key])) &&
          new Date(x[key]).toISOString().slice(0, 10) === x[key],
        name + " · utilisez AAAA-MM-JJ.",
      );
  check(
    !x.end_date || !x.start_on || x.end_date >= x.start_on,
    "Fin antérieure au début.",
  );
  const published = action === "publish";
  check(
    !published ||
      !x.end_date ||
      x.end_date >= new Date().toISOString().slice(0, 10),
    "Fin déjà passée.",
  );
  const value: any = {
    seller_id: seller,
    label,
    description: String(x.description || "").slice(0, 750),
    start_on: x.start_on || null,
    end_date: x.end_date || null,
    product_ids: t.targets,
    discount: t.discount,
    cap:x.fixed&&!coins?null:t.cap,
    max_uses: t.max_uses,
    phase: published ? "published" : "draft",
    is_active: published,
    benefit_actor: uid,
    updated_at: new Date().toISOString(),
  };
  if (coins) {
    value.budget = t.budget;
    if (x.id)
      check(
        result(
          await db
            .from(table)
            .select("used")
            .eq("seller_id", seller)
            .eq("id", x.id)
            .single(),
        ).used === 0,
        "Offre engagée. Suspendez-la.",
      );
  } else {
    check(
      !published || (!admin && ((!x.fixed&&!t.cap)||(await db.from("ibx_preview_flags").select("checkout").maybeSingle()).data?.checkout===true)),
      "Financement à valider. Conservez le brouillon.",
    );
    const code = String(x.code || "IBX" + randomUUID().slice(0, 8))
      .toUpperCase()
      .trim();
    check(/^[A-Z0-9]{4,16}$/.test(code), "Code · 4 à 16 lettres ou chiffres.");
    check(
      ["private", "targeted", "public"].includes(x.visibility),
      "Visibilité requise.",
    );
    const targets =
      x.visibility === "targeted"
        ? String(x.targets)
            .split(",")
            .map((s) => s.trim())
        : [];
    check(
      targets.length <= 100 && targets.every(uuid),
      "Clients · identifiants invalides.",
    );
    const min = integer(x.min_order || 0, "Minimum");
    const v = validatePromoInput({
      label,
      code,
      discount: t.discount,
      promoType: "coupon",
      minOrder: min,
      productIds: t.targets,
      endDate: value.end_date,
      isActive: published,
    });
    check(v.ok, "Vérifiez le coupon.");
    Object.assign(value, {
      promo_type: "coupon",
      code,
      min_order: min,
      targets,
      visibility: x.visibility,
      issuer:
        admin && x.issuer === "event" ? "event" : admin ? "platform" : "seller",
      stack: x.stack === true,
      fixed: x.fixed ? integer(x.fixed, "Montant", 1) : null,
      max_uses_per_buyer: integer(
        x.max_uses_per_buyer,
        "Limite par compte",
        1,
        1000000,
      ),
    });
  }
  return result(
    await (
      x.id ? scoped(db.from(table).update(value)) : db.from(table).insert(value)
    )
      .select("id")
      .single(),
  );
}
export async function opportunities(
  db: SupabaseClient,
  rules: AffiliateRules,
  own: string[],
  rate: number | ((category:string)=>number),
) {
  if (!rules.enabled || !(typeof rate==="function" || (rules.preproduction ? rules.rate_cap : rate))) return [];
  let q = db
    .from("ibx_offers")
    .select("id,name,image,category,price,public_stock,seller_id,sold")
    .gt("public_stock", 0);
  if (rules.products.length) q = q.in("id", rules.products);
  if (rules.categories.length) q = q.in("category", rules.categories);
  return result(
    await q.order("sold", { ascending: false, nullsFirst: false }).limit(100),
  )
    .flatMap((p: Listing) => {
      const offer = quote(rules, p, typeof rate==="function"?rate(p.category):rate, own.includes(p.seller_id));
      return offer.eligible
        ? [{ product: p.id, title: p.name, image: p.image, ...offer }]
        : [];
    })
    .slice(0, 30);
}

// Calcul de simulation exclusivement. Aucun solde ou montant de ce formulaire ne passe au paiement.
export function simulateBenefits(
  data: any,
  input: any,
  offer: any,
  product: any,
) {
  const rules: Record<string, string> = settings(data);
  const unit = integer(rules.unit, "Valeur de 1 000 pièces", 1);
  const balance = Math.min(
    integer(input.balance, "Solde fictif"),
    integer(rules.maximum, "Solde maximal", 1),
  );
  const share = integer(rules.share, "Part de la plateforme", 0, 100);
  const price = integer(product.price, "Prix catalogue", 1);
  const platform = share
    ? Math.floor((integer(rules.budget, "Budget plateforme", 1) * 100) / share)
    : Infinity;
  const seller =
    share < 100
      ? Math.floor(((offer.budget - offer.spent) * 100) / (100 - share))
      : Infinity;
  const limit = integer(rules.limit, "Plafond par achat", 1);
  const maximum = Math.floor(
    Math.min(
      (price * offer.discount) / 100,
      offer.cap,
      limit,
      seller,
      platform,
    ),
  );
  const possible =
    product.discount > 0 || offer.used >= offer.max_uses
      ? 0
      : Math.max(0, Math.min(maximum, Math.floor((balance * unit) / 1000)));
  const coupon = integer(input.coupon || 0, "Remise coupon simulée", 0, price);
  const use =
    possible > 0 &&
    (!coupon ||
      rules.priority === "coins" ||
      (rules.priority === "best" && possible > coupon));
  const discount = use ? possible : coupon;
  const platformCost = use ? Math.floor((discount * share) / 100) : 0;
  return {
    name: product.name,
    price,
    maximum,
    coins: use ? Math.ceil((discount * 1000) / unit) : 0,
    discount,
    final: price - discount,
    platformCost,
    sellerCost: discount - platformCost,
  };
}
