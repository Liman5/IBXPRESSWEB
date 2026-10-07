/**
 * IBXpress – Adresses de livraison (SERVEUR UNIQUEMENT).
 *
 * Deux responsabilités :
 *   * retrouver une adresse EN VÉRIFIANT qu'elle appartient bien à l'appelant
 *     (jamais celle d'un autre compte) ;
 *   * garantir qu'une adresse complète existe pour une commande — en la créant
 *     si le client vient de la saisir depuis le chat.
 *
 * Une adresse incomplète n'est jamais acceptée en silence : la commande serait
 * impossible à expédier.
 */

import { HttpError } from "../http";
import type { ServiceClient } from "../delivery/missionService";
import {
  describeIncompleteAddress,
  missingDeliveryFields,
  normalizeDeliveryAddress,
  type DeliveryAddressRow,
} from "./deliveryAddress";

type DbRow = Record<string, unknown>;

/** Colonnes lues sur `public.addresses` (contact et position inclus). */
export const ADDRESS_COLUMNS =
  "id, user_id, label, street, city, state, country, postal_code, contact_name, contact_phone, lat, lng, formatted_address, is_default";

export async function loadAddressForUser(
  supabase: ServiceClient,
  addressId: string,
  userId: string,
): Promise<DbRow | null> {
  if (typeof addressId !== "string" || addressId.length === 0) return null;

  const { data, error } = await supabase
    .from("addresses")
    .select(ADDRESS_COLUMNS)
    .eq("id", addressId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw new HttpError(500, `Adresse illisible : ${error.message}`);
  return (data as DbRow | null) ?? null;
}

/**
 * Adresse enregistrée utilisable pour une commande.
 * Refuse une adresse absente, appartenant à un autre compte, ou incomplète.
 */
export async function requireCompleteAddress(
  supabase: ServiceClient,
  addressId: string,
  userId: string,
): Promise<DbRow> {
  const address = await loadAddressForUser(supabase, addressId, userId);
  if (!address) throw new HttpError(403, "Cette adresse de livraison ne vous appartient pas.");

  const problem = describeIncompleteAddress(address as DeliveryAddressRow);
  if (problem) throw new HttpError(409, problem);

  return address;
}

export interface EnsureAddressInput {
  /** Adresse existante choisie par le client. */
  addressId?: string | null;
  /** Adresse saisie à l'instant (créée puis réutilisée). */
  address?: unknown;
}

/**
 * Renvoie l'identifiant d'une adresse complète pour ce compte.
 *
 *   * une adresse enregistrée est acceptée telle quelle si elle est complète ;
 *   * une adresse saisie est ENREGISTRÉE (pour la retrouver ensuite) puis
 *     utilisée ;
 *   * sinon : refus explicite, avant tout paiement.
 */
export async function ensureCompleteAddress(
  supabase: ServiceClient,
  userId: string,
  input: EnsureAddressInput,
): Promise<{ addressId: string; address: DbRow }> {
  const addressId = typeof input.addressId === "string" ? input.addressId.trim() : "";

  if (addressId.length > 0) {
    const address = await requireCompleteAddress(supabase, addressId, userId);
    return { addressId, address };
  }

  const value = normalizeDeliveryAddress(input.address);
  if (!value) {
    throw new HttpError(400, "Adresse de livraison requise avant tout paiement.");
  }

  const missing = missingDeliveryFields({
    street: value.street,
    city: value.city,
    country: value.country,
    contact_name: value.contactName,
    contact_phone: value.contactPhone,
  });

  if (missing.length > 0) {
    throw new HttpError(400, `Adresse de livraison incomplète : il manque ${missing.join(", ")}.`);
  }

  const { data, error } = await supabase
    .from("addresses")
    .insert({
      user_id: userId,
      label: "Livraison",
      street: value.street,
      city: value.city,
      country: value.country,
      contact_name: value.contactName,
      contact_phone: value.contactPhone,
      is_default: false,
    })
    .select(ADDRESS_COLUMNS)
    .maybeSingle();

  if (error) throw new HttpError(500, `Enregistrement de l'adresse impossible : ${error.message}`);
  if (!data) throw new HttpError(500, "L'adresse n'a pas pu être enregistrée.");

  return { addressId: String((data as DbRow).id), address: data as DbRow };
}

/** Instantané d'adresse conservé sur la facture (traçabilité). */
export function addressSnapshot(address: DbRow): Record<string, unknown> {
  return {
    id: String(address.id),
    street: address.street ?? null,
    city: address.city ?? null,
    country: address.country ?? null,
    contact_name: address.contact_name ?? null,
    contact_phone: address.contact_phone ?? null,
    formatted_address: address.formatted_address ?? null,
    lat: address.lat ?? null,
    lng: address.lng ?? null,
    at: new Date().toISOString(),
  };
}
