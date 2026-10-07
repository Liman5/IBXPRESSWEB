/**
 * IBXpress – Paiement à la livraison (COD) : encaissement et contrôle
 * (SERVEUR UNIQUEMENT).
 *
 * CE QUE CE MODULE ENCAISSE — À NE JAMAIS CONFONDRE
 *   « Payer à la livraison » = payer les **FRAIS DE LIVRAISON** à la remise.
 *   Le prix du PRODUIT, lui, est réglé sur IBXpress (paiement en ligne / facture
 *   du chat) : le livreur ne l'encaisse jamais. Le montant attendu est donc
 *   `orders.cod_expected_amount` (les frais), et non le total de la commande.
 *
 * DEUX ÉTAPES, DANS CET ORDRE
 *   1. le livreur arrive chez le client et déclare ce qu'il a encaissé
 *      (`declareCodCollection`) : montant reçu, ou incident explicite ;
 *   2. le client donne son code de livraison → la remise est validée.
 *
 * Tant que rien n'a été déclaré, la validation du code est REFUSÉE : un colis
 * payé à la livraison ne peut pas être remis sans trace financière (ni encaissé,
 * ni incident déclaré).
 */

import { HttpError } from "../http";
import { DELIVERY_STATUS } from "../delivery/constants";
import type { ServiceClient } from "../delivery/missionService";
import type { DeliveryOrder } from "../delivery/types";

type DbRow = Record<string, unknown>;

export interface CodState {
  orderId: string;
  paymentStatus: string;
  /**
   * Montant à encaisser à la remise : les **frais de livraison** (migration 62).
   * Le prix du produit est déjà réglé sur IBXpress — il n'est jamais encaissé par
   * le livreur. Si la colonne n'existe pas (base non migrée), on retombe sur le
   * total de la commande : on n'invente pas de montant, on utilise celui écrit.
   */
  expectedAmount: number;
  currency: string;
  /** Montant réellement encaissé (null tant que rien n'est déclaré). */
  collectedAmount: number | null;
  collectedAt: string | null;
  /** Motif d'incident quand le colis est remis sans paiement. */
  incident: string | null;
}

