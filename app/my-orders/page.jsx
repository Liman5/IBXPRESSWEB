"use client";

/**
 * IBXpress – Mes commandes (données RÉELLES).
 *
 * AVANT : cette page affichait trois commandes fictives codées en dur.
 * MAINTENANT : elle lit `GET /api/orders`, donc uniquement les commandes
 * réellement enregistrées pour le compte connecté. Aucune donnée n'est inventée :
 * un compte sans commande voit un état vide explicite.
 *
 * Le statut de la commande est synchronisé côté serveur avec l'avancement de la
 * livraison (migration 27), et le suivi détaillé reste sur /deliveries.
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import MainLayout from "../components/layout/MainLayout";
import {
  deliveryApiFetch,
  formatApiDetails,
  orderDeliveryQuoteAction,
} from "../lib/delivery/clientApi";
import { orderDeliveryStatusLabel } from "../lib/orders/deliveryWording";
import { DELIVERY_MODE_LABELS } from "../lib/delivery/constants";

const STATUS_CONFIG = {
  pending: { label: "En attente", icon: "hourglass_empty", color: "bg-yellow-100 text-yellow-800" },
  confirmed: { label: "Confirmée", icon: "check_circle", color: "bg-blue-100 text-blue-800" },
  paid: { label: "Payée", icon: "payments", color: "bg-blue-100 text-blue-800" },
  shipped: { label: "Expédiée", icon: "local_shipping", color: "bg-purple-100 text-purple-800" },
  in_delivery: { label: "En livraison", icon: "delivery_dining", color: "bg-indigo-100 text-indigo-800" },
  delivered: { label: "Livrée", icon: "inventory", color: "bg-green-100 text-green-800" },
  cancelled: { label: "Annulée", icon: "cancel", color: "bg-red-100 text-red-800" },
  refunded: { label: "Remboursée", icon: "replay", color: "bg-gray-200 text-gray-700" },
};

/* Retrait chez le vendeur : états propres, sans expédition (spec §10). */
STATUS_CONFIG.ready_for_pickup = {
  label: "Prête à retirer",
  icon: "storefront",
  color: "bg-orange-100 text-orange-800",
};
STATUS_CONFIG.picked_up = {
  label: "Récupérée",
  icon: "inventory_2",
  color: "bg-green-100 text-green-800",
};

/*
 * E6 — Deux chronologies distinctes, parce que ce sont deux parcours distincts.
 * Une commande en RETRAIT n'est jamais « expédiée » : afficher « Expédiée » à un
 * client qui vient chercher son colis était faux (et la barre restait à 0 %).
 */
const DELIVERY_STEPS = ["pending", "confirmed", "shipped", "delivered"];
const PICKUP_STEPS = ["pending", "confirmed", "ready_for_pickup", "picked_up"];

/** Le client a-t-il choisi le retrait chez le vendeur pour cette commande ? */
function isPickupOrder(order) {
  return (order.deliveries || []).some((delivery) => delivery.mode === "seller_pickup");
}

/**
 * E6 — Filtres de la liste. « À retirer » manquait : une commande prête au
 * retrait (ou déjà récupérée) n'apparaissait dans AUCUN filtre, donc devenait
 * introuvable dès qu'on quittait « Toutes ».
 */
const FILTERS = [
  { key: "all", label: "Toutes", match: () => true },
  { key: "pending", label: "En attente", match: (status) => status === "pending" },
  { key: "confirmed", label: "Confirmées", match: (status) => status === "confirmed" },
  { key: "shipped", label: "En cours de livraison", match: (status) => ["shipped", "in_delivery"].includes(status) },
  { key: "pickup", label: "À retirer", match: (status) => status === "ready_for_pickup" },
  {
    key: "delivered",
    label: "Livrées",
    match: (status) => status === "delivered" || status === "picked_up",
  },
];

function formatAmount(amount, currency) {
  const value = Number.isFinite(amount) ? amount : 0;
  return `${value.toLocaleString("fr-FR")} ${currency || "XOF"}`;
}

