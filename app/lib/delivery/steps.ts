const stages = [
  ["Commande créée", "created"],
  ["Recherche d’un livreur", "waiting_for_driver"],
  ["Livreur assigné", "driver_assigned", "driver_accepted"],
  ["En route vers le vendeur", "driver_en_route_to_pickup"],
  ["Arrivé chez le vendeur", "driver_arrived_pickup", "pickup_verification"],
  ["Colis récupéré", "picked_up"],
  ["En route vers le client", "in_transit"],
  ["Arrivé chez le client", "driver_arrived_delivery", "delivery_verification"],
  ["Livraison confirmée", "delivered"],
];
export function steps(
  status: string,
  events: { eventType: string; statusTo?: string | null; createdAt: string }[],
  createdAt: string,
) {
  const at = stages.findIndex((row) => row.includes(status));
  const dates = new Map<number, string>([[0, createdAt]]);
  for (const e of [...events].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))) {
    if (!e.statusTo || e.eventType.startsWith("LOCATION_")) continue;
    const i = stages.findIndex((row) => row.includes(e.statusTo!));
    if (i < 0) continue;
    if (i === 1 && dates.has(2)) for (const k of dates.keys()) if (k > 0) dates.delete(k);
    if (!dates.has(i)) dates.set(i, e.createdAt);
  }
  return stages
    .map(([name], i) => ({
      name,
      date: dates.get(i),
      color: at === i && i < 8 ? "#bd4800" : dates.has(i) || i === at ? "#09764b" : "#7a8491",
    }))
    .filter((x, i) => (i >= at && at >= 0) || !!x.date);
}
