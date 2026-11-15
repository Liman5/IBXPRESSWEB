/**
 * IBXpress – Choix de livraison du client (PUR, testable).
 *
 * Le client choisit un MODE de livraison par vendeur. Il ne choisit jamais un
 * montant : le prix est recalculé côté serveur à partir des tarifs du vendeur.
 * Ce module ne fait donc que vérifier la forme du choix.
 */

import { DELIVERY_MODES, type DeliveryMode } from "../delivery/constants";
import type { DeliveryOptionKind } from "../delivery/deliveryOptions";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** Un panier ne peut pas mélanger des dizaines de vendeurs. */
export const MAX_DELIVERY_SELECTIONS = 10;

const KNOWN_MODES = new Set<string>(Object.values(DELIVERY_MODES));

/**
 * Le DEVIS n'est PAS un mode d'expédition.
 *
 * `contact_seller` décrit une conversation avec le vendeur, pas une livraison :
 * il ne doit jamais être enregistré dans `order_deliveries` (la table l'interdit
 * d'ailleurs par contrainte, ce qui faisait échouer le paiement). Le client qui
 * demande un devis passe par la messagerie ; la commande n'est créée qu'une fois
 * le prix convenu.
 */
export const QUOTE_ONLY_MODES: readonly string[] = [DELIVERY_MODES.CONTACT_SELLER];

/** Méthodes de réception connues (miroir de `DeliveryOptionKind`). */
const DELIVERY_OPTION_KINDS = ["zone", "delivery", "relay", "pickup", "quote"] as const;

export interface DeliverySelection {
  sellerId: string;
  mode: DeliveryMode;
  /** Tarif explicitement visé : le serveur le validera (sinon il choisit). */
  rateId: string | null;
  /**
   * Zone choisie par le client (spec §7). Le serveur vérifie qu'elle appartient
   * bien à ce vendeur avant de l'appliquer : sans quoi n'importe qui pourrait
   * s'offrir le tarif d'une autre zone.
   */
  zoneId: string | null;
  /**
   * Méthode de réception visée (zone, delivery, relay, pickup, quote). Le mode
   * reste l'exécution ; la méthode est ce que le client a réellement choisi à
   * l'écran — le serveur s'en sert pour retrouver l'option correspondante.
   */
  kind: DeliveryOptionKind | null;
  /**
   * PAYS DE LIVRAISON choisi par le client pour ce vendeur (spec §6), quand il
   * en a choisi un autre que celui de son adresse. Il est enregistré avec la
   * destination : c'est lui qui détermine les options proposées.
   */
  countryCode: string | null;
}

/**
 * Contrôle de COMPLÉTUDE des choix de réception (E3).
 *
 * Chaque vendeur dont un article est dans le panier doit avoir SON choix. Avant
 * ce contrôle, un vendeur sans option (hors zone, aucun tarif) était simplement
 * ignoré : la commande partait **sans livraison ni frais**.
 *
 * Renvoie aussi les choix qui ne correspondent à aucun vendeur du panier (requête
 * forgée, panier modifié dans un autre onglet).
 *
 * Fonction PURE : testable sans base de données.
 */
export function findReceptionChoiceGaps(
  sellerIds: readonly string[],
  selections: readonly Pick<DeliverySelection, "sellerId">[],
): { missingSellerIds: string[]; unknownSellerIds: string[] } {
  const cartSellers = new Set(sellerIds);
  const chosen = new Set(selections.map((selection) => selection.sellerId));

  const missingSellerIds = [...cartSellers].filter((sellerId) => !chosen.has(sellerId));
  const unknownSellerIds = [...chosen].filter((sellerId) => !cartSellers.has(sellerId));

  return { missingSellerIds, unknownSellerIds };
}

/** Message client d'un panier sans solution de réception (jamais technique). */
export function describeReceptionGap(gap: { missingSellerIds: readonly string[] }): string {
  const plural = gap.missingSellerIds.length > 1;
  return (
    (plural
      ? "Choisissez comment recevoir chaque commande"
      : "Choisissez comment recevoir cette commande") +
    " (Livraison avec tarif applicable, ou Retrait chez le vendeur) avant de payer." +
    " Si aucun tarif ne couvre votre adresse, demandez un devis au vendeur depuis le panier."
  );
}

export interface DeliverySelectionResult {
  ok: boolean;
  errors: string[];
  value: DeliverySelection[];
}

/** Un même vendeur ne peut être servi que par un seul mode de livraison. */
export function validateDeliverySelections(payload: unknown): DeliverySelectionResult {
  if (payload === undefined || payload === null) {
    return { ok: true, errors: [], value: [] };
  }

  if (!Array.isArray(payload)) {
    return { ok: false, errors: ["Choix de livraison illisible."], value: [] };
  }

  if (payload.length > MAX_DELIVERY_SELECTIONS) {
    return {
      ok: false,
      errors: [`${MAX_DELIVERY_SELECTIONS} vendeurs maximum par commande.`],
      value: [],
    };
  }

  const errors: string[] = [];
  const bySeller = new Map<string, DeliverySelection>();

  for (const entry of payload) {
    if (typeof entry !== "object" || entry === null) {
      errors.push("Choix de livraison illisible.");
      continue;
    }

    const row = entry as Record<string, unknown>;
    const sellerId = typeof row.sellerId === "string" ? row.sellerId.trim() : "";
    const mode = typeof row.mode === "string" ? row.mode.trim() : "";
    const rateId = typeof row.rateId === "string" && row.rateId.trim().length > 0 ? row.rateId.trim() : null;
    const zoneId = typeof row.zoneId === "string" && row.zoneId.trim().length > 0 ? row.zoneId.trim() : null;
    const rawKind = typeof row.kind === "string" ? row.kind.trim() : "";
    const rawCountry = typeof row.countryCode === "string" ? row.countryCode.trim().toUpperCase() : "";
    const countryCode = /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : null;
    const kind = (DELIVERY_OPTION_KINDS as readonly string[]).includes(rawKind)
      ? (rawKind as DeliveryOptionKind)
      : null;

    if (!UUID_RE.test(sellerId)) {
      errors.push("Vendeur invalide dans le choix de livraison.");
      continue;
    }
    if (!KNOWN_MODES.has(mode)) {
      errors.push("Mode de livraison inconnu.");
      continue;
    }
    if (QUOTE_ONLY_MODES.includes(mode)) {
      /*
       * Le devis se demande dans la messagerie : il ne peut pas être payé comme
       * une livraison. Refuser ici évite une commande sans livraison définie — et
       * l'échec d'insertion que provoquait `contact_seller` en base.
       */
      errors.push(
        "La demande de devis se fait dans la messagerie avec le vendeur : ce n'est pas un mode de livraison.",
      );
      continue;
    }
    if (rateId !== null && !UUID_RE.test(rateId)) {
      errors.push("Tarif de livraison invalide.");
      continue;
    }
    if (zoneId !== null && !UUID_RE.test(zoneId)) {
      errors.push("Zone de livraison invalide.");
      continue;
    }
    if (bySeller.has(sellerId)) {
      errors.push("Un vendeur ne peut avoir qu'un seul mode de livraison.");
      continue;
    }

    bySeller.set(sellerId, { sellerId, mode: mode as DeliveryMode, rateId, zoneId, kind, countryCode });
  }

  return { ok: errors.length === 0, errors, value: errors.length === 0 ? [...bySeller.values()] : [] };
}