export default function MyOrdersPage() {
  const [filter, setFilter] = useState("all");
  const [expanded, setExpanded] = useState(null);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [needsSignIn, setNeedsSignIn] = useState(false);
  /** Acceptation d'un prix de livraison proposé par le vendeur. */
  const [quoteBusy, setQuoteBusy] = useState(null);
  const [quoteNotice, setQuoteNotice] = useState("");
  /** Refus d'un prix : confirmation en deux temps, motif facultatif. */
  const [declineTarget, setDeclineTarget] = useState(null);
  const [declineReason, setDeclineReason] = useState("");
  /** Retrait chez le vendeur : le client saisit le code donné par le vendeur. */
  const [pickupCodes, setPickupCodes] = useState({});
  const [pickupBusy, setPickupBusy] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    const result = await deliveryApiFetch("/api/orders");
    setLoading(false);

    if (!result.ok) {
      if (result.status === 401) {
        setNeedsSignIn(true);
        setOrders([]);
        return;
      }
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      setOrders([]);
      return;
    }

    setNeedsSignIn(false);
    setOrders(result.data.orders || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  /**
   * Le client accepte le prix de livraison proposé : c'est SEULEMENT à ce
   * moment que le montant entre dans le total (spec §7).
   */
  async function acceptDeliveryQuote(order, delivery) {
    setQuoteBusy(`${order.id}:${delivery.sellerId}`);
    setQuoteNotice("");

    const result = await orderDeliveryQuoteAction(order.id, {
      action: "accept",
      sellerId: delivery.sellerId,
    });

    setQuoteBusy(null);

    if (!result.ok) {
      setQuoteNotice(result.error ?? "Acceptation impossible.");
      return;
    }

    setQuoteNotice(
      `Prix accepté : ${Number(result.data?.amount ?? 0).toLocaleString("fr-FR")} ${result.data?.currency ?? ""}. Il est ajouté au total de la commande.`,
    );
    await load();
  }

  /**
   * Retrait chez le vendeur (spec §10) : le client confirme la remise avec le
   * code que le vendeur lui a donné. Aucun livreur n'intervient.
   */
  async function confirmPickup(order) {
    setPickupBusy(order.id);
    setQuoteNotice("");

    const result = await deliveryApiFetch(`/api/orders/${order.id}/pickup`, {
      method: "POST",
      body: JSON.stringify({ action: "confirm", code: (pickupCodes[order.id] ?? "").trim() }),
    });

    setPickupBusy(null);

    if (!result.ok) {
      setQuoteNotice(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }

    setPickupCodes((current) => ({ ...current, [order.id]: "" }));
    setQuoteNotice("Retrait confirmé : votre commande est marquée comme récupérée.");
    await load();
  }

  /**
   * Le client refuse le prix proposé. Rien n'a été facturé : le devis repart en
   * attente et le vendeur peut proposer un autre montant.
   */
  async function declineDeliveryQuote(order, delivery) {
    const key = `${order.id}:${delivery.sellerId}`;
    setQuoteBusy(key);
    setQuoteNotice("");

    const result = await orderDeliveryQuoteAction(order.id, {
      action: "decline",
      sellerId: delivery.sellerId,
      reason: declineReason.trim() || null,
    });

    setQuoteBusy(null);
    setDeclineTarget(null);
    setDeclineReason("");

    if (!result.ok) {
      setQuoteNotice(result.error ?? "Refus impossible.");
      return;
    }

    setQuoteNotice("Prix refusé : le vendeur peut vous en proposer un autre.");
    await load();
  }

  const activeFilter = FILTERS.find((entry) => entry.key === filter) ?? FILTERS[0];
  const filtered = orders.filter((order) => activeFilter.match(order.status));
  const totalItems = orders.reduce(
    (sum, order) => sum + (order.items || []).reduce((s, item) => s + item.quantity, 0),
    0,
  );

  return (
    <MainLayout>
      <div className="max-w-4xl mx-auto px-4 py-8">
        <div className="flex items-center gap-3 mb-6">
          <span className="material-icons text-3xl text-orange-500" aria-hidden="true">receipt_long</span>
          <div>
            <h1 className="text-2xl font-extrabold text-gray-900">Mes commandes</h1>
            <a href="/trust" className="text-sm font-semibold text-orange-700 hover:underline">Centre de confiance et de sécurité</a>
            <p className="text-gray-500 text-sm">
              {orders.length} commande{orders.length > 1 ? "s" : ""} · {totalItems} article
              {totalItems > 1 ? "s" : ""} · données réelles IBXpress
            </p>
          </div>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1 mb-6">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`shrink-0 px-4 py-2 rounded-full text-sm font-semibold transition-colors ${
                filter === f.key
                  ? "bg-orange-500 text-white"
                  : "bg-white border border-gray-200 text-gray-600 hover:border-orange-300"
              }`}
            >
              {f.label}
              {f.key === "all" && ` (${orders.length})`}
            </button>
          ))}
        </div>

        {loading && (
          <div className="bg-white rounded-2xl border border-gray-100 p-8 text-center text-gray-500">
            Chargement de vos commandes…
          </div>
        )}

        {quoteNotice && (
          <div className="mb-4 flex items-center gap-2 text-sm text-green-700 bg-green-50 border border-green-100 rounded-xl px-4 py-2.5">
            <span className="material-icons text-base" aria-hidden="true">check_circle</span>
            {quoteNotice}
          </div>
        )}

        {!loading && error && (
          <div className="bg-red-50 border border-red-100 text-red-700 rounded-2xl p-4 text-sm">
            {error}
          </div>
        )}

        {!loading && needsSignIn && (
          <div className="bg-white rounded-3xl border border-gray-100 p-10 text-center">
            <span className="material-icons text-5xl text-gray-300" aria-hidden="true">lock</span>
            <h3 className="text-xl font-bold text-gray-700 mt-4 mb-2">Connectez-vous</h3>
            <p className="text-gray-500 text-sm mb-6">
              Vos commandes sont rattachées à votre compte IBXpress.
            </p>
            <Link
              href="/login"
              className="bg-orange-500 text-white font-bold px-8 py-3 rounded-full hover:bg-orange-600 transition-colors"
            >
              Se connecter
            </Link>
          </div>
        )}

        {!loading && !needsSignIn && !error && orders.length === 0 && (
          <div className="flex flex-col items-center justify-center py-24 gap-6 bg-white rounded-3xl border border-gray-100">
            <span className="material-icons text-5xl text-gray-300" aria-hidden="true">inbox</span>
            <h3 className="text-xl font-bold text-gray-700">Aucune commande</h3>
            <p className="text-gray-500 text-sm max-w-md text-center">
              Une commande apparaît ici dès que vous validez un panier contenant des articles réels
              IBXpress.
            </p>
            <Link
              href="/cart"
              className="bg-orange-500 text-white font-bold px-8 py-3 rounded-full hover:bg-orange-600 transition-colors"
            >
              Voir mon panier
            </Link>
          </div>
        )}

        {!loading && filtered.length > 0 && (
          <div className="flex flex-col gap-4">
            {filtered.map((order) => {
              const cfg = STATUS_CONFIG[order.status] || STATUS_CONFIG.pending;
              const isExpanded = expanded === order.id;
              const steps = isPickupOrder(order) ? PICKUP_STEPS : DELIVERY_STEPS;
              const stepIdx = steps.indexOf(order.status === "in_delivery" ? "shipped" : order.status);

              return (
                <div
                  key={order.id}
                  className="bg-white rounded-2xl border border-gray-100 overflow-hidden hover:shadow-md transition-shadow"
                >
                  <button
                    className="w-full flex items-center gap-4 p-5 text-left"
                    onClick={() => setExpanded(isExpanded ? null : order.id)}
                  >
                    <div className="w-14 h-14 rounded-2xl bg-orange-50 flex items-center justify-center shrink-0">
                      <span className="material-icons text-orange-400" aria-hidden="true">package_2</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-3 flex-wrap">
                        <span className="font-bold text-gray-900">#{order.id.slice(0, 8)}</span>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full ${cfg.color}`}
                        >
                          <span className="material-icons text-sm" aria-hidden="true">
                            {cfg.icon}
                          </span>
                          {orderDeliveryStatusLabel(order.status, cfg.label, order.isInternationalDelivery)}
                        </span>
                      </div>
                      <div className="text-sm text-gray-500 mt-0.5">
                        {order.createdAt
                          ? new Date(order.createdAt).toLocaleDateString("fr-FR", {
                              day: "numeric",
                              month: "long",
                              year: "numeric",
                            })
                          : "date inconnue"}
                        {" · "}
                        {(order.items || []).length} ligne{(order.items || []).length > 1 ? "s" : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-extrabold text-orange-500">
                        {formatAmount(order.totalAmount, order.currency)}
                      </span>
                      <span
                        className="material-icons text-gray-400 transition-transform duration-200"
                        style={{ transform: isExpanded ? "rotate(180deg)" : "none" }}
                        aria-hidden="true"
                      >
                        expand_more
                      </span>
                    </div>
                  </button>


                  {isExpanded && (
                    <div className="border-t border-gray-100 p-5">
                      {stepIdx >= 0 && (
                        <div className="mb-6">
                          <div className="flex items-center justify-between text-xs text-gray-500 mb-2 px-1">
                            {steps.map((s, i) => (
                              <span
                                key={s}
                                className={`font-medium ${i <= stepIdx ? "text-orange-500" : ""}`}
                              >
                                {orderDeliveryStatusLabel(s, STATUS_CONFIG[s]?.label ?? s, order.isInternationalDelivery)}
                              </span>
                            ))}
                          </div>
                          <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-orange-500 rounded-full transition-all duration-500"
                              style={{ width: `${((stepIdx + 1) / steps.length) * 100}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {/* Paiement à la livraison : il ne porte QUE sur les frais de
                          livraison — le prix du produit est réglé sur IBXpress. */}
                      {order.paymentStatus === "cod_pending" && (
                        <p className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                          <span className="font-bold">
                            {order.codExpectedAmount === null
                              ? "Frais de livraison à régler au livreur à la remise."
                              : `Frais de livraison à régler au livreur : ${formatAmount(
                                  order.codExpectedAmount,
                                  order.currency,
                                )}.`}
                          </span>{" "}
                          Les produits sont déjà payés sur IBXpress — rien d&apos;autre à préparer.
                        </p>
                      )}
                      {order.paymentStatus === "cod_collected" && (
                        <p className="mb-5 rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-700">
                          Frais de livraison encaissés par le livreur.
                        </p>
                      )}

                      {/* Commande clôturée comme impayée (décision administrative) :
                          on le DIT clairement — le client ne doit pas attendre une
                          relance ni croire qu'il a payé. */}
                      {order.paymentStatus === "written_off" && (
                        <p className="mb-5 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600">
                          <span className="font-bold">Commande clôturée comme impayée.</span> Elle
                          n&apos;est plus à régler. Si vous contestez cette décision, écrivez au
                          support IBXpress.
                        </p>
                      )}

                      {/* Retrait chez le vendeur : code donné en main propre. */}
                      {order.status === "ready_for_pickup" && (
                        <div className="mb-5 rounded-xl border border-orange-200 bg-orange-50 p-3">
                          <p className="text-xs font-bold text-orange-800 flex items-center gap-1.5 mb-1">
                            <span className="material-icons text-base" aria-hidden="true">
                              storefront
                            </span>
                            Commande prête à retirer
                          </p>
                          <p className="text-[11px] text-orange-700 mb-2">
                            Présentez-vous chez le vendeur : il vous donnera un code à saisir ici pour
                            confirmer que vous avez récupéré votre colis.
                          </p>

                          {/*
                            E6 — OÙ SE PRÉSENTER. Sans cette information, le client devait
                            demander l'adresse dans la messagerie. Elle vient du point de
                            retrait déclaré par le vendeur (aucune donnée inventée).
                          */}
                          {order.pickup && (order.pickup.addressLine || order.pickup.shopName) && (
                            <div className="mb-3 rounded-lg bg-white/70 border border-orange-100 p-2.5">
                              {order.pickup.shopName && (
                                <p className="text-[11px] font-bold text-orange-900">
                                  {order.pickup.shopName}
                                </p>
                              )}
                              <p className="text-[11px] text-gray-700 flex items-start gap-1 mt-0.5">
                                <span className="material-icons text-sm text-orange-500" aria-hidden="true">
                                  place
                                </span>
                                <span>
                                  {[order.pickup.label, order.pickup.addressLine, order.pickup.city]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </span>
                              </p>
                              {order.pickup.instructions && (
                                <p className="text-[10px] text-gray-500 mt-1">{order.pickup.instructions}</p>
                              )}
                              {order.pickup.contactPhone && (
                                <p className="text-[11px] text-gray-700 flex items-center gap-1 mt-1">
                                  <span className="material-icons text-sm text-orange-500" aria-hidden="true">
                                    call
                                  </span>
                                  <a
                                    href={`tel:${order.pickup.contactPhone}`}
                                    className="font-semibold underline decoration-orange-300"
                                  >
                                    {order.pickup.contactPhone}
                                  </a>
                                  {order.pickup.contactName ? (
                                    <span className="text-gray-500">· {order.pickup.contactName}</span>
                                  ) : null}
                                </p>
                              )}
                            </div>
                          )}
                          <div className="flex items-center gap-2">
                            <input
                              value={pickupCodes[order.id] ?? ""}
                              onChange={(event) =>
                                setPickupCodes((current) => ({ ...current, [order.id]: event.target.value }))
                              }
                              placeholder="Code de retrait"
                              inputMode="numeric"
                              maxLength={10}
                              className="w-32 border border-orange-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
                            />
                            <button
                              type="button"
                              onClick={() => void confirmPickup(order)}
                              disabled={pickupBusy === order.id}
                              className="px-3 py-1.5 rounded-lg bg-orange-500 text-white text-[11px] font-bold hover:bg-orange-600 disabled:opacity-50"
                            >
                              {pickupBusy === order.id ? "…" : "J'ai récupéré ma commande"}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Livraison choisie : prix du vendeur, distance, ou « à confirmer » */}
                      {(order.deliveries || []).length > 0 && (
                        <div className="mb-5 rounded-xl border border-gray-100 bg-gray-50 p-3">
                          <p className="text-xs font-bold text-gray-700 mb-2 flex items-center gap-1.5">
                            <span className="material-icons text-base text-orange-500" aria-hidden="true">
                              local_shipping
                            </span>
                            Livraison
                          </p>
                          {(order.deliveries || []).map((delivery) => (
                            <div
                              key={delivery.id}
                              className="flex items-start justify-between gap-3 text-xs py-1"
                            >
                              <span className="min-w-0">
                                <span className="block font-semibold text-gray-800">
                                  {DELIVERY_MODE_LABELS[delivery.mode] ?? delivery.mode}
                                </span>
                                {delivery.distanceKm !== null && (
                                  <span className="block text-[11px] text-gray-500">
                                    Distance estimée : {delivery.distanceKm} km
                                  </span>
                                )}
                                {delivery.status === "quote_requested" && (
                                  <span className="block text-[11px] text-amber-600">
                                    Prix en attente de confirmation du vendeur.
                                  </span>
                                )}
                                {delivery.status === "quote_proposed" && (
                                  <span className="block text-[11px] text-amber-700 font-semibold">
                                    Le vendeur propose un prix : acceptez-le pour qu&apos;il soit ajouté
                                    au total.
                                  </span>
                                )}
                              </span>
                              <span className="shrink-0 flex flex-col items-end gap-1">
                                <span
                                  className={`font-bold ${
                                    delivery.amount === null ? "text-gray-400" : "text-gray-800"
                                  }`}
                                >
                                  {delivery.status === "quote_proposed" && delivery.quoteAmount !== null
                                    ? formatAmount(delivery.quoteAmount, delivery.currency)
                                    : delivery.amount === null
                                      ? "Sur devis"
                                      : `${delivery.priceKind === "estimated" ? "≈ " : ""}${formatAmount(delivery.amount, delivery.currency)}`}
                                </span>

                                {delivery.status === "quote_proposed" &&
                                  (declineTarget === `${order.id}:${delivery.sellerId}` ? (
                                    <span className="flex items-center gap-1">
                                      <input
                                        value={declineReason}
                                        onChange={(event) => setDeclineReason(event.target.value)}
                                        placeholder="Motif (facultatif)"
                                        maxLength={300}
                                        className="w-28 border border-gray-200 rounded-lg px-2 py-1 text-[11px] focus:outline-none focus:ring-2 focus:ring-red-400"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => void declineDeliveryQuote(order, delivery)}
                                        disabled={quoteBusy === `${order.id}:${delivery.sellerId}`}
                                        className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold hover:bg-red-700 disabled:opacity-50"
                                      >
                                        {quoteBusy === `${order.id}:${delivery.sellerId}` ? "…" : "Confirmer"}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setDeclineTarget(null);
                                          setDeclineReason("");
                                        }}
                                        className="px-2 py-1 rounded-lg bg-gray-100 text-gray-600 text-[11px] font-bold hover:bg-gray-200"
                                      >
                                        Non
                                      </button>
                                    </span>
                                  ) : (
                                    <span className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => void acceptDeliveryQuote(order, delivery)}
                                        disabled={quoteBusy === `${order.id}:${delivery.sellerId}`}
                                        className="px-3 py-1 rounded-lg bg-orange-500 text-white text-[11px] font-bold hover:bg-orange-600 disabled:opacity-50"
                                      >
                                        {quoteBusy === `${order.id}:${delivery.sellerId}`
                                          ? "…"
                                          : `Accepter ${delivery.quoteAmount !== null ? formatAmount(delivery.quoteAmount, delivery.currency) : ""}`}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setDeclineTarget(`${order.id}:${delivery.sellerId}`);
                                          setDeclineReason("");
                                          setQuoteNotice("");
                                        }}
                                        className="px-2 py-1 rounded-lg text-red-600 text-[11px] font-bold hover:bg-red-50"
                                      >
                                        Refuser
                                      </button>
                                    </span>
                                  ))}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-col gap-3 mb-5">
                        {(order.items || []).map((item) => (
                          <div key={item.id} className="flex items-center gap-3">
                            {/* Photo réelle du produit commandé (R2) */}
                            {item.imageUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={item.imageUrl}
                                alt={item.productName}
                                className="w-12 h-12 rounded-xl object-cover border border-gray-100"
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-xl bg-gray-50 flex items-center justify-center">
                                <span className="material-icons text-gray-300 text-xl" aria-hidden="true">
                                  inventory_2
                                </span>
                              </div>
                            )}
                            <div className="flex-1 min-w-0">
                              {/* Nom cliquable : ouvre la fiche du produit commandé */}
                              {item.productId ? (
                                <Link
                                  href={`/marketplace/product/${item.productId}`}
                                  className="text-sm font-semibold text-gray-800 hover:text-orange-600 line-clamp-1"
                                >
                                  {item.productName}
                                </Link>
                              ) : (
                                <div className="text-sm font-semibold text-gray-800 line-clamp-1">
                                  {item.productName}
                                </div>
                              )}
                              <div className="text-xs text-gray-500">
                                Qté : {item.quantity} × {formatAmount(item.unitPrice, order.currency)}
                              </div>
                              {/* Référence du produit (aussi affichée sur mobile) */}
                              {item.productId && (
                                <div className="text-[11px] font-mono text-gray-400">
                                  Réf. {String(item.productId).slice(0, 8).toUpperCase()}
                                </div>
                              )}
                            </div>
                            <span className="text-sm font-bold text-gray-800">
                              {formatAmount(item.lineTotal, order.currency)}
                            </span>
                          </div>
                        ))}
                      </div>

                      {order.note && <p className="text-xs text-gray-500 mb-4">Note : {order.note}</p>}

                      <Link
                        href={`/deliveries?order=${order.id}`}
                        className="block text-center py-2.5 bg-orange-50 text-orange-500 font-bold rounded-xl hover:bg-orange-100 transition-colors text-sm"
                      >
                        Suivre ma livraison
                      </Link>
                        <Link href={`/trust/protection?order=${order.id}`} className="block text-center py-2 text-sm text-orange-700 font-semibold">Vérifier mes articles ou signaler un problème</Link>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {!loading && !needsSignIn && orders.length > 0 && filtered.length === 0 && (
          <div className="bg-white rounded-2xl border border-gray-100 p-8 text-center text-gray-500 text-sm">
            Aucune commande dans ce filtre.
          </div>
        )}

        {!loading && (
          <div className="mt-6 text-center">
            <button
              onClick={load}
              className="text-sm font-bold text-orange-500 hover:text-orange-600 transition-colors"
            >
              Rafraîchir
            </button>
          </div>
        )}
      </div>
    </MainLayout>
  );
}

