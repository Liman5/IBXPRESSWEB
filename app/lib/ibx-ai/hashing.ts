/**
 * IBXpress – IBX AI : empreinte d'un contenu d'action (module PUR).
 *
 * L'approbation d'une action est liée à l'empreinte EXACTE de son contenu :
 * si le contenu change (produit, message, montant), l'empreinte change et la
 * confirmation devient invalide — c'est ce qui empêche d'approuver autre chose
 * que ce qui a été affiché.
 */

import { createHash } from "node:crypto";

/** Empreinte stable : clés triées, JSON déterministe, SHA-256 hexadécimal. */
export function hashPayload(payload: Record<string, unknown>): string {
  const sorted = Object.keys(payload ?? {})
    .sort()
    .reduce<Record<string, unknown>>((accumulator, key) => {
      accumulator[key] = payload[key];
      return accumulator;
    }, {});

  return createHash("sha256").update(JSON.stringify(sorted)).digest("hex");
}
