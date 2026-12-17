import { useState } from "react";
type Point = { city?: string | null; address?: string | null; lat?: number | null; lng?: number | null };
type Item = {
  mission: { id: string; orderId: string; status: string; mode: string; pickup: Point; dropoff: Point };
};
type Base = { km: number | null; minutes: number | null; kg: number; currency: string; from: string };
type Plan = Base & { cities: string[]; fees: number; ids: string[] };
export type Run = Base & {
  id: string;
  active: boolean;
  amount: number;
  expires: string;
  stops: { id: string | null; city: string; fragile: boolean; status: string }[];
};
export type Api = <T>(body?: object) => Promise<T>;
export function summary(p: Base) {
  return [
    p.from,
    p.kg.toFixed(1) + " kg",
    p.km == null ? "Estimation routière indisponible" : p.km + " km · " + p.minutes + " min",
  ].join(" · ");
}
export function useBuilder(items: Item[], target: string, call: Api) {
  const [ids, set] = useState<string[]>([]),
    [plan, preview] = useState<Plan>(),
    [busy, lock] = useState(false),
    [msg, note] = useState("");
  const orders = items
    .map((x) => x.mission)
    .filter((x) => ["created", "waiting_for_driver"].includes(x.status) && x.mode === "ibxpress_driver");
  function pick(next: string[]) {
    set(next);
    preview(undefined);
    note("");
  }
  function suggest() {
    const groups = new Map<string, string[]>();
    for (const x of orders) {
      const k = JSON.stringify([x.pickup.address, x.pickup.lat, x.pickup.lng, x.dropoff.city]);
      groups.set(k, [...(groups.get(k) ?? []), x.id]);
    }
    const best = [...groups.values()].sort((a, b) => b.length - a.length)[0] ?? [];
    if (best.length < 2)
      note("Aucune destination commune. Sélectionnez vos colis pour vérifier le trajet.");
    else pick(best.slice(0, 4));
  }
  async function submit() {
    lock(true);
    note("");
    try {
      if (!plan) preview(await call<Plan>({ action: "preview", ids }));
      else {
        await call({ action: "send", ids, plan, target });
        pick([]);
        note("Tournée proposée. En attente de confirmation.");
      }
    } catch (e) {
      preview(undefined);
      note(e instanceof Error ? e.message : "Vérifiez votre connexion.");
    } finally {
      lock(false);
    }
  }
  const totals =
    plan &&
    [
      summary(plan),
      plan.cities.join(" → "),
      "Total des frais individuels · " + plan.fees + " " + plan.currency,
    ].join("\n");
  const button = plan
    ? target
      ? "Confirmer la proposition au partenaire"
      : "Confirmer la proposition au réseau"
    : "Vérifier le trajet et les frais";
  return { orders, ids, pick, suggest, submit, totals, button, msg, busy };
}
export function describeRun(r: Run) {
  const complete = ["cancelled", "failed", "returned_to_seller", "delivered"];
  const current = r.stops.filter((x) => !complete.includes(x.status));
  const next =
    current.find(
      (x) =>
        !["picked_up", "in_transit", "driver_arrived_delivery", "delivery_verification"].includes(
          x.status,
        ),
    ) ?? current[0];
  return {
    next,
    title: r.active
      ? "Tournée · " + current.length + " colis restants"
      : "Nouvelle tournée · " + r.stops.length + " colis",
    body: [
      "1 vendeur · 1 collecte · " + r.stops.length + " livraisons",
      summary(r),
      ...r.stops.map(
        (x, i) =>
          i +
          1 +
          ". " +
          x.city +
          (x.fragile ? " · Fragile" : "") +
          (complete.includes(x.status) ? " · Clôturé" : ""),
      ),
      r.active ? "" : "Répondre avant " + new Date(r.expires).toLocaleString("fr-FR"),
    ].join("\n"),
  };
}
