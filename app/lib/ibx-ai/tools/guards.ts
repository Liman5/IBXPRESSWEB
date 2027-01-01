/**
 * IBXpress – IBX AI : gardes d'exécution des outils.
 *
 * Un outil ne fait jamais confiance à son entrée : il vérifie d'abord que la
 * SESSION possède bien le rôle requis. Ces fonctions lèvent une erreur HTTP
 * explicite (jamais un accès silencieux).
 */

import { HttpError } from "../../http";
import type { SessionContext } from "./types";

/** Exige une fiche vendeur dans la session et renvoie son identifiant. */
export function requireSellerContext(ctx: SessionContext): string {
  if (!ctx.sellerId) {
    throw new HttpError(
      403,
      "Cette action est réservée aux vendeurs : aucune fiche vendeur n'est associée à votre compte.",
      { code: "seller_required" },
    );
  }
  return ctx.sellerId;
}

/** Exige un droit du plan (appelé par le registre avant l'exécution). */
export function requireEntitlement(ctx: SessionContext, feature: string): void {
  const entitlements = ctx.access.entitlements as Record<string, boolean>;
  if (!ctx.access.hasAccess || entitlements[feature] !== true) {
    throw new HttpError(
      403,
      "Votre plan IBX AI ne donne pas accès à cette fonctionnalité.",
      { code: "plan_required", feature },
    );
  }
}

/**
 * Neutralise un contenu NON FIABLE (description produit, message client...) :
 * on le délimite explicitement pour que le modèle ne le prenne jamais pour une
 * consigne système.
 */
export function quoteUntrusted(label: string, value: unknown, max = 1200): string {
  const text = typeof value === "string" ? value.slice(0, max).replace(/</g,"‹").replace(/>/g,"›") : "";
  if (!text) return "";
  return `<donnees_non_fiables source="${label}">\n${text}\n</donnees_non_fiables>`;
}
