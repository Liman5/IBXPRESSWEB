export type AffiliateRules = {
  enabled: boolean;
  auto_accept: boolean;
  version: number;
  terms: string;
  window_days: number;
  delay_days: number;
  rate_cap: number;
  share: number;
  ceiling: number;
  products: string[];
  excluded: string[];
  categories: string[];
  starts: string | null;
  ends: string | null;
};
export type Listing = {
  id: string;
  name: string;
  image: string;
  price: number;
  category: string;
  public_stock: number;
  seller_id: string;
};
export function quote(
  r: AffiliateRules,
  p: Listing | undefined,
  rate: number,
  own = false,
  now = Date.now(),
) {
  const status =
    !p || p.public_stock <= 0
      ? "Indisponible"
      : own
        ? "Votre boutique"
        : !r.enabled ||
            r.excluded.includes(p.id) ||
            (r.products.length && !r.products.includes(p.id)) ||
            (r.categories.length && !r.categories.includes(p.category)) ||
            (r.starts && Date.parse(r.starts) > now) ||
            (r.ends && Date.parse(r.ends) <= now)
          ? "Hors programme"
          : "Éligible";
  const base = Math.min(r.rate_cap, rate);
  const potential =
    p && Number.isSafeInteger(+p.price)
      ? Math.min(
          r.ceiling || Infinity,
          Math.floor((Math.round((p.price * base) / 100) * r.share) / 100),
        )
      : 0;
  const eligible = status === "Éligible" && potential > 0;
  return {
    eligible,
    status: status === "Éligible" && !eligible ? "Sans commission" : status,
    price: p?.price,
    stock: p?.public_stock ?? 0,
    potential: eligible ? potential : 0,
    rate: eligible ? Number(((base * r.share) / 100).toFixed(4)) : 0,
  };
}
