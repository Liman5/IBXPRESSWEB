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
   * le livreur. En cas de montant manquant, faire vérifier la commande.
   */
  expectedAmount: number;
  currency: string;
  /** Montant réellement encaissé (null tant que rien n'est déclaré). */
  collectedAmount: number | null;
  collectedAt: string | null;
  /** Motif d'incident quand le colis est remis sans paiement. */
  incident: string | null;
  parcel?: boolean;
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
  const expected = Number(row.cod_expected_amount);
  if (
    row.cod_expected_amount == null ||
    !Number.isFinite(expected) ||
    expected <= 0 ||
    (row.currency === "XOF" && !Number.isSafeInteger(expected))
  ) {
    throw new HttpError(
      409,
      "Frais de livraison à vérifier avant encaissement.",
    );
  }

  return {
    orderId: String(row.id),
    paymentStatus: String(row.payment_status ?? "unpaid"),
    expectedAmount: expected,
    currency: String(row.currency ?? "XOF"),
    collectedAmount:
      row.cod_amount === null || row.cod_amount === undefined
        ? null
        : asNumber(row.cod_amount),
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

  const { data, error } = await supabase
    .from("orders")
    .select(
      "id,payment_status,payment_method,currency,cod_amount,cod_expected_amount,cod_collected_at,cod_incident",
    )
    .eq("id", orderId)
    .maybeSingle();
  if (error || !data)
    throw new HttpError(503, "Impossible de vérifier le mode de règlement.");
  if (!["cod_pending", "cod_collected"].includes(data.payment_status)) {
    if (
      data.payment_method === "cash_on_delivery" ||
      Number(data.cod_expected_amount) > 0
    )
      throw new HttpError(409, "Statut des frais de livraison à vérifier.");
    return null;
  }
  if (
    mission.pricing.deliveryFee !== Number(data.cod_expected_amount) &&
    process.env.TRUST_PARCEL_CASH === "enabled"
  ) {
    const { data: parcel, error: failed } = await supabase.rpc(
      "trust_parcel_cash",
      { p_order: orderId, p_mission: mission.id },
    );
    if (failed || !parcel)
      throw new HttpError(409, "Vérifiez le détail des frais de chaque colis.");
    const state = mapCodRow(parcel);
    if (
      mission.pricing.deliveryFee !== state.expectedAmount ||
      mission.pricing.currency !== state.currency
    )
      throw new HttpError(409, "Frais du colis à actualiser.");
    return { ...state, parcel: true };
  }
  const state = mapCodRow(data);
  if (
    mission.pricing.deliveryFee !== state.expectedAmount ||
    mission.pricing.currency !== state.currency
  )
    throw new HttpError(
      409,
      "Vérification requise pour la répartition des frais par colis.",
    );
  return state;
}

/**
 * Le livreur déclare l'encaissement (ou un incident) AVANT la remise.
 * Un écart de caisse relève du parcours incident.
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
    throw new HttpError(
      409,
      "Cette commande n'est pas en paiement à la livraison.",
    );
  }
  if (state.paymentStatus === "cod_collected") {
    throw new HttpError(
      409,
      "L'encaissement a déjà été déclaré pour cette commande.",
    );
  }

  if (state.parcel) {
    const reason = params.incident?.trim().slice(0, 500);
    if (!params.collected && !reason)
      throw new HttpError(400, "Indiquez le motif de l’incident.");
    if (params.collected && params.amount !== state.expectedAmount)
      throw new HttpError(409, "Confirmez le montant exact du colis.");
    const { data, error } = await supabase.rpc("trust_parcel_cash", {
      p_order: state.orderId,
      p_mission: mission.id,
      p_actor: driverUserId,
      p_amount: params.collected ? params.amount : null,
      p_reason: params.collected ? null : reason,
    });
    if (error || !data)
      throw new HttpError(
        409,
        "Encaissement du colis à contrôler. Vérifiez le relevé.",
      );
    return { ...mapCodRow(data), parcel: true };
  }
  if (!params.collected) {
    const reason = (params.incident ?? "").trim();
    if (reason.length === 0) {
      throw new HttpError(
        400,
        "Indiquez pourquoi le paiement n'a pas été encaissé : le colis ne peut pas être remis sans trace.",
      );
    }

    const { data, error } = await supabase
      .from("orders")
      .update({ cod_incident: reason.slice(0, 500) })
      .eq("id", state.orderId)
      .eq("payment_status", "cod_pending")
      .select("id")
      .maybeSingle();
    if (error || !data)
      throw new HttpError(
        409,
        "Incident non enregistré. Actualisez la commande.",
      );

    return { ...state, incident: reason.slice(0, 500) };
  }

  const requested =
    params.amount === null ? state.expectedAmount : params.amount;
  if (!Number.isFinite(requested) || requested < 0) {
    throw new HttpError(400, "Montant encaissé invalide.");
  }
  if (requested !== state.expectedAmount)
    throw new HttpError(
      409,
      "Montant différent des frais annoncés. Signalez un incident.",
    );
  const collectedAt = new Date().toISOString();

  const { data, error } = await supabase
    .from("orders")
    .update({
      payment_status: "cod_collected",
      cod_amount: requested,
      cod_collected_at: collectedAt,
      cod_collected_by: driverUserId,
      cod_incident: null,
    })
    .eq("id", state.orderId)
    .eq("payment_status", "cod_pending")
    .eq("cod_expected_amount", requested)
    .is("cod_incident", null)
    .select("id")
    .maybeSingle();
  if (error || !data)
    throw new HttpError(
      409,
      "Encaissement non enregistré. Vérifiez le dossier avant toute nouvelle tentative.",
    );

  return {
    ...state,
    paymentStatus: "cod_collected",
    collectedAmount: requested,
    collectedAt,
    incident: null,
  };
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
): Promise<CodState | null> {
  const state = await loadCodForMission(supabase, mission);
  if (!state) return null;
  if (state.paymentStatus === "cod_collected" || state.incident) return state;

  throw new HttpError(
    409,
    `Frais de livraison non encaissés : déclarez l'encaissement (${state.expectedAmount.toLocaleString("fr-FR")} ${state.currency}) ou un incident avant de valider la remise.`,
    {
      codPending: true,
      expectedAmount: state.expectedAmount,
      currency: state.currency,
    },
  );
}
