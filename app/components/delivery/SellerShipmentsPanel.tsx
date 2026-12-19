"use client";
import MissionMapPanel from "./DeferredMissionMap";
import { Network, sendNetwork } from "./DeliveryHub";

/**
 * IBXpress – Livraison : expéditions côté vendeur (§6, §29).
 *
 * Le vendeur crée l'expédition d'un de ses articles (mode + colis + adresse de
 * livraison), confirme l'envoi (§1 : commande payée/confirmée), valide un devis
 * de livraison (§3) ou annule avant collecte. Le prix est TOUJOURS calculé par
 * le serveur : aucun montant n'est envoyé depuis ce formulaire.
 */

import { useCallback, useEffect, useState } from "react";

import { Builder } from "./Runs";
import { steps } from "../../lib/delivery/steps";
import MissionDistancePanel from "./MissionDistancePanel";
import SellerTeamAssignment from "./SellerTeamAssignment";
import SellerCarrierPanel from "./SellerCarrierPanel";
import MissionIssuePanel from "./MissionIssuePanel";
import SellerPickupCodePanel from "./SellerPickupCodePanel";
import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import ConfirmDialog from "../ui/ConfirmDialog";
import ResultDialog from "../ui/ResultDialog";
import {
  ORDER_CANCEL_OTHER,
  ORDER_CANCEL_REASONS,
  isCancelReasonReady,
} from "../../lib/orders/cancelReasons";
import {
  DELIVERY_MODE_LABELS,
  DELIVERY_STATUS_LABELS,
  type DeliveryMode,
  type DeliveryStatus,
} from "../../lib/delivery/constants";
import {
  SHIPMENT_EXECUTIONS,
  SHIPMENT_EXECUTION_OPTIONS,
  executionOption,
  executionToMode,
  type ShipmentExecution,
  type ShipmentExecutionOption,
} from "../../lib/delivery/shipmentOptions";
import { buildSellerPriceSummary, findModePrice } from "../../lib/delivery/sellerPriceSummary";
import type {
  MissionActionResponse,
  MissionsListResponse,
  SellerShippableOrdersResponse,
} from "../../lib/delivery/apiTypes";
import type { DeliveryOrder, SellerOrderPricing, ShippableOrder } from "../../lib/delivery/types";
import type { SellerDeliveryHistoryItem } from "../../lib/delivery/sellerHistoryService";

const STATUS_STYLES: Record<string, string> = {
  created: "bg-gray-100 text-gray-700",
  waiting_for_driver: "bg-orange-100 text-orange-700",
  driver_assigned: "bg-blue-100 text-blue-700",
  cancelled: "bg-red-100 text-red-700",
};

const EMPTY_FORM = {
  orderId: "",
  /**
   * E5 — mode d'EXÉCUTION choisi (network / team / self / external).
   * `mode` en est déduit : l'écran ne expose plus de vocabulaire interne.
   */
  execution: "network" as ShipmentExecution,
  description: "",
  value: "",
  weightKg: "",
  volumeLitres: "",
  isFragile: false,
  address: "",
  city: "",
  contactName: "",
  contactPhone: "",
  instructions: "",
};

function formatAmount(amount: number | null, currency: string): string {
  if (amount === null) return "sur devis";
  return `${amount.toLocaleString("fr-FR")} ${currency}`;
}

/**
 * Lien de CONSULTATION du lieu de livraison, avant d'engager quoi que ce soit.
 *
 * Coordonnées d'abord (position exacte) ; sinon recherche par adresse. Aucun
 * point n'est inventé : sans coordonnée ni adresse, aucun lien n'est proposé.
 */
function mapHrefForOrder(order: ShippableOrder | null): string | null {
  if (!order) return null;

  const { lat, lng, address, city } = order.dropoff;
  if (typeof lat === "number" && typeof lng === "number") {
    return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;
  }

  const query = [address, city].filter((part) => typeof part === "string" && part.length > 0).join(", ");
  return query.length > 0
    ? `https://www.openstreetmap.org/search?query=${encodeURIComponent(query)}`
    : null;
}

/** Types de dialogue : toute action passe par une confirmation explicite. */
type PanelDialog =
  | { kind: "confirm_delivery" }
  | { kind: "change_mode"; mission: DeliveryOrder; option: ShipmentExecutionOption }
  | { kind: "confirm_mission"; mission: DeliveryOrder }
  | { kind: "cancel_mission"; mission: DeliveryOrder }
  | { kind: "cancel_order"; order: ShippableOrder }
  | null;

