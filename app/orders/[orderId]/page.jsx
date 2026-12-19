"use client";

/**
 * IBXpress – Détail d'une commande (données RÉELLES).
 *
 * AVANT : cette page affichait une commande FICTIVE codée en dur (`MOCK_ORDERS`),
 * quel que soit l'identifiant demandé — prix, date, adresse et suivi inventés.
 * MAINTENANT : elle lit `GET /api/orders/{id}`, qui vérifie l'appartenance côté
 * serveur (acheteur, vendeur concerné ou administration).
 *
 * E6 : une commande en RETRAIT affiche ici le lieu de remise (boutique + point de
 * retrait) et, quand elle est prête, la saisie du code de retrait.
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import MainLayout from "../../components/layout/MainLayout";
import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import { orderDeliveryStatusLabel } from "../../lib/orders/deliveryWording";
import { DELIVERY_MODE_LABELS } from "../../lib/delivery/constants";

const STATUS_CONFIG = {
  pending: { label: "En attente", icon: "hourglass_empty", color: "bg-yellow-100 text-yellow-800" },
  confirmed: { label: "Confirmée", icon: "check_circle", color: "bg-blue-100 text-blue-800" },
  paid: { label: "Payée", icon: "payments", color: "bg-blue-100 text-blue-800" },
  preparing: { label: "En préparation", icon: "inventory_2", color: "bg-amber-100 text-amber-800" },
  shipped: { label: "Expédiée", icon: "local_shipping", color: "bg-purple-100 text-purple-800" },
  in_delivery: { label: "En livraison", icon: "delivery_dining", color: "bg-indigo-100 text-indigo-800" },
  delivered: { label: "Livrée", icon: "inventory", color: "bg-green-100 text-green-800" },
  ready_for_pickup: { label: "Prête à retirer", icon: "storefront", color: "bg-orange-100 text-orange-800" },
  picked_up: { label: "Récupérée", icon: "inventory_2", color: "bg-green-100 text-green-800" },
  cancelled: { label: "Annulée", icon: "cancel", color: "bg-red-100 text-red-800" },
  refunded: { label: "Remboursée", icon: "replay", color: "bg-gray-200 text-gray-700" },
};

/** Deux parcours, deux chronologies : une commande en retrait n'est jamais « expédiée ». */
const DELIVERY_STEPS = ["pending", "confirmed", "shipped", "delivered"];
const PICKUP_STEPS = ["pending", "confirmed", "ready_for_pickup", "picked_up"];

function money(amount, currency) {
  const value = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  return `${value.toLocaleString("fr-FR")} ${currency || "XOF"}`;
}

