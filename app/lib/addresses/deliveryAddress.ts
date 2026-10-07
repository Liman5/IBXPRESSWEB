/**
 * IBXpress – Adresse de livraison : définition d'une adresse COMPLÈTE (PUR).
 *
 * POURQUOI CE MODULE
 *   Une commande sans adresse complète ne peut pas être expédiée : le vendeur
 *   n'a ni le point de livraison, ni le nom, ni le numéro à appeler. Concrètement,
 *   la commande reste bloquée et le livreur ne peut pas la prendre.
 *
 *   Une seule règle ici, utilisée PARTOUT : achat direct (panier), facture du
 *   chat, et contrôles serveur. Ajouter un champ obligatoire ne se fait donc
 *   qu'à un seul endroit.
 *
 * CE QUI EST EXIGÉ : rue, ville, pays, nom du destinataire, téléphone.
 * La LONGUEUR du texte n'est pas jugée (l'acheteur écrit son adresse comme il
 * veut) — seul le fait d'être renseigné compte, plus un numéro plausible.
 */

export interface DeliveryAddressValue {
  street: string;
  city: string;
  country: string;
  contactName: string;
  contactPhone: string;
}

/** Ligne `public.addresses` (telle que lue en base). */
export interface DeliveryAddressRow {
  id?: string;
  street?: string | null;
  city?: string | null;
  country?: string | null;
  contact_name?: string | null;
  contact_phone?: string | null;
}

export const DELIVERY_ADDRESS_LABELS: Record<keyof DeliveryAddressValue, string> = {
  street: "l'adresse (rue, quartier)",
  city: "la ville",
  country: "le pays",
  contactName: "le nom du destinataire",
  contactPhone: "le numéro de téléphone",
};

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Numéro plausible : au moins 8 chiffres (les espaces et « + » sont tolérés). */
export function isPlausiblePhone(value: string): boolean {
  const digits = value.replace(/[^\d]/g, "");
  return digits.length >= 8 && digits.length <= 15;
}

/**
 * Normalise une adresse fournie par un client (formulaire ou API).
 * Renvoie `null` si rien d'exploitable n'est fourni.
 */
export function normalizeDeliveryAddress(raw: unknown): DeliveryAddressValue | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;

  const value: DeliveryAddressValue = {
    street: asText(record.street ?? record.address),
    city: asText(record.city),
    country: asText(record.country).toUpperCase(),
    contactName: asText(record.contactName ?? record.contact_name),
    contactPhone: asText(record.contactPhone ?? record.contact_phone),
  };

  const filled = Object.values(value).some((entry) => entry.length > 0);
  return filled ? value : null;
}

/**
 * Valide une adresse de livraison.
 * `errors` liste précisément ce qui manque — l'interface peut l'afficher tel quel.
 */
export function validateDeliveryAddress(raw: unknown): {
  ok: boolean;
  errors: string[];
  value: DeliveryAddressValue | null;
} {
  const value = normalizeDeliveryAddress(raw);

  if (!value) {
    return {
      ok: false,
      errors: ["Adresse de livraison requise avant tout paiement."],
      value: null,
    };
  }

  const errors: string[] = [];
  const missing: string[] = [];

  if (value.street.length === 0) missing.push(DELIVERY_ADDRESS_LABELS.street);
  if (value.city.length === 0) missing.push(DELIVERY_ADDRESS_LABELS.city);
  if (value.country.length === 0) missing.push(DELIVERY_ADDRESS_LABELS.country);
  if (value.contactName.length === 0) missing.push(DELIVERY_ADDRESS_LABELS.contactName);
  if (value.contactPhone.length === 0) missing.push(DELIVERY_ADDRESS_LABELS.contactPhone);

  if (missing.length > 0) {
    errors.push(`Adresse de livraison incomplète : il manque ${missing.join(", ")}.`);
  }

  if (value.country.length > 0 && !/^[A-Z]{2}$/.test(value.country)) {
    errors.push("Pays invalide (code à deux lettres, ex. TG).");
  }

  if (value.contactPhone.length > 0 && !isPlausiblePhone(value.contactPhone)) {
    errors.push("Numéro de téléphone invalide : indiquez au moins 8 chiffres.");
  }

  return { ok: errors.length === 0, errors, value: errors.length === 0 ? value : null };
}

/**
 * Champs manquants d'une adresse DÉJÀ ENREGISTRÉE.
 * Sert à refuser un paiement qui s'appuierait sur une ancienne adresse
 * incomplète (créée avant que le téléphone ne soit exigé, par exemple).
 */
export function missingDeliveryFields(row: DeliveryAddressRow | null | undefined): string[] {
  if (!row) return [DELIVERY_ADDRESS_LABELS.street];

  const missing: string[] = [];
  if (asText(row.street).length === 0) missing.push(DELIVERY_ADDRESS_LABELS.street);
  if (asText(row.city).length === 0) missing.push(DELIVERY_ADDRESS_LABELS.city);
  if (asText(row.country).length === 0) missing.push(DELIVERY_ADDRESS_LABELS.country);
  if (asText(row.contact_name).length === 0) missing.push(DELIVERY_ADDRESS_LABELS.contactName);

  const phone = asText(row.contact_phone);
  if (phone.length === 0) missing.push(DELIVERY_ADDRESS_LABELS.contactPhone);
  else if (!isPlausiblePhone(phone)) missing.push("un numéro de téléphone valide");

  return missing;
}

/** Message unique quand une adresse enregistrée est incomplète. */
export function describeIncompleteAddress(row: DeliveryAddressRow | null | undefined): string | null {
  const missing = missingDeliveryFields(row);
  if (missing.length === 0) return null;
  return `Adresse de livraison incomplète : renseignez ${missing.join(", ")} dans « Mes adresses » avant de commander.`;
}

/** Adresse sur une ligne : « 12 rue X, Lomé (TG) ». */
export function formatDeliveryAddress(row: DeliveryAddressRow | null | undefined): string {
  if (!row) return "";
  const parts = [asText(row.street), asText(row.city)].filter((part) => part.length > 0);
  const country = asText(row.country);
  const base = parts.join(", ");
  return country.length > 0 ? `${base} (${country})` : base;
}