import { supabase } from "../../lib/supabaseClient";
export default function SellerShipmentsPanel() {
  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let timer: ReturnType<typeof setTimeout>,
      closed = false,
      rev = 0;
    const sync = () => {
      clearTimeout(timer);
      const n = ++rev;
      timer = setTimeout(async () => {
        const r = await deliveryApiFetch<MissionsListResponse>("/api/delivery/missions?scope=seller");
        if (!closed && rev === n && r.ok) setMissions(r.data.missions);
      }, 450);
    };
    const channel = client
      .channel("seller-shipments")
      .on("postgres_changes", { event: "*", schema: "public", table: "delivery_seller_signal" }, sync)
      .subscribe();
    return () => {
      closed = true;
      clearTimeout(timer);
      void client.removeChannel(channel);
    };
  }, []);

  const [directory, browse] = useState(false),
    [group, show] = useState("En cours");
  const category = (status: string) =>
    status === "created"
      ? "À traiter"
      : ["failed", "incident", "disputed", "suspended"].includes(status)
        ? "Incidents"
        : status.startsWith("return")
          ? "Retours"
          : ["delivered", "cancelled"].includes(status)
            ? "Historique"
            : "En cours";
  const [missions, setMissions] = useState<MissionsListResponse["missions"]>([]);

  /**
   * HISTORIQUE des expéditions terminées (livrées, annulées, retournées) : une
   * livraison terminée ne disparaît pas de l'espace vendeur.
   */
  const [history, setHistory] = useState<SellerDeliveryHistoryItem[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  /** Commandes du vendeur encore expédiables (§6), proposées au choix. */
  const [orders, setOrders] = useState<ShippableOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
 useEffect(()=>{const id=new URLSearchParams(location.search).get("missionId");if(id)setExpandedId(id)},[]);
  /**
   * Prix de livraison de la commande choisie : calculé PAR LE SERVEUR à partir
   * de la grille du vendeur (`GET /api/delivery/seller/orders/{id}/options`).
   * Le vendeur ne saisit plus aucun montant.
   */
  const [orderPricing, setOrderPricing] = useState<SellerOrderPricing | null>(null);
  const [pricingLoading, setPricingLoading] = useState(false);
  const [cancelReasons, setCancelReasons] = useState<Record<string, string>>({});
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [draftOrder, prepare] = useState("");
  const [creating, setCreating] = useState(false);
  /**
   * « Aucun livreur dans le pool » : le vendeur peut changer le mode d'exécution
   * d'une expédition déjà créée. On affiche le prix de chaque mode (grille du
   * vendeur) sans rien lui faire ressaisir.
   */
  const [changeModeMissionId, setChangeModeMissionId] = useState<string | null>(null);
  const [changeModePricing, setChangeModePricing] = useState<SellerOrderPricing | null>(null);
  const [changeModeLoading, setChangeModeLoading] = useState(false);

  /* Toute action (confirmer / annuler / changer) passe par une confirmation. */
  const [dialog, setDialog] = useState<PanelDialog>(null);
  const [cancelReasonCode, setCancelReasonCode] = useState(ORDER_CANCEL_REASONS[0].code);
  const [cancelReasonDetail, setCancelReasonDetail] = useState("");
  const [cancelOrderBusy, setCancelOrderBusy] = useState(false);

  /**
   * RÉSULTAT d'une action : toujours en POPUP (jamais un bandeau en haut).
   * `title` + `message` décrivent ce qui vient réellement de se passer.
   */
  const [result, setResult] = useState<{
    tone: "success" | "error" | "info";
    title: string;
    message: string;
  } | null>(null);

  const load = useCallback(async (): Promise<ShippableOrder[]> => {
    setError("");

    const [missionsResult, ordersResult] = await Promise.all([
      deliveryApiFetch<MissionsListResponse>("/api/delivery/missions?scope=seller"),
      deliveryApiFetch<SellerShippableOrdersResponse>("/api/delivery/seller/orders"),
    ]);

    if (!missionsResult.ok) {
      if (missionsResult.status !== 401 && missionsResult.status !== 403) {
        setError(`${missionsResult.error} ${formatApiDetails(missionsResult.details)}`.trim());
      }
      setMissions([]);
    } else {
      setMissions(missionsResult.data.missions);
    }

    /**
     * Les commandes à expédier ne sont pas bloquantes : si ce périmètre est
     * refusé, la saisie manuelle de l'identifiant de commande reste possible.
     */
    const nextOrders = ordersResult.ok ? ordersResult.data.orders : [];
    setOrders(nextOrders);

    setLoading(false);
    /* Renvoyées aussi à l'appelant : le « changer de mode » a besoin du frais. */
    return nextOrders;
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  /** Commandes sans expédition : celles qui attendent une action du vendeur. */
  useEffect(() => {
    if (group === "Historique")
      void deliveryApiFetch<{ history: SellerDeliveryHistoryItem[] }>(
        "/api/delivery/seller/history",
      ).then((r) => (r.ok ? setHistory(r.data.history) : setError(r.error)));
  }, [group, missions]);
  const shippableOrders = orders.filter((order) => order.missionId === null);

  /**
   * Mode de livraison choisi par le client pour la commande en cours de saisie
   * (migration 56). Affiché en rappel, et repris automatiquement dans le
   * formulaire par `selectOrder`.
   */
  const clientDeliveryOrder =
    shippableOrders.find((order) => order.orderId === form.orderId && order.deliveryMode) ?? null;

  const clientDelivery = clientDeliveryOrder
    ? {
        mode: clientDeliveryOrder.deliveryMode as DeliveryMode,
        amount: clientDeliveryOrder.deliveryAmount,
        currency: clientDeliveryOrder.deliveryCurrency ?? "",
      }
    : null;

  /**
   * E4 — Écart entre le mode PAYÉ par le client et le mode que le vendeur
   * s'apprête à exécuter. Un écart est permis, mais il exige un motif : il sera
   * journalisé et annoncé à l'acheteur.
   */
  /**
   * E5 — EXÉCUTION choisie par le vendeur, traduite en mode serveur.
   *
   * L'écran ne parle plus de « modes » internes : le vendeur choisit
   * « Réseau IBXpress », « Mon équipe », « Je livre moi-même » ou voit
   * « Transporteur externe — indisponible ». `chosenExecution` vaut `null`
   * pour une option indisponible : aucune expédition ne peut alors partir.
   */
  const executionChoice = executionOption(form.execution);
  const [target, choose] = useState("");
  const chosenExecution = executionToMode(form.execution);
  const mode: DeliveryMode = chosenExecution?.mode ?? "ibxpress_driver";

  const clientMode = clientDelivery?.mode ?? null;
  const modeChanged = clientMode !== null && mode !== clientMode;
  /**
   * E4 — le vendeur exécute parfois autrement que ce que le client a payé
   * (aucun livreur dans le pool IBXpress, par exemple). La règle l'autorise,
   * mais elle exige une TRACE. Le vendeur ne la rédige plus : elle est
   * construite ici, et reste journalisée + communiquée à l'acheteur.
   */
  const autoOverrideReason = modeChanged
    ? `Exécution en « ${executionChoice?.label ?? mode} » au lieu du mode choisi par le client (${clientMode ?? "inconnu"}) : indisponibilité du mode payé.`
    : null;
  /** Le client a choisi le retrait : aucune expédition ne doit être créée. */
  const pickupChosen = clientMode === "seller_pickup";

  /**
   * RÉCAPITULATIF DE PRIX de la commande choisie.
   *
   * Le mode affiché est celui que le vendeur s'apprête à exécuter : changer de
   * mode met donc le prix ET le total à jour (le tarif vient de SA grille, via
   * `delivery_rates`). Une commande déjà payée reste figée sur le montant réglé
   * par le client — le vendeur ne peut plus le modifier.
   */
  const pricingForSelection =
    orderPricing && orderPricing.orderId === form.orderId.trim() ? orderPricing : null;
  /** Commande sélectionnée : porte le NOM et le lieu du client à afficher. */
  const selectedOrder = shippableOrders.find((order) => order.orderId === form.orderId.trim()) ?? null;
  const draft =
    !!selectedOrder &&
    draftOrder === selectedOrder.orderId &&
    chosenExecution?.mode === "ibxpress_driver";
  const selectedMode = chosenExecution?.mode ?? pricingForSelection?.clientMode ?? null;
  const priceSummary = pricingForSelection
    ? buildSellerPriceSummary({
        productAmount: pricingForSelection.productAmount,
        currency: pricingForSelection.currency,
        mode: selectedMode,
        prices: pricingForSelection.prices,
        paid: pricingForSelection.paid,
        locked: pricingForSelection.locked,
      })
    : null;
  /** Option choisie mais indisponible (transporteur externe). */
  const executionUnavailable = executionChoice !== null && !executionChoice.available;

  /**
   * §6 : choisir la commande remplit l'adresse de livraison, le contenu et la
   * valeur du colis depuis la commande elle-même. Le vendeur n'a plus rien à
   * recopier — et le bouton de création n'est plus inactif sans explication.
   */
  /**
   * Sélection d'une commande : le formulaire se remplit (mode, colis, adresse) et
   * le SERVEUR calcule le prix de CHAQUE mode à partir de la grille du vendeur.
   * Aucun montant de livraison n'est saisi sur cet écran.
   */
  async function selectOrder(
    orderId: string,
    options: { execution?: ShipmentExecution; order?: ShippableOrder } = {},
  ) {
    setOrderPricing(null);

    const order = options.order ?? shippableOrders.find((item) => item.orderId === orderId);
    if (!order) {
      setForm({ ...form, orderId });
      return;
    }

    setForm({
      ...form,
      orderId: order.orderId,
      /*
       * E4 — LE MODE VIENT DU CLIENT.
       * Le formulaire reprend le mode payé au panier : le vendeur n'a plus à le
       * redécider à chaque expédition (c'était la source des écarts entre le mode
       * payé et le mode exécuté). Sans choix enregistré (commande ancienne), on
       * conserve l'option courante. `options.execution` sert au « changer de
       * mode » (aucun livreur disponible).
       */
      execution:
        options.execution ??
        (order.deliveryMode
          ? order.deliveryMode === "seller_driver"
            ? SHIPMENT_EXECUTIONS.TEAM
            : order.deliveryMode === "ibxpress_driver"
              ? SHIPMENT_EXECUTIONS.NETWORK
              : form.execution
          : form.execution),
      description: order.parcelDescription ?? form.description,
      value: order.sellerAmount > 0 ? String(order.sellerAmount) : form.value,
      address: order.dropoff.address,
      city: order.dropoff.city ?? "",
      contactName: order.dropoff.contactName ?? "",
      contactPhone: order.dropoff.contactPhone ?? "",
    });

    /* Prix par mode : le serveur seul connaît la grille (et le poids du colis). */
    const cleanId = order.orderId.trim();
    if (cleanId.length === 0) return;

    setPricingLoading(true);
    const pricing = await deliveryApiFetch<SellerOrderPricing>(
      `/api/delivery/seller/orders/${encodeURIComponent(cleanId)}/options`,
    );
    setPricingLoading(false);

    if (!pricing.ok) {
      /* Le calcul en échec est annoncé ; il n'empêche pas de préparer le colis. */
      setError(`${pricing.error} ${formatApiDetails(pricing.details)}`.trim());
      return;
    }

    setOrderPricing(pricing.data);
  }

  /**
   * UN SEUL BLOC : créer ET confirmer la livraison.
   *
   * Le vendeur a tout sous les yeux (client, colis, mode, prix déjà défini) ;
   * il confirme une fois, et la recherche de livreur démarre. Plus d'aller-retour
   * « créer l'expédition, puis revenir confirmer ».
   *
   * Aucun montant n'est envoyé : le serveur recalcule avec la grille du vendeur.
   */
  async function confirmDelivery() {
    setCreating(true);
    setError("");
    setInfo("");

    /*
     * E5 — garde d'écran : une option indisponible (transporteur externe) ne
     * doit jamais produire de requête. Le serveur refuse aussi (409).
     */
    if (!chosenExecution) {
      setCreating(false);
      setResult({
        tone: "error",
        title: "Livraison impossible",
        message: `« ${executionChoice?.label ?? "Cette option"} » est indisponible pour le moment : choisissez le réseau IBXpress, votre équipe, ou livrez vous-même.`,
      });
      return;
    }

    /* Pas de prix certain = rien à confirmer : la définition se fait au chat. */
    if (!priceSummary?.deliveryDefined) {
      setCreating(false);
      setResult({
        tone: "error",
        title: "Prix de livraison manquant",
        message: "Frais de livraison à définir dans la facture du chat avant de confirmer la livraison.",
      });
      return;
    }

    const created = await deliveryApiFetch<{ mission: DeliveryOrder }>("/api/delivery/missions", {
      method: "POST",
      body: JSON.stringify({
        orderId: form.orderId.trim(),
        mode: chosenExecution.mode,
        /* E5 : le vendeur exécute lui-même (aucun membre d'équipe). */
        selfDelivery: chosenExecution.selfDelivery,
        /* E4 : trace AUTOMATIQUE quand le mode diffère de celui payé. */
        modeOverrideReason: autoOverrideReason,
        parcel: {
          description: form.description.trim() || null,
          value: form.value.trim() === "" ? 0 : Number(form.value),
          weightKg: form.weightKg.trim() === "" ? null : Number(form.weightKg),
          volumeLitres: form.volumeLitres.trim() === "" ? null : Number(form.volumeLitres.replace(",", ".")),
          isFragile: form.isFragile,
        },
        dropoff: {
          address: form.address.trim(),
          ...(draft && selectedOrder && form.address.trim() === selectedOrder.dropoff.address.trim()
            ? { lat: selectedOrder.dropoff.lat, lng: selectedOrder.dropoff.lng }
            : {}),
          city: form.city.trim() || null,
          contactName: form.contactName.trim() || null,
          contactPhone: form.contactPhone.trim() || null,
          instructions: form.instructions.trim() || null,
        },
      }),
    });

    if (!created.ok) {
      setCreating(false);
      setResult({
        tone: "error",
        title: "Livraison non créée",
        message: `${created.error} ${formatApiDetails(created.details)}`.trim(),
      });
      return;
    }

    if (draft) {
      prepare("");
      setCreating(false);
      setForm({ ...EMPTY_FORM });
      setInfo("Colis prêt pour une tournée. Aucune offre individuelle envoyée.");
      await load();
      return;
    }
    if (target && chosenExecution.mode === "ibxpress_driver") {
      const sent = await sendNetwork({
        action: "offer",
        id: target,
        missionId: created.data.mission.id,
      });
      if (!sent.ok) {
        setCreating(false);
        setError(sent.error + " Expédition créée sans publication.");
        await load();
        return;
      }
    }
    /* Confirmation IMMÉDIATE : c'est elle qui déclenche la recherche de livreur. */
    const confirmed = await deliveryApiFetch<MissionActionResponse>(
      `/api/delivery/missions/${created.data.mission.id}/actions`,
      { method: "POST", body: JSON.stringify({ action: "confirm" }) },
    );

    setCreating(false);

    if (!confirmed.ok) {
      setResult({
        tone: "error",
        title: "Expédition créée, non confirmée",
        message:
          `${confirmed.error} ${formatApiDetails(confirmed.details)}`.trim() +
          " La commande est enregistrée : remettez l'expédition dans la pool depuis la liste.",
      });
      await load();
      return;
    }

    setResult({
      tone: "success",
      title: "Livraison confirmée",
      message:
        target && chosenExecution.mode === "ibxpress_driver"
          ? "Proposition envoyée au livreur choisi."
          : "L'expédition est dans la pool : les livreurs éligibles sont prévenus. La commande n'est pas modifiée et aucun remboursement n'est déclenché.",
    });
    setForm({ ...EMPTY_FORM });
    setOrderPricing(null);
    await load();
  }

  /**
   * « AUCUN LIVREUR DANS LE POOL » : changer le mode d'exécution.
   *
   * Le vendeur a d'abord choisi le réseau IBXpress ; aucun livreur n'accepte.
   * Il peut basculer sur son équipe ou livrer lui-même. Rien n'est ressaisi et
   * le PRIX PAYÉ PAR LE CLIENT NE CHANGE PAS : on annule l'expédition en cours,
   * puis on recrée + confirme avec le nouveau mode. Le motif E4 est construit
   * automatiquement et reste journalisé + communiqué à l'acheteur.
   */
  async function applyModeChange(mission: DeliveryOrder, option: ShipmentExecutionOption) {
    if (!option.available || !option.mode) return;

    setBusyId(mission.id);
    setError("");
    setInfo("");

    /* 1. Libérer la commande : une expédition active bloque le changement. */
    const cancellable = ["created", "waiting_for_driver", "driver_assigned"].includes(mission.status);
    if (cancellable) {
      const cancelled = await deliveryApiFetch<MissionActionResponse>(
        `/api/delivery/missions/${mission.id}/actions`,
        {
          method: "POST",
          body: JSON.stringify({
            action: "cancel",
            reason: "Aucun livreur disponible : changement de mode de livraison.",
          }),
        },
      );

      if (!cancelled.ok) {
        setBusyId(null);
        setResult({
          tone: "error",
          title: "Changement impossible",
          message: `${cancelled.error} ${formatApiDetails(cancelled.details)}`.trim(),
        });
        return;
      }
    }

    /* 2. Recréer + confirmer avec le nouveau mode (données de la commande). */
    const recreated = await deliveryApiFetch<{ mission: DeliveryOrder }>("/api/delivery/missions", {
      method: "POST",
      body: JSON.stringify({
        orderId: mission.orderId,
        mode: option.mode,
        selfDelivery: option.selfDelivery,
        modeOverrideReason: `Aucun livreur disponible en « ${
          DELIVERY_MODE_LABELS[mission.mode] ?? mission.mode
        } » : livraison assurée par « ${option.label} ».`,
        parcel: mission.parcel,
        dropoff: {
          address: mission.dropoff.address,
          city: mission.dropoff.city,
          contactName: mission.dropoff.contactName ?? null,
          contactPhone: mission.dropoff.contactPhone ?? null,
          instructions: mission.dropoff.instructions ?? null,
        },
      }),
    });

    if (!recreated.ok) {
      setBusyId(null);
      setResult({
        tone: "error",
        title: "Changement incomplet",
        message:
          `${recreated.error} ${formatApiDetails(recreated.details)}`.trim() +
          " L'ancienne expédition est retirée de la pool : relancez la livraison depuis la liste.",
      });
      await load();
      return;
    }

    const confirmed = await deliveryApiFetch<MissionActionResponse>(
      `/api/delivery/missions/${recreated.data.mission.id}/actions`,
      { method: "POST", body: JSON.stringify({ action: "confirm" }) },
    );

    setBusyId(null);
    setChangeModeMissionId(null);
    setChangeModePricing(null);

    if (!confirmed.ok) {
      setResult({
        tone: "error",
        title: "Mode changé, expédition non confirmée",
        message:
          `${confirmed.error} ${formatApiDetails(confirmed.details)}`.trim() +
          " Remettez l'expédition dans la pool depuis la liste.",
      });
      await load();
      return;
    }

    setResult({
      tone: "success",
      title: "Mode de livraison changé",
      message: `« ${option.label} » : la nouvelle expédition est dans la pool. La commande et le paiement du client n'ont pas changé — aucun remboursement.`,
    });
    await load();
  }

  /** Ouvre le sélecteur de mode d'une mission (prix de chaque mode). */
  async function openModeChange(mission: DeliveryOrder) {
    setChangeModeMissionId(mission.id);
    setChangeModePricing(null);
    setError("");
    setInfo("");
    setChangeModeLoading(true);

    const result = await deliveryApiFetch<SellerOrderPricing>(
      `/api/delivery/seller/orders/${encodeURIComponent(mission.orderId)}/options`,
    );

    setChangeModeLoading(false);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }

    setChangeModePricing(result.data);
  }

  /* ── ANNULATION DE LA COMMANDE (remboursement produit + livraison) ───────── */

  function openCancelOrder(order: ShippableOrder) {
    setCancelReasonCode(ORDER_CANCEL_REASONS[0].code);
    setCancelReasonDetail("");
    setError("");
    setInfo("");
    setDialog({ kind: "cancel_order", order });
  }

  /**
   * Annule la commande ET rembourse le client.
   *
   * Le serveur fait tout : `cancel_order` (statut + stock) puis
   * `wallet_refund_order` (écriture inverse : produit + livraison + commission).
   * L'écran ne fait qu'afficher ce qui a réellement été rendu.
   */
  async function submitCancelOrder(order: ShippableOrder) {
    setCancelOrderBusy(true);
    setError("");
    setInfo("");

    const result = await deliveryApiFetch<{
      refund: { refunded: boolean; amount: number; currency: string } | null;
      refundError: string | null;
    }>(`/api/orders/${order.orderId}/cancel`, {
      method: "POST",
      body: JSON.stringify({
        reasonCode: cancelReasonCode,
        reasonDetail: cancelReasonDetail,
      }),
    });

    setCancelOrderBusy(false);

    if (!result.ok) {
      setResult({
        tone: "error",
        title: "Annulation impossible",
        message: `${result.error} ${formatApiDetails(result.details)}`.trim(),
      });
      return;
    }

    setDialog(null);
    setForm({ ...EMPTY_FORM });
    setOrderPricing(null);

    if (result.data.refund) {
      setResult({
        tone: "success",
        title: "Commande annulée et remboursée",
        message: `${result.data.refund.amount.toLocaleString("fr-FR")} ${
          result.data.refund.currency
        } remboursés sur le portefeuille du client (produit + livraison). Le client a reçu une notification.`,
      });
    } else if (result.data.refundError) {
      setResult({
        tone: "error",
        title: "Commande annulée, remboursement à reprendre",
        message: result.data.refundError,
      });
    } else {
      setResult({
        tone: "info",
        title: "Commande annulée",
        message: "Aucun montant n'avait été encaissé en ligne : aucun remboursement n'est nécessaire.",
      });
    }

    await load();
  }

  /** Exécute l'action CONFIRMÉE dans la boîte de dialogue. */
  function runDialog() {
    const current = dialog;
    if (!current) return;

    if (current.kind === "cancel_order") {
      void submitCancelOrder(current.order);
      return;
    }

    setDialog(null);

    if (current.kind === "confirm_delivery") void confirmDelivery();
    if (current.kind === "change_mode") void applyModeChange(current.mission, current.option);
    if (current.kind === "confirm_mission") void runAction(current.mission, "confirm");
    if (current.kind === "cancel_mission") {
      void runAction(current.mission, "cancel", {
        reason: cancelReasons[current.mission.id]?.trim() || "Annulation demandée par le vendeur.",
      });
    }
  }

  const dialogTitle =
    dialog?.kind === "confirm_delivery"
      ? draft
        ? "Préparer pour une tournée ?"
        : "Confirmer la livraison ?"
      : dialog?.kind === "change_mode"
        ? "Changer le mode de livraison ?"
        : dialog?.kind === "confirm_mission"
          ? "Remettre cette expédition dans la pool ?"
          : dialog?.kind === "cancel_mission"
            ? "Annuler cette expédition ?"
            : dialog?.kind === "cancel_order"
              ? "Annuler la commande et rembourser le client ?"
              : "";

  const dialogMessage =
    dialog?.kind === "confirm_delivery"
      ? draft
        ? "Ce colis restera en attente jusqu’à votre confirmation. Renseignez son poids réel."
        : "L'expédition sera créée et confirmée immédiatement : les livreurs éligibles seront prévenus."
      : dialog?.kind === "change_mode"
        ? `« ${dialog.option.label} » : seule l'expédition est retirée de la pool puis relancée. La commande n'est PAS annulée, le paiement du client ne change pas et aucun remboursement n'est déclenché.`
        : dialog?.kind === "confirm_mission"
          ? "La recherche d'un livreur démarrera immédiatement. À utiliser seulement si l'expédition n'est pas partie automatiquement."
          : dialog?.kind === "cancel_mission"
            ? "L'expédition sera annulée. La commande reste à traiter."
            : dialog?.kind === "cancel_order"
              ? "La commande passera à « Annulée ». Le client sera remboursé de ce qu'il a payé (produit + livraison) sur son portefeuille IBX et prévenu par notification."
              : "";

  const cancelReasonReady = isCancelReasonReady(cancelReasonCode, cancelReasonDetail);

  async function runAction(
    mission: DeliveryOrder,
    action: "confirm" | "cancel",
    payload: Record<string, unknown> = {},
  ) {
    setBusyId(mission.id);
    setError("");
    setInfo("");
    if (action === "confirm" && mission.mode === "ibxpress_driver" && target) {
      const sent = await sendNetwork({ action: "offer", id: target, missionId: mission.id });
      if (!sent.ok) {
        setBusyId(null);
        setError(sent.error);
        return;
      }
    }
    const result = await deliveryApiFetch<MissionActionResponse>(
      `/api/delivery/missions/${mission.id}/actions`,
      { method: "POST", body: JSON.stringify({ action, ...payload }) },
    );
    setBusyId(null);
    if (!result.ok) {
      setResult({
        tone: "error",
        title: "Action impossible",
        message: `${result.error} ${formatApiDetails(result.details)}`.trim(),
      });
      return;
    }

    setResult({
      tone: "success",
      title: action === "confirm" ? "Expédition remise dans la pool" : "Expédition annulée",
      message:
        action === "confirm"
          ? "Les livreurs éligibles sont prévenus."
          : "L'expédition est retirée de la pool. La commande et le paiement du client restent inchangés.",
    });

    await load();
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3">
        {["En cours", "Terminées"].map((v, i) => (
          <div key={v} className={"rounded-2xl p-5 " + (i ? "bg-emerald-50" : "bg-orange-50")}>
            <b className="text-2xl block">
              {
                missions.filter((x) =>
                  i ? x.mission.status === "delivered" : category(x.mission.status) === v,
                ).length
              }
            </b>
            {v}
          </div>
        ))}
      </div>
      <button className="p-4 rounded-xl border font-bold text-left" onClick={() => browse(!directory)}>
        {directory ? "← Mes livraisons" : "Mes livreurs de confiance  ›"}{" "}
        {target && (target.startsWith("urgent:") ? "· Demande urgente" : "· Partenaire sélectionné")}
      </button>
      {directory ? (
        <Network
          seller
          value={target}
          choose={(v) => {
            choose(v);
            browse(false);
            show("À traiter");
          }}
          version={Number(creating) + Number(!!busyId)}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          {["En cours", "À traiter", "Historique", "Incidents", "Retours"].map((name) => (
            <button
              key={name}
              onClick={() => show(name)}
              className={
                "rounded-full px-4 py-2 " + (group === name ? "bg-slate-900 text-white" : "bg-slate-50")
              }
            >
              {name}
            </button>
          ))}
        </div>
      )}
      {group !== "À traiter" && error && <p role="alert">{error}</p>}
      <div hidden={directory || group !== "À traiter"}>
        <Builder items={missions} target={target} />{" "}
        {/* ── Création d'une expédition (§6) ─────────────────────────────────── */}
        <div className="bg-white rounded-2xl border border-gray-100 p-6">
          <h2 className="font-bold text-gray-900 mb-1 flex items-center gap-2">
            <span className="material-icons text-orange-500 text-xl" aria-hidden="true">
              local_shipping
            </span>
            Préparer une expédition
          </h2>
          <a className="text-sm text-orange-700 underline" href="/trust?context=mission" target="_blank" rel="noreferrer">Règles de livraison et de protection</a>
          <p className="text-xs text-gray-400 mb-5">
            Choisissez la commande, vérifiez le client et le prix déjà défini, puis confirmez :
            l&apos;expédition est créée et confirmée en un seul geste. Aucun montant n&apos;est saisi
            ici.
          </p>

          {error && (
            <div className="mb-4 text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">
              {error}
            </div>
          )}
          {info && (
            <div className="mb-4 text-sm text-green-700 bg-green-50 border border-green-100 rounded-xl px-4 py-2.5">
              {info}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {shippableOrders.length > 0 && (
              <select
                value={
                  shippableOrders.some((order) => order.orderId === form.orderId) ? form.orderId : ""
                }
                onChange={(event) => void selectOrder(event.target.value)}
                className="sm:col-span-2 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              >
                <option value="">Choisir une commande à expédier…</option>
                {shippableOrders.map((order) => (
                  <option key={order.orderId} value={order.orderId}>
                    {`Commande #${order.orderId.slice(0, 8)} · ${order.sellerAmount.toLocaleString(
                      "fr-FR",
                    )} ${order.currency}${order.dropoff.city ? ` · ${order.dropoff.city}` : ""} · ${order.items.reduce(
                      (total, item) => total + item.quantity,
                      0,
                    )} article(s)`}
                  </option>
                ))}
              </select>
            )}

            {orders.length > 0 && shippableOrders.length === 0 && (
              <p className="sm:col-span-2 text-xs text-green-700 bg-green-50 border border-green-100 rounded-xl px-3 py-2">
                Toutes vos commandes en attente ont déjà une expédition. Saisissez l&apos;identifiant
                d&apos;une autre commande si nécessaire.
              </p>
            )}

            <input
              value={form.orderId}
              onChange={(event) => {
                /* Saisie libre : le prix n'est plus rattaché à la commande choisie. */
                setOrderPricing(null);
                setForm({ ...form, orderId: event.target.value });
              }}
              placeholder="Identifiant de la commande (UUID)"
              className="sm:col-span-2 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />

            {/* ── RÉCAPITULATIF : tout est déjà connu, rien n'est ressaisi ───── */}
            {pricingForSelection && priceSummary && (
              <div className="sm:col-span-2 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3">
                <p className="text-[11px] font-bold uppercase tracking-wide text-gray-500 mb-2">
                  Récapitulatif de la commande
                </p>
                <dl className="grid grid-cols-2 gap-y-1 text-xs">
                  {selectedOrder && (
                    <>
                      <dt className="text-gray-500">Client</dt>
                      <dd className="text-right font-bold text-gray-900">
                        {selectedOrder.dropoff.contactName ?? "Nom non renseigné"}
                      </dd>

                      <dt className="text-gray-500">Téléphone</dt>
                      <dd className="text-right font-semibold text-gray-800">
                        {selectedOrder.dropoff.contactPhone ?? "—"}
                      </dd>

                      <dt className="text-gray-500">Livraison à</dt>
                      <dd className="text-right font-semibold text-gray-800">
                        {[selectedOrder.dropoff.address, selectedOrder.dropoff.city]
                          .filter(Boolean)
                          .join(", ") || "—"}
                      </dd>
                    </>
                  )}

                  <dt className="text-gray-500">Mode de commande</dt>
                  <dd className="text-right font-semibold text-gray-800">
                    {priceSummary.modeLabel ?? "—"}
                  </dd>

                  <dt className="text-gray-500">Prix du produit</dt>
                  <dd className="text-right font-semibold text-gray-800">
                    {formatAmount(priceSummary.productAmount, priceSummary.currency)}
                  </dd>

                  <dt className="text-gray-500">Frais de livraison</dt>
                  <dd
                    className={`text-right font-semibold ${
                      priceSummary.deliveryDefined ? "text-gray-800" : "text-amber-700"
                    }`}
                  >
                    {priceSummary.deliveryLabel}
                  </dd>

                  <dt className="text-gray-500">Total</dt>
                  <dd className="text-right font-bold text-gray-900">
                    {priceSummary.total === null
                      ? "—"
                      : formatAmount(priceSummary.total, priceSummary.currency)}
                  </dd>
                </dl>

                {priceSummary.note && (
                  <p
                    className={`mt-2 text-[11px] ${
                      priceSummary.locked ? "text-blue-700" : "text-amber-700"
                    }`}
                  >
                    {priceSummary.note}
                  </p>
                )}

                {!priceSummary.deliveryDefined && !priceSummary.locked && (
                  <p className="mt-1 text-[11px] font-semibold text-amber-700">
                    Frais de livraison à définir dans le chat. Aucun montant n&apos;est saisi sur cet
                    écran.
                  </p>
                )}

                {/* État du paiement, lieu à consulter, annulation motivée. */}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {pricingForSelection.locked ? (
                    <span className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-bold text-green-800">
                      Payé
                    </span>
                  ) : pricingForSelection.paid?.status === "cod_pending" ? (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      À encaisser à la livraison
                    </span>
                  ) : (
                    <span className="rounded-full bg-gray-200 px-2 py-0.5 text-[10px] font-bold text-gray-700">
                      En attente de paiement
                    </span>
                  )}

                  {/* ARTICLES DE LA COMMANDE : instantané (produit, variante, SKU, qté, prix). */}
                  {selectedOrder &&
                    Array.isArray(selectedOrder.items) &&
                    selectedOrder.items.length > 0 && (
                      <div className="mt-2 rounded-xl border border-gray-100 bg-white p-2.5">
                        <p className="text-[11px] font-extrabold text-gray-700">
                          Articles ({selectedOrder.items.length})
                        </p>
                        <ul className="mt-1 divide-y divide-gray-50">
                          {selectedOrder.items.map((item) => (
                            <li
                              key={`${item.productId}-${item.variantLabel ?? ""}`}
                              className="flex gap-2 py-1.5 text-[11px]"
                            >
                              {(item.selectedImage ?? item.imageUrl) ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  /* Image CHOISIE par l'acheteur en priorité (migration 133). */
                                  src={item.selectedImage ?? item.imageUrl ?? ""}
                                  alt=""
                                  loading="lazy"
                                  className="h-10 w-10 shrink-0 rounded-lg border border-gray-100 object-cover"
                                />
                              ) : (
                                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-300">
                                  <span className="material-icons text-[16px]">image</span>
                                </span>
                              )}
                              <span className="min-w-0 flex-1">
                                <span className="block font-semibold text-gray-800">
                                  {item.productName}{" "}
                                  <span className="text-gray-400">× {item.quantity}</span>
                                </span>
                                {item.variantLabel ? (
                                  <span className="block text-[10.5px] font-semibold text-orange-600">
                                    {item.variantLabel}
                                    {item.variantSku ? ` · ${item.variantSku}` : ""}
                                  </span>
                                ) : null}
                                <span className="block text-[10px] text-gray-500">
                                  {Math.round(item.unitPrice).toLocaleString("fr-FR")} FCFA l’unité ·
                                  sous-total{" "}
                                  {Math.round(item.unitPrice * item.quantity).toLocaleString("fr-FR")}{" "}
                                  FCFA
                                </span>
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                  {selectedOrder && mapHrefForOrder(selectedOrder) && (
                    <a
                      href={mapHrefForOrder(selectedOrder) as string}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 rounded-full border border-gray-200 px-2.5 py-1 text-[10px] font-bold text-gray-700 hover:bg-gray-100"
                    >
                      <span className="material-icons text-sm" aria-hidden="true">
                        place
                      </span>
                      Voir le lieu
                    </a>
                  )}

                  {selectedOrder && (
                    <button
                      type="button"
                      onClick={() => openCancelOrder(selectedOrder)}
                      className="flex items-center gap-1 rounded-full border border-red-200 px-2.5 py-1 text-[10px] font-bold text-red-700 hover:bg-red-50"
                    >
                      <span className="material-icons text-sm" aria-hidden="true">
                        cancel
                      </span>
                      Annuler la commande
                    </button>
                  )}
                </div>
              </div>
            )}

            {pricingLoading && (
              <p className="sm:col-span-2 text-[11px] text-gray-400">
                Calcul des tarifs de livraison à partir de votre grille…
              </p>
            )}

            {/*
            E5 — COMMENT EXÉCUTER LA LIVRAISON.
            Quatre options lisibles, sans vocabulaire interne. « Transporteur
            externe » est visible mais DÉSACTIVÉ : aucune fausse expédition.
          */}
            <div className="sm:col-span-2">
              <p className="text-xs font-bold text-gray-700 mb-1.5">
                Comment allez-vous livrer cette commande ?
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {SHIPMENT_EXECUTION_OPTIONS.map((option) => {
                  const active = form.execution === option.value;
                  /*
                   * Prix du mode dans la GRILLE DU VENDEUR (calculé par le serveur).
                   * Une commande payée n'affiche plus d'autre prix : il est figé.
                   */
                  const modePrice = option.mode
                    ? findModePrice(pricingForSelection?.prices ?? [], option.mode)
                    : null;
                  const modePriceText =
                    !priceSummary || priceSummary.locked || !modePrice
                      ? null
                      : modePrice.amount === null
                        ? "à définir"
                        : modePrice.priceKind === "fixed"
                          ? formatAmount(modePrice.amount, modePrice.currency)
                          : `≈ ${formatAmount(modePrice.amount, modePrice.currency)}`;
                  return (
                    <label
                      key={option.value}
                      className={`flex items-start gap-2 rounded-xl border px-3 py-2 transition-colors ${
                        option.available ? "cursor-pointer" : "cursor-not-allowed bg-gray-50 opacity-70"
                      } ${
                        active ? "border-orange-400 bg-orange-50" : "border-gray-200 hover:bg-gray-50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="shipment-execution"
                        checked={active}
                        disabled={!option.available}
                        onChange={() =>
                          setForm({ ...form, execution: option.value as ShipmentExecution })
                        }
                        className="mt-1 accent-orange-500"
                      />
                      <span className="min-w-0">
                        <span className="block text-xs font-bold text-gray-800">
                          {option.label}
                          {modePriceText && (
                            <span className="ml-2 rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-orange-700">
                              {modePriceText}
                            </span>
                          )}
                          {!option.available && (
                            <span className="ml-2 rounded-full bg-gray-200 px-2 py-0.5 text-[10px] font-bold text-gray-600">
                              {option.unavailableReason}
                            </span>
                          )}
                        </span>
                        <span className="block text-[11px] text-gray-500">{option.hint}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Mode retenu par le client au panier : c'est la RÉFÉRENCE (E4). */}
            {clientDelivery ? (
              <p className="sm:col-span-2 text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
                Le client a choisi «{" "}
                {DELIVERY_MODE_LABELS[clientDelivery.mode as DeliveryMode] ?? clientDelivery.mode} » au
                panier
                {clientDelivery.amount !== null
                  ? ` (${clientDelivery.amount.toLocaleString("fr-FR")} ${clientDelivery.currency})`
                  : " (prix à confirmer)"}
                . Ce montant ne change pas ; le mode d&apos;exécution peut être adapté.
              </p>
            ) : null}

            {pickupChosen ? (
              <p className="sm:col-span-2 text-xs text-green-700 bg-green-50 border border-green-100 rounded-xl px-3 py-2">
                Retrait chez le vendeur : <strong>aucune expédition à créer</strong>. Préparez la
                commande puis remettez le code de retrait au client (voir « Commandes »).
              </p>
            ) : null}

            {/*
            E4 — aucun motif à rédiger : il est construit automatiquement et reste
            journalisé + communiqué à l'acheteur.
          */}
            {modeChanged ? (
              <p className="sm:col-span-2 text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
                Vous exécutez la livraison en « <strong>{executionChoice?.label ?? mode}</strong> » au
                lieu du mode choisi par le client. L&apos;écart est enregistré automatiquement et le
                client en est informé : aucun motif à saisir.
              </p>
            ) : null}

            <input
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
              placeholder="Contenu du colis"
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
            <input
              value={form.value}
              onChange={(event) => setForm({ ...form, value: event.target.value })}
              placeholder="Valeur déclarée (FCFA)"
              inputMode="numeric"
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
            <input
              value={form.weightKg}
              onChange={(event) => setForm({ ...form, weightKg: event.target.value })}
              placeholder="Poids (kg)"
              inputMode="numeric"
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
            <input
              value={form.volumeLitres}
              onChange={(event) => setForm({ ...form, volumeLitres: event.target.value })}
              placeholder="Volume du colis (litres)"
              aria-label="Volume du colis en litres"
              inputMode="decimal"
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
            <input
              value={form.address}
              onChange={(event) => setForm({ ...form, address: event.target.value })}
              placeholder="Adresse de livraison"
              className="sm:col-span-2 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
            <input
              value={form.city}
              onChange={(event) => setForm({ ...form, city: event.target.value })}
              placeholder="Ville de livraison"
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
            <input
              value={form.contactPhone}
              onChange={(event) => setForm({ ...form, contactPhone: event.target.value })}
              placeholder="Téléphone du destinataire"
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
            <input
              value={form.contactName}
              onChange={(event) => setForm({ ...form, contactName: event.target.value })}
              placeholder="Nom du destinataire"
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
            <input
              value={form.instructions}
              onChange={(event) => setForm({ ...form, instructions: event.target.value })}
              placeholder="Instructions de livraison"
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>

          <div className="flex flex-wrap items-center gap-4 mt-4">
            <label className="flex items-center gap-2 select-none cursor-pointer">
              <input
                type="checkbox"
                checked={form.isFragile}
                onChange={(event) => setForm({ ...form, isFragile: event.target.checked })}
                className="w-4 h-4 accent-orange-500"
              />
              <span className="text-sm text-gray-700">Colis fragile</span>
            </label>
            {selectedOrder && chosenExecution?.mode === "ibxpress_driver" && (
              <label className="flex gap-2 items-center">
                <input
                  type="checkbox"
                  checked={draft}
                  onChange={() => prepare(draft ? "" : selectedOrder.orderId)}
                />{" "}
                Préparer pour une tournée sans publier
              </label>
            )}
            <button
              type="button"
              onClick={() => setDialog({ kind: "confirm_delivery" })}
              disabled={
                creating ||
                (draft && !(Number(form.weightKg) > 0)) ||
                form.orderId.trim().length === 0 ||
                form.address.trim().length === 0 ||
                /* E4/E5 : retrait client, option indisponible, prix non défini. */
                pickupChosen ||
                executionUnavailable ||
                !priceSummary?.deliveryDefined
              }
              className="px-5 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition-colors text-sm disabled:opacity-50"
            >
              {creating ? "Confirmation…" : draft ? "Préparer ce colis" : "Confirmer la livraison"}
            </button>
            {(form.orderId.trim().length === 0 || form.address.trim().length === 0) && (
              <span className="text-xs text-gray-500">
                Choisissez une commande (ou saisissez son identifiant) et une adresse de livraison : la
                confirmation s&apos;active ensuite.
              </span>
            )}
            {priceSummary && !priceSummary.deliveryDefined && (
              <span className="text-xs text-amber-700">
                Frais de livraison à définir dans la facture du chat : la confirmation s&apos;active dès
                qu&apos;un tarif certain existe.
              </span>
            )}
          </div>
        </div>
      </div>
      {loading && <p className="text-sm text-gray-500">Chargement de vos expéditions…</p>}

      {/* HISTORIQUE : les livraisons terminées restent consultables. */}
      {!directory && group === "Historique" && !loading && history.length > 0 && (
        <div className="mb-4">
          <button
            type="button"
            onClick={() => setHistoryOpen((current) => !current)}
            className="w-full flex items-center justify-between px-4 py-2.5 rounded-xl bg-gray-50 border border-gray-200 text-sm font-bold text-gray-800 hover:bg-gray-100"
          >
            <span>Historique des livraisons ({history.length})</span>
            <span className="material-icons text-base text-gray-500" aria-hidden="true">
              {historyOpen ? "expand_less" : "expand_more"}
            </span>
          </button>

          {historyOpen && (
            <div className="mt-2 flex flex-col gap-2">
              {history.map((item) => (
                <div
                  key={item.missionId}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-gray-100 px-4 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-gray-800">
                      Commande #{item.orderId.slice(0, 8)}
                      <span
                        className={`ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          STATUS_STYLES[item.status] ?? "bg-gray-100 text-gray-600"
                        }`}
                      >
                        {DELIVERY_STATUS_LABELS[item.status as DeliveryStatus] ?? item.status}
                      </span>
                    </p>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      {item.modeLabel} · {item.dropoffCity ?? "—"}
                      {item.customerName ? ` · ${item.customerName}` : ""}
                      {item.deliveredAt
                        ? ` · livrée le ${new Date(item.deliveredAt).toLocaleDateString("fr-FR")}`
                        : item.createdAt
                          ? ` · créée le ${new Date(item.createdAt).toLocaleDateString("fr-FR")}`
                          : ""}
                    </p>
                  </div>
                  <p className="text-xs font-bold text-gray-700 shrink-0">
                    livraison {formatAmount(item.deliveryFee, item.currency)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {!loading && missions.length === 0 && (
        <p className="text-sm text-gray-500">Aucune expédition enregistrée pour l&apos;instant.</p>
      )}

      {!loading &&
        !directory &&
        missions
          .filter((x) => category(x.mission.status) === group)
          .map(({ mission, events }) => {
            const open = expandedId === mission.id;
            /* Prix déjà défini (grille du vendeur) : on confirme tout de suite. */
            const canConfirm = mission.status === "created" && !mission.pricing.requiresQuote;
            /* Aucun tarif certain : la définition se fait dans la facture du chat. */
            const needsDeliveryPrice = mission.status === "created" && mission.pricing.requiresQuote;
            const canCancel =
              mission.status === "created" ||
              mission.status === "waiting_for_driver" ||
              mission.status === "driver_assigned";
            /* Aucun livreur ? Le vendeur peut basculer de mode (rien à ressaisir). */
            const canChangeMode = canCancel;

            return (
              <div key={mission.id} className="bg-white rounded-2xl border border-gray-100 p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-gray-900">
                      Commande #{mission.orderId.slice(0, 8)}
                      <span
                        className={`ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          STATUS_STYLES[mission.status] ?? "bg-gray-100 text-gray-600"
                        }`}
                      >
                        {DELIVERY_STATUS_LABELS[mission.status as DeliveryStatus] ?? mission.status}
                      </span>
                    </p>
                    {/* Le NOM du client est indispensable avant d'engager une livraison. */}
                    <p className="text-xs font-semibold text-gray-700 mt-1">
                      Client : {mission.dropoff.contactName ?? "nom non renseigné"}
                      {mission.dropoff.contactPhone ? ` · ${mission.dropoff.contactPhone}` : ""}
                    </p>
                    <p className="text-xs text-gray-500 mt-1">
                      {DELIVERY_MODE_LABELS[mission.mode as DeliveryMode] ?? mission.mode} · vers{" "}
                      {mission.dropoff.address}
                      {mission.dropoff.city ? `, ${mission.dropoff.city}` : ""}
                    </p>
                    <p className="text-xs text-gray-400 mt-1">
                      Produit {mission.pricing.productAmount.toLocaleString("fr-FR")}{" "}
                      {mission.pricing.currency} · livraison{" "}
                      {formatAmount(mission.pricing.deliveryFee, mission.pricing.currency)}
                      {mission.pricing.deliveryFee !== null && (
                        <>
                          {" "}
                          · total{" "}
                          {(mission.pricing.productAmount + mission.pricing.deliveryFee).toLocaleString(
                            "fr-FR",
                          )}{" "}
                          {mission.pricing.currency}
                        </>
                      )}{" "}
                      · vous recevez{" "}
                      {mission.pricing.sellerAmount === null
                        ? "—"
                        : `${mission.pricing.sellerAmount.toLocaleString("fr-FR")} ${
                            mission.pricing.currency
                          }`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExpandedId(open ? null : mission.id)}
                    className="shrink-0 text-xs font-bold px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200"
                  >
                    {open ? "Masquer le suivi" : "Suivi"}
                  </button>
                </div>

                {open && (
                  <div className="mt-4 border-t border-gray-100 pt-4">
                    <MissionDistancePanel
                      missionId={mission.id}
                      storedKm={mission.pricing.distanceKm}
                      storedMinutes={mission.pricing.durationMinutes}
                      editable={["created", "waiting_for_driver", "driver_assigned"].includes(
                        mission.status,
                      )}
                      onChanged={load}
                    />
                    <SellerTeamAssignment mission={mission} onChanged={load} />
                    {mission.mode === "external_carrier" && (
                      <SellerCarrierPanel mission={mission} onChanged={load} />
                    )}
                    <MissionIssuePanel missionId={mission.id} />
                    <ol className="space-y-3">
                      {steps(mission.status, events, mission.createdAt).map((x) => (
                        <li key={x.name} style={{ color: x.color }}>
                          ● {x.name} {x.date && new Date(x.date).toLocaleString("fr-FR")}
                        </li>
                      ))}
                    </ol>
                  </div>
                )}

                {[
                  "driver_accepted",
                  "driver_en_route_to_pickup",
                  "driver_arrived_pickup",
                  "pickup_verification",
                  "picked_up",
                  "in_transit",
                  "driver_arrived_delivery",
                  "delivery_verification",
                ].includes(mission.status) && (
                  <MissionMapPanel missionId={mission.id} status={mission.status} />
                )}
                {["driver_arrived_pickup", "pickup_verification"].includes(mission.status) && (
                  <div className="mt-4">
                    <SellerPickupCodePanel
                      missionId={mission.id}
                      orderReference={mission.orderId.slice(0, 8)}
                    />
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {/*
                  Plus AUCUNE saisie de prix ici : quand aucun tarif certain ne
                  couvre le mode, le montant se définit dans la facture du chat
                  (une seule source, un seul document pour le client).
                */}
                  {needsDeliveryPrice && (
                    <p className="w-full text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                      <strong>Frais de livraison à définir dans le chat.</strong> Envoyez une facture
                      depuis la messagerie : le prix y sera fixé, puis vous pourrez confirmer
                      l&apos;expédition.
                    </p>
                  )}

                  {canConfirm && (
                    <button
                      type="button"
                      disabled={busyId === mission.id}
                      onClick={() => setDialog({ kind: "confirm_mission", mission })}
                      className="text-xs font-bold px-4 py-2 rounded-xl bg-green-500 text-white hover:bg-green-600 disabled:opacity-50"
                    >
                      Remettre dans la pool
                    </button>
                  )}

                  {/*
                  AUCUN LIVREUR DANS LE POOL : le vendeur bascule de mode sans
                  rien ressaisir. Le prix payé par le client ne change pas.
                */}
                  {canChangeMode &&
                    (changeModeMissionId === mission.id ? (
                      <div className="w-full rounded-xl border border-amber-200 bg-amber-50 p-3">
                        <p className="text-xs font-bold text-amber-900 mb-2">
                          Changer le mode de livraison
                        </p>

                        {changeModeLoading && (
                          <p className="text-[11px] text-amber-800">Calcul des tarifs…</p>
                        )}

                        {!changeModeLoading && changeModePricing && (
                          <div className="flex flex-wrap gap-2">
                            {SHIPMENT_EXECUTION_OPTIONS.filter(
                              (option) => option.available && option.mode,
                            ).map((option) => {
                              const modePrice = findModePrice(changeModePricing.prices, option.mode);
                              /*
                               * Commande PAYÉE : le prix est ACQUIS. Choisir un mode ne
                               * demande aucun tarif — cela décide seulement QUI reçoit
                               * la part livraison (réseau / équipe / soi-même).
                               */
                              const priceLocked = changeModePricing.locked === true;
                              const priceText = priceLocked
                                ? "payé"
                                : modePrice?.priceKind === "fixed" && modePrice.amount !== null
                                  ? formatAmount(modePrice.amount, modePrice.currency)
                                  : "à définir";
                              const disabled =
                                busyId === mission.id ||
                                (!priceLocked &&
                                  (!modePrice ||
                                    modePrice.priceKind !== "fixed" ||
                                    modePrice.amount === null));

                              return (
                                <button
                                  key={option.value}
                                  type="button"
                                  disabled={disabled}
                                  onClick={() => setDialog({ kind: "change_mode", mission, option })}
                                  className="text-[11px] font-bold px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                                >
                                  {option.label} · {priceText}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        <p className="mt-2 text-[11px] text-amber-800">
                          Seule l&apos;expédition en cours est <strong>retirée de la pool</strong> puis
                          relancée avec le mode choisi. La commande et le paiement du client ne changent
                          pas : <strong>aucun remboursement</strong> n&apos;est déclenché.
                        </p>

                        <button
                          type="button"
                          onClick={() => {
                            setChangeModeMissionId(null);
                            setChangeModePricing(null);
                          }}
                          className="mt-2 text-[11px] font-bold text-gray-600 underline"
                        >
                          Fermer
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === mission.id}
                        onClick={() => void openModeChange(mission)}
                        className="text-xs font-bold px-4 py-2 rounded-xl bg-amber-50 text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                      >
                        Changer de mode
                      </button>
                    ))}

                  {canCancel && (
                    <>
                      <input
                        value={cancelReasons[mission.id] ?? ""}
                        onChange={(event) =>
                          setCancelReasons((current) => ({
                            ...current,
                            [mission.id]: event.target.value,
                          }))
                        }
                        placeholder="Motif d'annulation"
                        className="flex-1 min-w-40 border border-gray-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
                      />
                      <button
                        type="button"
                        disabled={busyId === mission.id}
                        onClick={() => setDialog({ kind: "cancel_mission", mission })}
                        className="text-xs font-bold px-4 py-2 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-50"
                      >
                        Annuler
                      </button>
                    </>
                  )}

                  {mission.pricing.requiresQuote && mission.status !== "created" && (
                    <span className="text-xs text-amber-700">
                      Devis non validé&nbsp;: l&apos;expédition ne peut pas être confirmée.
                    </span>
                  )}
                </div>
              </div>
            );
          })}

      {/*
        UNE SEULE BOÎTE DE CONFIRMATION pour toutes les actions de cet écran :
        confirmer la livraison, changer de mode, confirmer/annuler une
        expédition, annuler la commande (avec motif + remboursement).
      */}
      <ConfirmDialog
        open={dialog !== null}
        title={dialogTitle}
        message={dialogMessage}
        confirmLabel={
          dialog?.kind === "cancel_order"
            ? "Annuler et rembourser"
            : dialog?.kind === "cancel_mission"
              ? "Annuler l'expédition"
              : dialog?.kind === "confirm_delivery"
                ? draft
                  ? "Préparer ce colis"
                  : "Confirmer la livraison"
                : "Confirmer"
        }
        tone={
          dialog?.kind === "cancel_order" || dialog?.kind === "cancel_mission" ? "danger" : "primary"
        }
        busy={cancelOrderBusy}
        confirmDisabled={dialog?.kind === "cancel_order" ? !cancelReasonReady : false}
        onClose={() => setDialog(null)}
        onConfirm={runDialog}
      >
        {dialog?.kind === "cancel_order" ? (
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-gray-600" htmlFor="cancel-reason">
              Motif de l&apos;annulation
            </label>
            <select
              id="cancel-reason"
              value={cancelReasonCode}
              onChange={(event) => setCancelReasonCode(event.target.value)}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            >
              {ORDER_CANCEL_REASONS.map((reason) => (
                <option key={reason.code} value={reason.code}>
                  {reason.label}
                </option>
              ))}
            </select>

            {cancelReasonCode === ORDER_CANCEL_OTHER && (
              <input
                value={cancelReasonDetail}
                onChange={(event) => setCancelReasonDetail(event.target.value)}
                placeholder="Précisez le motif (communiqué au client)"
                maxLength={300}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
            )}

            <p className="text-[11px] text-gray-500">
              Le client recevra ce motif et le remboursement sur son portefeuille IBX.
            </p>
          </div>
        ) : null}
      </ConfirmDialog>

      {/* RÉSULTAT de l'action : toujours en popup, jamais un bandeau en haut. */}
      <ResultDialog
        open={result !== null}
        tone={result?.tone ?? "info"}
        title={result?.title ?? ""}
        message={result?.message ?? ""}
        onClose={() => setResult(null)}
      />
    </div>
  );
}
