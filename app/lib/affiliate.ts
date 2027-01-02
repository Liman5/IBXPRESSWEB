export type AffiliateRules = {
  enabled: boolean;
  preproduction?: boolean;
  usesCommissionPolicy?:boolean;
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
/** Le taux de référence ne modifie jamais le taux réellement facturé. */
export function affiliateReferenceRate(r: AffiliateRules, realRate: number) {
  return r.preproduction && !r.usesCommissionPolicy ? r.rate_cap : Math.min(r.rate_cap, realRate);
}
export function affiliateEstimate(price: number, rate: number, share: number, ceiling: number) {
  if (!Number.isSafeInteger(price) || price <= 0 || !Number.isFinite(rate) || !Number.isFinite(share) || rate < 0 || rate > 50 || share < 0 || share > 100) return {referenceFee:0, potential:0, platformRemainder:0};
  // Percentages are basis points (two decimals), as allowed by the administration.
  const bps = BigInt(Math.round(rate * 100)), part = BigInt(Math.round(share * 100));
  const fee = BigInt(Math.min(price-1,Number((BigInt(price) * bps + BigInt(5000)) / BigInt(10000))));
  const gain = Number(fee * part / BigInt(10000));
  const potential = Math.min(ceiling || Infinity, gain);
  return { referenceFee: Number(fee), potential, platformRemainder: Number(fee) - potential };
}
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
  const base = affiliateReferenceRate(r, rate);
  const amounts = affiliateEstimate(Number(p?.price || 0), base, r.share, r.ceiling);
  const potential = amounts.potential;
  const eligible = status === "Éligible" && potential > 0;
  return {
    eligible,
    status: status === "Éligible" && !eligible ? "Sans commission" : status,
    price: p?.price,
    stock: p?.public_stock ?? 0,
    potential: eligible ? potential : 0,
    referenceFee: amounts.referenceFee,
    platformRemainder: eligible ? amounts.platformRemainder : amounts.referenceFee,
    referenceRate: base,
    actualFeeRate: rate,
    share: r.share,
    ceiling: r.ceiling,
    preproduction: r.preproduction === true,
    rate: eligible ? Number(((base * r.share) / 100).toFixed(4)) : 0,
  };
}
