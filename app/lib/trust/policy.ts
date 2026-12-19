// Calculs de simulation. Aucune écriture, attribution de mission ou sanction.
const factors = ["delivered", "onTime", "safe", "review", "kept"] as const;
type Factor = (typeof factors)[number];
type Weights = Record<Factor, number>;
export const proposedWeights: Readonly<Weights> = Object.freeze({
  delivered: 35,
  onTime: 20,
  safe: 20,
  review: 15,
  kept: 10,
});
type Observation = {
  id: string;
  status:
    "completed" | "refused" | "unavailable" | "disputed" | "excused" | "failed";
  exception?: "buyer" | "seller" | "breakdown" | "accident" | "force_majeure";
  onTime: boolean;
  safe: boolean;
  kept: boolean;
  verifiedStars?: number;
};
function whole(n: number, min = 0) {
  if (!Number.isSafeInteger(n) || n < min)
    throw new Error("Entier hors limites");
  return n;
}
export function confidence(
  history: readonly Observation[],
  minimum: number,
  weights: Weights = proposedWeights,
) {
  whole(minimum, 1);
  if (factors.reduce((s, k) => s + whole(weights[k]), 0) !== 100)
    throw new Error("Total des poids différent de 100");
  const included = history.filter(
    (m) => !m.exception && (m.status === "completed" || m.status === "failed"),
  );
  const seen = new Set<string>();
  const scores: Weights = {
    delivered: 0,
    onTime: 0,
    safe: 0,
    review: 0,
    kept: 0,
  };
  let reviews = 0;
  for (const m of included) {
    if (!m.id || seen.has(m.id))
      throw new Error("Mission non identifiable ou dupliquée");
    seen.add(m.id);
    scores.delivered += Number(m.status === "completed");
    for (const k of ["onTime", "safe", "kept"] as const) {
      if (typeof m[k] !== "boolean") throw new Error("Indicateur manquant");
      scores[k] += Number(m[k]);
    }
    if (m.verifiedStars != null) {
      if (whole(m.verifiedStars, 1) > 5) throw new Error("Avis invalide");
      reviews++;
      scores.review += m.verifiedStars / 5;
    }
  }
  const details = factors.map((factor) => {
    const n = factor === "review" ? reviews : included.length;
    return {
      factor,
      n,
      weight: weights[factor],
      ratio: n ? scores[factor] / n : null,
    };
  });
  const eligible =
    included.length >= minimum && details.every((d) => !d.weight || d.n > 0);
  return {
    eligible,
    minimum,
    excluded: history.length - included.length,
    details,
    score: eligible
      ? Math.round(details.reduce((n, d) => n + (d.ratio ?? 0) * d.weight, 0))
      : null,
  };
}

type FeeRule = {
  version: string;
  reason: string;
  responsible: "seller" | "platform" | "buyer" | "driver";
  fixed: number;
  basisPoints: number;
  cap: number;
  exempt: boolean;
};
type Line = {
  id: string;
  paid: number;
  sellerNet: number;
  quantity: number;
  alreadyReturned: number;
  requested: number;
};
// XOF. Les quantités déjà rendues doivent inclure les réservations en cours.
// Les arrondis portent sur le cumul pour que la dernière unité ferme le total.
export function previewReturn(
  lines: readonly Line[],
  cause: "defect" | "nonconformity" | "change_of_mind" | "other",
  rule?: FeeRule,
) {
  const seen = new Set<string>();
  let gross = 0,
    sellerReduction = 0,
    sellerRemaining = 0;
  if (!lines.length) throw new Error("Sélection vide");
  for (const l of lines) {
    const q = whole(l.quantity, 1),
      start = whole(l.alreadyReturned),
      end = whole(start + whole(l.requested, 1));
    if (
      !l.id ||
      seen.has(l.id) ||
      end > q ||
      whole(l.sellerNet) > whole(l.paid, 1)
    )
      throw new Error("Ligne incohérente");
    seen.add(l.id);
    const share = (n: number, i: number) =>
      Number((BigInt(n) * BigInt(i)) / BigInt(q));
    gross = whole(gross + share(l.paid, end) - share(l.paid, start));
    sellerReduction = whole(
      sellerReduction + share(l.sellerNet, end) - share(l.sellerNet, start),
    );
    sellerRemaining = whole(
      sellerRemaining + l.sellerNet - share(l.sellerNet, end),
    );
  }
  let fee = 0;
  if (rule) {
    if (
      !rule.version.trim() ||
      !rule.reason.trim() ||
      whole(rule.basisPoints) > 10000
    )
      throw new Error("Règle incomplète");
    const calculated =
      BigInt(whole(rule.fixed)) +
      (BigInt(gross) * BigInt(rule.basisPoints)) / BigInt(10000);
    const bounded = Math.min(whole(rule.cap), Number(calculated));
    if (bounded > gross) throw new Error("Frais supérieurs au remboursement");
    if (
      cause === "change_of_mind" &&
      rule.responsible === "buyer" &&
      rule.exempt === false
    )
      fee = bounded;
  }
  if (!gross || fee >= gross)
    throw new Error("Montant à instruire manuellement");
  return {
    gross,
    fee,
    refund: gross - fee,
    sellerReduction,
    sellerRemaining,
    rule: rule?.version ?? null,
  };
}