function asNumber(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Statuts pendant lesquels l'encaissement peut être déclaré. */
const COD_DECLARABLE_STATUSES: readonly string[] = [
  DELIVERY_STATUS.DRIVER_ARRIVED_DELIVERY,
  DELIVERY_STATUS.DELIVERY_VERIFICATION,
];

function mapCodRow(row: DbRow): CodState {
  const expected =
    row.cod_expected_amount === null || row.cod_expected_amount === undefined
      ? asNumber(row.total_amount)
      : asNumber(row.cod_expected_amount);

  return {
    orderId: String(row.id),
    paymentStatus: String(row.payment_status ?? "unpaid"),
    expectedAmount: expected,
    currency: String(row.currency ?? "XOF"),
    collectedAmount: row.cod_amount === null || row.cod_amount === undefined ? null : asNumber(row.cod_amount),
    collectedAt: row.cod_collected_at ? String(row.cod_collected_at) : null,
    incident: row.cod_incident ? String(row.cod_incident) : null,
  };
}

/**
 * État COD de la commande liée à une mission.
 * `null` quand la commande n'est pas en paiement à la livraison — le cas normal.
 */
export async function loadCodForMission(
  supabase: ServiceClient,
  mission: DeliveryOrder,
): Promise<CodState | null> {
  const orderId = mission.orderId;
  if (!orderId) return null;

  const BASE_COLUMNS = "id, payment_status, total_amount, currency, cod_amount, cod_collected_at, cod_incident";

  let { data, error } = await supabase
    .from("orders")
    .select(`${BASE_COLUMNS}, cod_expected_amount`)
    .eq("id", orderId)
    .maybeSingle();

  /**
   * Base où la migration 62 n'a pas encore été exécutée : on relit sans la
   * colonne (le montant attendu retombe alors sur le total de la commande).
   */
  if (error && /cod_expected_amount/i.test(error.message ?? "")) {
    ({ data, error } = await supabase
      .from("orders")
      .select(BASE_COLUMNS)
      .eq("id", orderId)
      .maybeSingle());
  }

  if (error) {
    // Migration 58 absente : le paiement à la livraison n'existe simplement pas.
    if (/payment_status|cod_|does not exist|schema cache/i.test(error.message ?? "")) return null;
    throw new HttpError(500, `Commande illisible : ${error.message}`);
  }
  if (!data) return null;

  const state = mapCodRow(data as DbRow);
  return state.paymentStatus === "cod_pending" || state.paymentStatus === "cod_collected"
    ? state
    : null;
}

/**
 * Le livreur déclare l'encaissement (ou un incident) AVANT la remise.
 * Le montant est plafonné au total de la commande : on ne collecte pas plus que
 * ce qui est dû, et un montant inférieur est conservé tel quel (paiement partiel
 * explicitement tracé).
 */
export async function declareCodCollection(
  supabase: ServiceClient,
  params: {
    mission: DeliveryOrder;
    driverUserId: string;
    collected: boolean;
    amount: number | null;
    incident: string | null;
  },
): Promise<CodState> {
  const { mission, driverUserId } = params;

  if (!COD_DECLARABLE_STATUSES.includes(mission.status)) {
    throw new HttpError(
      409,
      "L'encaissement se déclare une fois arrivé chez le client.",
      { status: mission.status },
    );
  }

  const state = await loadCodForMission(supabase, mission);
  if (!state) {
    throw new HttpError(409, "Cette commande n'est pas en paiement à la livraison.");
  }
  if (state.paymentStatus === "cod_collected") {
    throw new HttpError(409, "L'encaissement a déjà été déclaré pour cette commande.");
  }

  if (!params.collected) {
    const reason = (params.incident ?? "").trim();
    if (reason.length === 0) {
      throw new HttpError(
        400,
        "Indiquez pourquoi le paiement n'a pas été encaissé : le colis ne peut pas être remis sans trace.",
      );
    }

    const { error } = await supabase
      .from("orders")
      .update({ cod_incident: reason.slice(0, 500) })
      .eq("id", state.orderId);

    if (error) throw new HttpError(500, `Incident non enregistré : ${error.message}`);

    return { ...state, incident: reason.slice(0, 500) };
  }

  const requested = params.amount === null ? state.expectedAmount : params.amount;
  if (!Number.isFinite(requested) || requested < 0) {
    throw new HttpError(400, "Montant encaissé invalide.");
  }
  if (requested > state.expectedAmount) {
    throw new HttpError(
      409,
      `Le montant encaissé ne peut pas dépasser ${state.expectedAmount.toLocaleString("fr-FR")} ${state.currency}.`,
    );
  }

  const collectedAt = new Date().toISOString();

  const { error } = await supabase
    .from("orders")
    .update({
      payment_status: "cod_collected",
      cod_amount: requested,
      cod_collected_at: collectedAt,
      cod_collected_by: driverUserId,
      cod_incident: null,
    })
    .eq("id", state.orderId);

  if (error) throw new HttpError(500, `Encaissement non enregistré : ${error.message}`);

  return { ...state, paymentStatus: "cod_collected", collectedAmount: requested, collectedAt, incident: null };
}

/**
 * Contrôle AVANT la validation du code de livraison.
 *
 * Une commande en paiement à la livraison ne peut pas être remise tant que le
 * livreur n'a rien déclaré : ni encaissement, ni incident. C'est ce qui empêche
 * de « livrer sans être payé » par simple oubli.
 */
export async function assertCodSettledBeforeDelivery(
  supabase: ServiceClient,
  mission: DeliveryOrder,
): Promise<void> {
  const state = await loadCodForMission(supabase, mission);
  if (!state) return;
  if (state.paymentStatus === "cod_collected") return;
  if (state.incident) return;

  throw new HttpError(
    409,
    `Frais de livraison non encaissés : déclarez l'encaissement (${state.expectedAmount.toLocaleString("fr-FR")} ${state.currency}) ou un incident avant de valider la remise.`,
    { codPending: true, expectedAmount: state.expectedAmount, currency: state.currency },
  );
}
