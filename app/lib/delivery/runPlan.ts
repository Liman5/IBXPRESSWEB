type Point = { lat: number; lng: number };
export type Stop = Point & { id: string; city: string };
export function km(a: Point, b: Point) {
  const k = Math.PI / 180;
  return (
    12742 *
    Math.asin(
      Math.min(
        1,
        Math.sqrt(
          Math.sin(((a.lat - b.lat) * k) / 2) ** 2 +
            Math.cos(a.lat * k) * Math.cos(b.lat * k) * Math.sin(((a.lng - b.lng) * k) / 2) ** 2,
        ),
      ),
    )
  );
}
// Recherche bornée à 8 destinations. Départ commun, sans retour au dépôt.
export function orderStops(origin: Point, list: Stop[]) {
  if (list.length < 2 || list.length > 8) throw Error("Taille de tournée invalide");
  let best = Infinity,
    ordered: Stop[] = [];
  function visit(p: Point, left: Stop[], done: Stop[], distance: number) {
    if (distance >= best) return;
    if (!left.length) {
      best = distance;
      ordered = done;
      return;
    }
    for (const item of left)
      visit(
        item,
        left.filter((x) => x !== item),
        [...done, item],
        distance + km(p, item),
      );
  }
  visit(
    origin,
    [...list].sort((a, b) => a.id.localeCompare(b.id)),
    [],
    0,
  );
  return ordered;
}
