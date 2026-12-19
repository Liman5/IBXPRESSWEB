import { confidence } from "./policy";
import type { Values } from "./settings";
type Observation = Parameters<typeof confidence>[0][number];
export function recommendations<
  T extends { id: string; available?: boolean; level?: number },
>(
  people: T[],
  samples: { driver: string; observation: Observation }[],
  cfg: Values,
) {
  const { delivered, onTime, safe, review, kept } = cfg;
  return people
    .map((p) => {
      const rows = samples
        .filter((x) => x.driver === p.id)
        .map((x) => x.observation);
      const r = confidence(rows, cfg.minimum, {
        delivered,
        onTime,
        safe,
        review,
        kept,
      });
      return {
        ...p,
        confidence: r.score,
        evaluated: rows.length,
        minimum: cfg.minimum,
        explanation: r.details.map((d) => ({
          factor: d.factor,
          weight: d.weight,
          n: d.n,
          percent: d.ratio === null ? null : Math.round(100 * d.ratio),
        })),
      };
    })
    .sort(
      (a, b) =>
        Number(!!b.available) - Number(!!a.available) ||
        (b.confidence ?? -1) - (a.confidence ?? -1),
    );
}
