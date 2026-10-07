/**
 * IBXpress — mise en forme des nombres, DÉTERMINISTE.
 *
 * POURQUOI PAS `toLocaleString()` SANS LANGUE
 *   `nombre.toLocaleString()` dépend de l'environnement : le serveur (Node, en
 *   anglais) écrit « 1,240 », le navigateur (en français) écrit « 1 240 ». React
 *   ne peut pas réconcilier les deux et lève une erreur d'hydratation :
 *   « Hydration failed because the server rendered text didn't match the
 *   client ». C'est exactement ce qui se produisait sur les pages du blog.
 *
 * CE QUE CE MODULE GARANTIT
 *   La chaîne est construite à la main, sans dépendre des données de langue de
 *   la machine : serveur et navigateur produisent le MÊME texte, toujours. Le
 *   séparateur est une espace ordinaire (jamais un caractère invisible exotique
 *   dont les navigateurs changent d'un moteur à l'autre).
 */

/** « 1240 » → « 1 240 ». Renvoie « » si la valeur n'est pas un nombre. */
export function formatNumber(value) {
  const nombre = Number(value);
  if (!Number.isFinite(nombre)) return "";

  const entier = Math.round(nombre);
  const signe = entier < 0 ? "-" : "";
  const chiffres = String(Math.abs(entier));

  const groupes = [];
  for (let fin = chiffres.length; fin > 0; fin -= 3) {
    groupes.unshift(chiffres.slice(Math.max(0, fin - 3), fin));
  }
  return signe + groupes.join(" ");
}

/** « 1240 » + « FCFA » → « 1 240 FCFA ». */
export function formatNumberWithUnit(value, unit) {
  const nombre = formatNumber(value);
  if (!nombre) return "";
  return unit ? `${nombre} ${unit}` : nombre;
}
