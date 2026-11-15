/**
 * IBXpress – Santé d'une commande (E8). Module PUR, testable.
 *
 * OBJECTIF : repérer les commandes ANORMALES (aucune réception définie, total
 * incohérent, mission bloquée, impayée depuis longtemps) et décider, avec des
 * règles strictes, si l'administration peut les SUPPRIMER.
 *
 * RÈGLE D'OR : une suppression ne doit jamais effacer une trace d'argent ni une
 * opération logistique réelle.
 *
 * La base applique la même barrière : `delivery_orders.order_id` est en
 * `ON DELETE RESTRICT` (une mission bloque la suppression) et les lignes filles
 * (`order_items`, `order_deliveries`, codes de retrait) sont en `ON DELETE
 * CASCADE` — supprimer la commande ne laisse donc aucun orphelin.
 */

export type OrderHealthCode =
  | "no_reception"
  | "amount_mismatch"
  | "quote_never_priced"
  | "mission_missing"
  | "mission_stuck"
  | "stale_unpaid";

export type OrderHealthSeverity = "blocking" | "warning" | "info";

export interface OrderHealthReason {
  code: OrderHealthCode;
  label: string;
  severity: OrderHealthSeverity;
}

export interface OrderHealthInput {
  id: string;
  status: string;
  paymentStatus: string;
  paymentMethod?: string | null;
  createdAt?: string | null;
  totalAmount: number;
  discountAmount?: number;
  /** Somme des lignes de commande. */
  itemsAmount: number;
  deliveries: readonly {
    mode: string;
    amount: number | null;
    priceKind?: string;
    status?: string;
  }[];
  /** Mode choisi côté client (legacy) quand aucune ligne `order_deliveries` n'existe. */
  deliveryMethod?: string | null;
  codExpectedAmount?: number | null;
  walletTransactionId?: string | null;
  missions: readonly { id: string; status: string }[];
  /** Injectable pour les tests (défaut : maintenant). */
  now?: Date;
}

export interface OrderHealthResult {
  reasons: OrderHealthReason[];
  deletable: boolean;
  blockers: string[];
  computedTotal: number;
  difference: number;
}

/** Statuts qui prouvent qu'une opération réelle a eu lieu. */
const LIVE_STATUSES = ["shipped", "in_delivery", "delivered", "picked_up", "ready_for_pickup"];

/** Statuts de paiement qui prouvent qu'un encaissement existe. */
const SETTLED_PAYMENT = ["paid", "cod_collected"];

/** Statuts de paiement qui attendent encore un encaissement. */
const PENDING_CASH = ["cod_pending", "cod_incident"];

/** Statuts de mission qui montrent une prise en charge logistique. */
const LIVE_MISSION = [
  "assigned",
  "accepted",
  "pickup_ready",
  "picked_up",
  "in_transit",
  "driver_arrived_delivery",
  "delivery_verification",
  "delivered",
  "failed",
  "returned",
];

const STALE_DAYS = 7;

/**
 * Délai avant de considérer qu'une expédition AURAIT DÛ être créée : un vendeur
 * prépare son colis, il ne l'expédie pas à la seconde où la commande est payée.
 * (Sans ce délai, toute commande du jour serait signalée à tort.)
 */
const MISSION_EXPECTED_HOURS = 48;

function round(amount: number): number {
  return Math.round(amount * 100) / 100;
}

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Classe une commande : quels problèmes, et peut-on la supprimer ?
 * Aucune décision n'est prise sur l'argent : on ne fait que constater.
 */
