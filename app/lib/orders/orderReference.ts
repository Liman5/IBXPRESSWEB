/**
 * IBXpress – Référence courte d'une commande.
 *
 * Une seule forme partout (site, mobile, chat, livraison) : les huit premiers
 * caractères de l'identifiant, en majuscules. Les gens se la communiquent au
 * téléphone — deux formats différents créeraient de la confusion.
 */

export function formatOrderReference(orderId: string): string {
  return typeof orderId === "string" ? orderId.slice(0, 8).toUpperCase() : "";
}
