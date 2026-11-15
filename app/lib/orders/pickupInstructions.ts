/**
 * IBXpress – Retrait chez le vendeur : où se présenter (E6).
 *
 * Module PUR (aucune base, aucun réseau) : il transforme la fiche boutique et le
 * point de retrait du vendeur en informations lisibles par l'acheteur.
 *
 * POURQUOI : jusqu'ici le client lisait « présentez-vous chez le vendeur » sans
 * jamais savoir OÙ. Le code de retrait existait, mais l'adresse manquait.
 *
 * RÈGLE : aucune donnée inventée. Un champ absent reste `null` et l'interface
 * masque simplement la ligne correspondante.
 */

export interface PickupInstructions {
  /** Nom commercial de la boutique. */
  shopName: string | null;
  /** Libellé du point de retrait (« Boutique principale »). */
  label: string | null;
  /** Adresse postale complète sur une ligne. */
  addressLine: string | null;
  city: string | null;
  countryCode: string | null;
  /** Personne à demander sur place. */
  contactName: string | null;
  /** Téléphone à appeler en arrivant. */
  contactPhone: string | null;
  /** Consignes du vendeur (étage, portail, horaires…). */
  instructions: string | null;
}

type Row = Record<string, unknown>;

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Construit les informations de retrait à partir de :
 *  - `seller_profiles` (nom de la boutique, téléphone de contact) ;
 *  - `seller_pickup_points` (adresse, ville, contact, consignes).
 *
 * Ordre de préférence du téléphone : point de retrait → boutique (le point est
 * plus précis pour un client déjà sur place).
 */
export function buildPickupInstructions(
  profile: Row | null | undefined,
  point: Row | null | undefined,
): PickupInstructions {
  const shopName = text(profile?.shop_name) ?? text(profile?.display_name) ?? null;

  return {
    shopName,
    label: text(point?.label),
    addressLine: text(point?.address_line),
    city: text(point?.city),
    countryCode: text(point?.country_code),
    contactName: text(point?.contact_name),
    contactPhone: text(point?.contact_phone) ?? text(profile?.contact_phone),
    instructions: text(point?.instructions),
  };
}

/** Une instruction de retrait contient-elle au moins un lieu exploitable ? */
export function hasPickupLocation(instructions: PickupInstructions | null): boolean {
  if (!instructions) return false;
  return instructions.addressLine !== null || instructions.shopName !== null;
}

/**
 * Adresse d'une ligne, prête à afficher :
 *   « Boutique principale — 12 rue des Palmiers, Lomé »
 *   « 12 rue des Palmiers, Lomé »
 */
export function formatPickupDestination(instructions: PickupInstructions | null): string {
  if (!instructions) return "";
  const place = [instructions.addressLine, instructions.city]
    .filter((part): part is string => Boolean(part))
    .join(", ");
  const head = instructions.label ?? instructions.shopName ?? "";
  if (head && place) return `${head} — ${place}`;
  return head || place;
}