export function assessOrderHealth(input: OrderHealthInput): OrderHealthResult {
  const status = String(input.status ?? "").toLowerCase();
  const paymentStatus = String(input.paymentStatus ?? "unpaid").toLowerCase();
  const reasons: OrderHealthReason[] = [];
  const blockers: string[] = [];

  /* ── 1. Réception définie ? ─────────────────────────────────────────────── */
  const hasDeliveryRow = input.deliveries.length > 0;
  const hasDeliveryMethod = Boolean(input.deliveryMethod && input.deliveryMethod.length > 0);
  if (!hasDeliveryRow && !hasDeliveryMethod) {
    reasons.push({
      code: "no_reception",
      label: "Aucun mode de réception enregistré (ni livraison, ni retrait)",
      severity: "blocking",
    });
  }

  /* ── 2. Total cohérent ? ────────────────────────────────────────────────── */
  const deliveryFirm = input.deliveries.reduce(
    (sum, delivery) =>
      delivery.amount === null || delivery.amount === undefined ? sum : sum + num(delivery.amount),
    0,
  );
  const computedTotal = round(num(input.itemsAmount) - num(input.discountAmount) + deliveryFirm);
  const difference = round(num(input.totalAmount) - computedTotal);
  if (Math.abs(difference) >= 0.01) {
    reasons.push({
      code: "amount_mismatch",
      label: `Total incohérent : ${difference > 0 ? "+" : ""}${difference.toLocaleString("fr-FR")}`,
      severity: "warning",
    });
  }

  /* ── 3. Devis jamais chiffré ────────────────────────────────────────────── */
  const pendingQuote = input.deliveries.some(
    (delivery) =>
      (delivery.amount === null || delivery.amount === undefined) &&
      ["quote_requested", "quote_proposed"].includes(String(delivery.status ?? "")),
  );
  if (pendingQuote) {
    reasons.push({
      code: "quote_never_priced",
      label: "Frais de livraison sur devis, jamais chiffrés par le vendeur",
      severity: "warning",
    });
  }

  /* ── 4. Mission attendue / bloquée ──────────────────────────────────────── */
  const liveMissions = input.missions.filter((mission) => LIVE_MISSION.includes(mission.status));
  const createdMissions = input.missions.filter((mission) => mission.status === "created");

  const now = input.now ?? new Date();
  const createdAt = input.createdAt ? new Date(input.createdAt) : null;
  const ageHours =
    createdAt && !Number.isNaN(createdAt.getTime())
      ? (now.getTime() - createdAt.getTime()) / 3_600_000
      : 0;

  const requiresMission = input.deliveries.some(
    (delivery) => delivery.mode !== "seller_pickup" && delivery.mode !== "pickup_point",
  );
  const isFinal = ["delivered", "picked_up"].includes(status);
  if (
    requiresMission &&
    input.missions.length === 0 &&
    !isFinal &&
    status !== "cancelled" &&
    ageHours >= MISSION_EXPECTED_HOURS
  ) {
    reasons.push({
      code: "mission_missing",
      label: "Livraison choisie mais aucune expédition créée par le vendeur",
      severity: "warning",
    });
  }

  if (createdMissions.length > 0) {
    reasons.push({
      code: "mission_stuck",
      label: "Expédition créée mais jamais confirmée (mission bloquée)",
      severity: "warning",
    });
  }

  /* ── 5. Impayée depuis longtemps ────────────────────────────────────────── */
  if (createdAt && !Number.isNaN(createdAt.getTime())) {
    const ageDays = ageHours / 24;
    if (ageDays >= STALE_DAYS && ["unpaid", "declared"].includes(paymentStatus)) {
      reasons.push({
        code: "stale_unpaid",
        label: `Impayée depuis ${Math.floor(ageDays)} jour(s)`,
        severity: "info",
      });
    }
  }

  /* ── 6. Suppression : les blocages priment toujours ─────────────────────── */
  if (SETTLED_PAYMENT.includes(paymentStatus)) {
    blockers.push("un paiement a été encaissé (en ligne ou à la livraison)");
  }
  if (PENDING_CASH.includes(paymentStatus)) {
    blockers.push("des frais restent à encaisser à la livraison");
  }
  if (paymentStatus === "refunded") blockers.push("la commande a été remboursée");
  if (input.walletTransactionId) blockers.push("un débit du portefeuille IBX est rattaché");
  if (LIVE_STATUSES.includes(status)) blockers.push(`la commande est au statut « ${status} »`);
  /*
   * TOUTE mission rattachée bloque la suppression : c'est aussi la règle de la
   * base (`delivery_orders.order_id` en `ON DELETE RESTRICT`). On ne supprime
   * pas une commande dont une expédition garde la trace.
   */
  if (input.missions.length > 0) {
    blockers.push(
      liveMissions.length > 0
        ? "une expédition existe déjà (mission en cours ou terminée)"
        : "une expédition est rattachée à cette commande",
    );
  }

  return { reasons, deletable: blockers.length === 0, blockers, computedTotal, difference };
}

/** La commande doit-elle apparaître dans la file « à vérifier » ? */
export function needsReview(health: OrderHealthResult): boolean {
  return health.reasons.length > 0;
}

