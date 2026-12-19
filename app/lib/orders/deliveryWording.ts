type CoverageRow = { order_id?: unknown; coverage_level?: unknown };
/** Une commande est dite expédiée seulement si ses missions connues sont toutes internationales. */
export function internationalOrderIds(rows: readonly CoverageRow[]): Set<string> {
  const international = new Set<string>();
  const other = new Set<string>();
  for (const row of rows) {
    if (typeof row.order_id !== "string") continue;
    (row.coverage_level === "international" ? international : other).add(row.order_id);
  }
  for (const id of other) international.delete(id);
  return international;
}

export function orderDeliveryStatusLabel(status: string, fallback: string, international = false): string {
  return status === "shipped" ? (international ? "Expédiée" : "En livraison") : fallback;
}