function formatDate(value) {
  if (!value) return "date inconnue";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "date inconnue";
  return date.toLocaleString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function OrderDetailPage() {
  const params = useParams();
  const orderId = typeof params?.orderId === "string" ? params.orderId : "";

  const [order, setOrder] = useState(null);
  /**
   * E7 — récapitulatif calculé par le SERVEUR (`GET /api/orders/{id}` → `summary`).
   * Aucun recalcul local : web et mobile affichent les mêmes montants.
   */
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [needsSignIn, setNeedsSignIn] = useState(false);
  /* E6 — retrait : le client saisit le code remis par le vendeur. */
  const [pickupCode, setPickupCode] = useState("");
  const [pickupBusy, setPickupBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    if (!orderId) {
      setError("Commande introuvable.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");
    const result = await deliveryApiFetch(`/api/orders/${encodeURIComponent(orderId)}`);
    setLoading(false);

    if (!result.ok) {
      if (result.status === 401) {
        setNeedsSignIn(true);
        setOrder(null);
        setSummary(null);
        return;
      }
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      setOrder(null);
      setSummary(null);
      return;
    }

    setNeedsSignIn(false);
    setOrder(result.data?.order ?? null);
    setSummary(result.data?.summary ?? null);
  }, [orderId]);

  useEffect(() => {
    load();
  }, [load]);

  async function confirmPickup() {
    if (!order) return;
    setPickupBusy(true);
    setNotice("");
    const result = await deliveryApiFetch(`/api/orders/${order.id}/pickup`, {
      method: "POST",
      body: JSON.stringify({ action: "confirm", code: pickupCode.trim() }),
    });
    setPickupBusy(false);

    if (!result.ok) {
      setNotice(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }

    setPickupCode("");
    setNotice("Retrait confirmé : votre commande est récupérée.");
    await load();
  }

  const isPickup = Boolean(
    (order?.deliveries || []).some((delivery) => delivery.mode === "seller_pickup"),
  );
  const steps = isPickup ? PICKUP_STEPS : DELIVERY_STEPS;
  const stepIdx = order ? steps.indexOf(order.status === "in_delivery" ? "shipped" : order.status) : -1;
  const cfg = order ? STATUS_CONFIG[order.status] || STATUS_CONFIG.pending : STATUS_CONFIG.pending;


  return (
    <MainLayout>
      <div className="max-w-3xl mx-auto px-4 py-8">
        <Link
          href="/my-orders"
          className="inline-flex items-center gap-1 text-sm font-semibold text-gray-600 hover:text-orange-500 mb-4"
        >
          <span className="material-icons text-base" aria-hidden="true">arrow_back</span>
          Mes commandes
        </Link>

        {loading && (
          <div className="bg-white rounded-2xl border border-gray-100 p-8 text-center text-gray-500">
            Chargement de la commande…
          </div>
        )}

        {!loading && needsSignIn && (
          <div className="bg-white rounded-2xl border border-gray-100 p-8 text-center">
            <p className="font-bold text-gray-900 mb-1">Connexion requise</p>
            <p className="text-sm text-gray-500 mb-4">Connectez-vous pour voir cette commande.</p>
            <Link
              href="/login"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-orange-500 text-white text-sm font-bold"
            >
              Se connecter
            </Link>
          </div>
        )}

        {!loading && !needsSignIn && error.length > 0 && (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-start gap-2">
            <span className="material-icons text-red-600" aria-hidden="true">error_outline</span>
            <p className="text-sm text-red-700">{error}</p>
          </div>
        )}


        {!loading && order && (
          <div className="flex flex-col gap-5">
            <div className="bg-white rounded-2xl border border-gray-100 p-5">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <p className="font-extrabold text-gray-900 text-lg">
                    Commande #{String(order.id).slice(0, 8)}
                  </p>
                  <p className="text-xs text-gray-500 mt-0.5">{formatDate(order.createdAt)}</p>
                </div>
                <span
                  className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full ${cfg.color}`}
                >
                  <span className="material-icons text-sm" aria-hidden="true">{cfg.icon}</span>
                  {orderDeliveryStatusLabel(order.status, cfg.label, order.isInternationalDelivery)}
                </span>
              </div>

              <div className="border-t border-gray-100 mt-4 pt-3 flex items-center justify-between">
                <span className="text-sm font-bold text-gray-600">Total</span>
                <span className="text-xl font-extrabold text-orange-500">
                  {money(order.totalAmount, order.currency)}
                </span>
              </div>
            </div>

            {stepIdx >= 0 && (
              <div className="bg-white rounded-2xl border border-gray-100 p-5">
                <p className="text-sm font-bold text-gray-900 mb-3">
                  {isPickup ? "Retrait chez le vendeur" : "Suivi de la commande"}
                </p>
                <div className="flex items-center justify-between text-[11px] text-gray-500 mb-2">
                  {steps.map((step, index) => (
                    <span
                      key={step}
                      className={`font-semibold ${index <= stepIdx ? "text-orange-500" : ""}`}
                    >
                      {orderDeliveryStatusLabel(step, STATUS_CONFIG[step]?.label ?? step, order.isInternationalDelivery)}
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


            {/* E6 — RETRAIT : où se présenter, puis le code de remise. */}
            {isPickup && (
              <div className="bg-orange-50 rounded-2xl border border-orange-200 p-5">
                <p className="text-sm font-bold text-orange-800 flex items-center gap-1.5 mb-2">
                  <span className="material-icons text-base" aria-hidden="true">storefront</span>
                  Retrait chez le vendeur
                </p>

                {order.pickup && (order.pickup.addressLine || order.pickup.shopName) ? (
                  <div className="bg-white/70 rounded-xl border border-orange-100 p-3 mb-3">
                    {order.pickup.shopName && (
                      <p className="text-xs font-bold text-orange-900">{order.pickup.shopName}</p>
                    )}
                    <p className="text-xs text-gray-700 mt-0.5">
                      {[order.pickup.label, order.pickup.addressLine, order.pickup.city]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {order.pickup.instructions && (
                      <p className="text-[11px] text-gray-500 mt-1">{order.pickup.instructions}</p>
                    )}
                    {order.pickup.contactPhone && (
                      <p className="text-xs text-gray-700 mt-1">
                        <a
                          href={`tel:${order.pickup.contactPhone}`}
                          className="font-semibold underline decoration-orange-300"
                        >
                          {order.pickup.contactPhone}
                        </a>
                        {order.pickup.contactName ? ` · ${order.pickup.contactName}` : ""}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-orange-700 mb-3">
                    Le vendeur n&apos;a pas encore renseigné son point de retrait : contactez-le
                    depuis la messagerie.
                  </p>
                )}

                {order.status === "ready_for_pickup" ? (
                  <div className="flex items-center gap-2 flex-wrap">
                    <input
                      value={pickupCode}
                      onChange={(event) => setPickupCode(event.target.value)}
                      placeholder="Code de retrait"
                      inputMode="numeric"
                      maxLength={10}
                      className="w-36 border border-orange-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
                    />
                    <button
                      type="button"
                      onClick={() => void confirmPickup()}
                      disabled={pickupBusy}
                      className="px-3 py-1.5 rounded-lg bg-orange-500 text-white text-[11px] font-bold hover:bg-orange-600 disabled:opacity-50"
                    >
                      {pickupBusy ? "…" : "J'ai récupéré ma commande"}
                    </button>
                  </div>
                ) : (
                  <p className="text-[11px] text-orange-700">
                    Aucun livreur n&apos;intervient : la remise se fait en main propre, chez le
                    vendeur, et la confirmation se fait avec son code.
                  </p>
                )}

                {notice.length > 0 && (
                  <p className="text-[11px] font-semibold text-orange-800 mt-2">{notice}</p>
                )}
              </div>
            )}


            <div className="bg-white rounded-2xl border border-gray-100 p-5">
              <p className="text-sm font-bold text-gray-900 mb-3">
                {order.items.length} article{order.items.length > 1 ? "s" : ""}
              </p>
              <div className="flex flex-col gap-3">
                {order.items.map((item) => (
                  <div key={item.id} className="flex items-center gap-3">
                    <div className="w-14 h-14 rounded-xl bg-gray-50 overflow-hidden shrink-0">
                      {item.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.imageUrl}
                          alt={item.productName}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <span className="material-icons text-gray-300" aria-hidden="true">
                            image
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-sm text-gray-800 line-clamp-2">
                        {item.productName}
                      </p>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {item.variantLabel ? (
                    <span className="mt-0.5 block text-[11px] font-semibold text-orange-600">
                      {item.variantLabel}
                      {item.variantSku ? ` · ${item.variantSku}` : ""}
                    </span>
                  ) : null}
                  {item.quantity} × {money(item.unitPrice, item.currency)}
                      </p>
                    </div>
                    <span className="font-extrabold text-orange-500 shrink-0 text-sm">
                      {money(item.lineTotal, item.currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/*
              E7 — RÉCAPITULATIF. Une seule lecture : ce qui a été commandé, la
              remise, la livraison réglée en ligne, puis ce qui est réellement
              payé et ce qui reste à régler à la remise. Si le total recalculé
              diffère du total enregistré, l'écart est affiché (jamais masqué).
            */}
            {summary && (
              <div className="bg-white rounded-2xl border border-gray-100 p-5">
                <p className="text-sm font-bold text-gray-900 mb-3 flex items-center gap-2">
                  <span className="material-icons text-orange-500" aria-hidden="true">
                    receipt_long
                  </span>
                  Récapitulatif
                </p>

                <div className="flex flex-col gap-1.5 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-gray-600">Articles</span>
                    <span className="font-semibold text-gray-800">
                      {money(summary.productsAmount, summary.currency)}
                    </span>
                  </div>

                  {summary.discountAmount > 0 && (
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-gray-600">
                        Remise{order.promoCode ? ` (${order.promoCode})` : ""}
                      </span>
                      <span className="font-semibold text-emerald-600">
                        −{money(summary.discountAmount, summary.currency)}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-gray-600">Livraison réglée en ligne</span>
                    <span className="font-semibold text-gray-800">
                      {summary.deliveryPendingQuote
                        ? "Sur devis — non facturé"
                        : money(summary.deliveryOnlineAmount, summary.currency)}
                    </span>
                  </div>

                  {summary.reception.length > 0 && (
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-gray-600">Mode de réception</span>
                      <span className="text-right font-semibold text-gray-800">
                        {summary.reception
                          .map((line) =>
                            line.amount !== null && line.amount > 0
                              ? `${line.label} · ${money(line.amount, line.currency)}`
                              : line.label,
                          )
                          .join(" + ")}
                      </span>
                    </div>
                  )}

                  <div className="border-t border-gray-100 mt-2 pt-2 flex items-center justify-between gap-3">
                    <span className="font-bold text-gray-700">Total commandé</span>
                    <span className="font-extrabold text-orange-500">
                      {money(summary.totalComputed, summary.currency)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-gray-600">Payé sur IBXpress</span>
                    <span className="font-semibold text-gray-800">
                      {money(summary.payment.paidOnline, summary.currency)}
                    </span>
                  </div>

                  {summary.payment.dueOnDelivery > 0 && (
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-amber-700">À régler à la réception</span>
                      <span className="font-bold text-amber-700">
                        {money(summary.payment.dueOnDelivery, summary.currency)}
                      </span>
                    </div>
                  )}

                  {summary.payment.collectedOnDelivery > 0 && (
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-emerald-700">Encaissé à la livraison</span>
                      <span className="font-bold text-emerald-700">
                        {money(summary.payment.collectedOnDelivery, summary.currency)}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-gray-600">Statut du paiement</span>
                    <span className="font-semibold text-gray-800">{summary.payment.label}</span>
                  </div>
                </div>

                {!summary.reconciles && (
                  <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-800">
                    Écart de {money(Math.abs(summary.difference), summary.currency)} entre le total
                    enregistré ({money(summary.totalStored, summary.currency)}) et le détail ci-dessus.
                    Le support IBXpress peut le vérifier depuis le journal de la commande.
                  </p>
                )}
              </div>
            )}


            {(order.deliveries || []).length > 0 && (
              <div className="bg-white rounded-2xl border border-gray-100 p-5">
                <p className="text-sm font-bold text-gray-900 mb-3">Réception choisie</p>
                <div className="flex flex-col gap-2">
                  {(order.deliveries || []).map((delivery) => (
                    <div
                      key={delivery.id}
                      className="flex items-center justify-between gap-3 text-sm"
                    >
                      <span className="text-gray-700">
                        {DELIVERY_MODE_LABELS[delivery.mode] ?? delivery.mode}
                      </span>
                      <span
                        className={
                          delivery.amount === null ? "text-gray-400" : "font-bold text-gray-800"
                        }
                      >
                        {delivery.amount === null
                          ? "Sur devis"
                          : `${delivery.priceKind === "estimated" ? "≈ " : ""}${money(
                              delivery.amount,
                              delivery.currency,
                            )}`}
                      </span>
                    </div>
                  ))}
                </div>
                {order.paymentStatus && (
                  <p className="text-xs text-gray-500 mt-3">Paiement : {order.paymentStatus}</p>
                )}
              </div>
            )}

            {!isPickup && (
              <div className="bg-white rounded-2xl border border-gray-100 p-5">
                <p className="text-sm font-bold text-gray-900 mb-2">Livraison</p>
                <p className="text-xs text-gray-500 mb-3">
                  Statut, carte, livreur, code de livraison et journal de cette commande.
                </p>
                <Link
                  href={`/deliveries?order=${order.id}`}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-orange-500 text-white text-sm font-bold"
                >
                  <span className="material-icons text-base" aria-hidden="true">local_shipping</span>
                  Suivre ma livraison
                </Link>
              </div>
            )}
          </div>
        )}
      </div>
    </MainLayout>
  );
}

