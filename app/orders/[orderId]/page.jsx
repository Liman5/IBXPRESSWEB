"use client";
import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import MainLayout from "../../components/layout/MainLayout";
import { useDisplayCurrency } from "../../lib/useDisplayCurrency";

// Full order status flow
const ALL_STATUSES = [
  { key: "pending",     label: "En attente",       icon: "hourglass_empty" },
  { key: "paid",        label: "Payé",              icon: "payments" },
  { key: "preparing",   label: "En préparation",    icon: "inventory_2" },
  { key: "shipped",     label: "Expédié",           icon: "local_shipping" },
  { key: "in_delivery", label: "En livraison",      icon: "delivery_dining" },
  { key: "delivered",   label: "Livré",             icon: "inventory" },
  { key: "confirmed",   label: "Reçu confirmé",     icon: "check_circle" },
];

const STATUS_COLOR = {
  pending:     "bg-gray-100 text-gray-700",
  paid:        "bg-blue-100 text-blue-700",
  preparing:   "bg-yellow-100 text-yellow-700",
  shipped:     "bg-purple-100 text-purple-700",
  in_delivery: "bg-cyan-100 text-cyan-700",
  in_transit:  "bg-cyan-100 text-cyan-700",
  delivered:   "bg-green-100 text-green-700",
  confirmed:   "bg-emerald-100 text-emerald-700",
  cancelled:   "bg-red-100 text-red-700",
  processing:  "bg-orange-100 text-orange-700",
};

const MOCK_ORDERS = [
  {
    id: "ORDER001",
    date: "2025-10-15T14:30:00Z",
    total: 40000,
    currency: "XOF",
    status: "in_delivery",
    sellerId: "s1",
    sellerName: "TechHub Pro",
    address: { name: "Ahmed Benali", street: "12 Rue des Roses", city: "Casablanca", country: "Maroc", zip: "20000" },
    items: [
      {
        title: "Montre connectée intelligente",
        image: "https://fakestoreapi.com/img/71li-ujtlUL._AC_UX679_.jpg",
        quantity: 1,
        price: 59.99,
        productId: "p1",
      },
    ],
    timeline: [
      { status: "pending",     date: "2025-10-12", label: "Commande reçue" },
      { status: "paid",        date: "2025-10-12", label: "Paiement confirmé" },
      { status: "preparing",   date: "2025-10-13", label: "Vendeur prépare la commande" },
      { status: "shipped",     date: "2025-10-14", label: "Colis expédié" },
      { status: "in_delivery", date: "2025-10-15", label: "En cours de livraison" },
    ],
  },
];

function StatusTimeline({ order }) {
  const currentIdx = ALL_STATUSES.findIndex((s) => s.key === order.status);
  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-6 mb-6">
      <h2 className="font-bold text-gray-900 mb-6 flex items-center gap-2">
        <span className="material-icons text-orange-500" aria-hidden="true">timeline</span>
        Suivi de commande
      </h2>

      {/* Step strip */}
      <div className="flex items-center overflow-x-auto gap-0 mb-6 scrollbar-none">
        {ALL_STATUSES.filter((s) => s.key !== "confirmed").map((s, i, arr) => {
          const done = currentIdx >= i;
          const active = currentIdx === i;
          return (
            <div key={s.key} className="flex items-center shrink-0">
              <div className="flex flex-col items-center min-w-[64px]">
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center border-2 transition-all ${
                    done
                      ? "bg-orange-500 border-orange-500 text-white"
                      : "bg-white border-gray-200 text-gray-300"
                  } ${active ? "ring-2 ring-orange-300 ring-offset-1" : ""}`}
                >
                  <span className="material-icons text-base" aria-hidden="true">{s.icon}</span>
                </div>
                <span
                  className={`text-[10px] font-semibold mt-1 text-center leading-tight max-w-[64px] ${
                    done ? "text-orange-600" : "text-gray-400"
                  }`}
                >
                  {s.label}
                </span>
              </div>
              {i < arr.length - 1 && (
                <div
                  className={`h-0.5 flex-1 min-w-[20px] mx-1 rounded-full transition-all ${
                    currentIdx > i ? "bg-orange-500" : "bg-gray-200"
                  }`}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Timeline log */}
      <div className="relative pl-6 border-t border-gray-50 pt-4">
        <div className="absolute left-2 top-4 bottom-0 w-0.5 bg-gray-200" />
        {order.timeline.map((step, i) => (
          <div key={i} className="relative mb-4 last:mb-0">
            <div
              className={`absolute -left-4 w-4 h-4 rounded-full border-2 border-white ${
                i === order.timeline.length - 1 ? "bg-orange-500" : "bg-green-400"
              }`}
            />
            <div className={`text-sm ${i === order.timeline.length - 1 ? "text-gray-900 font-bold" : "text-gray-600"}`}>
              {step.label}
            </div>
            <div className="text-xs text-gray-400 mt-0.5">
              {new Date(step.date).toLocaleDateString("fr-FR", {
                day: "numeric", month: "long", year: "numeric",
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function OrderDetailsPage() {
  const { orderId } = useParams();
  /** Commandes enregistrées en FCFA : affichées dans la devise choisie. */
  const { money } = useDisplayCurrency();
  const [orders, setOrders] = useState(MOCK_ORDERS);
  const [confirming, setConfirming] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  const order = orders.find((o) => o.id === orderId) || orders[0];
  const statusColor = STATUS_COLOR[order.status] || "bg-gray-100 text-gray-700";
  const statusLabel = ALL_STATUSES.find((s) => s.key === order.status)?.label || order.status;
  const statusIcon = ALL_STATUSES.find((s) => s.key === order.status)?.icon || "info";

  const handleConfirmReceipt = async () => {
    setConfirming(true);
    // In production: call API to update order status + trigger payment release
    await new Promise((r) => setTimeout(r, 800));
    setOrders((prev) =>
      prev.map((o) =>
        o.id === order.id
          ? {
              ...o,
              status: "confirmed",
              timeline: [
                ...o.timeline,
                {
                  status: "confirmed",
                  date: new Date().toISOString().slice(0, 10),
                  label: "Réception confirmée par l'acheteur",
                },
              ],
            }
          : o
      )
    );
    setConfirming(false);
    setConfirmed(true);
  };

  return (
    <MainLayout>
      <div className="max-w-3xl mx-auto px-4 py-8">
        {/* Breadcrumb */}
        <nav className="flex items-center gap-2 text-sm text-gray-500 mb-6 flex-wrap">
          <Link href="/my-orders" className="hover:text-orange-500">Mes commandes</Link>
          <span className="material-icons text-base" aria-hidden="true">chevron_right</span>
          <span className="text-gray-800 font-medium">#{order.id}</span>
        </nav>

        <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
          <h1 className="text-2xl font-extrabold text-gray-900">Commande #{order.id}</h1>
          <span className={`inline-flex items-center gap-1.5 font-bold text-sm px-4 py-2 rounded-full ${statusColor}`}>
            <span className="material-icons text-base" aria-hidden="true">{statusIcon}</span>
            {statusLabel}
          </span>
        </div>

        {/* Full status timeline */}
        <StatusTimeline order={order} />

        {/* Confirm receipt banner */}
        {order.status === "delivered" && !confirmed && (
          <div className="bg-green-50 border border-green-200 rounded-2xl p-5 mb-6 flex flex-col sm:flex-row items-start sm:items-center gap-4">
            <div className="flex-1">
              <p className="font-bold text-green-800 mb-1 flex items-center gap-2">
                <span className="material-icons text-base" aria-hidden="true">check_circle</span>
                Avez-vous reçu votre commande ?
              </p>
              <p className="text-sm text-green-700">
                En confirmant, le paiement sera libéré au vendeur. Sans réponse, la confirmation automatique se fera dans 3 jours.
              </p>
            </div>
            <button
              onClick={handleConfirmReceipt}
              disabled={confirming}
              className="shrink-0 flex items-center gap-2 px-5 py-2.5 bg-green-600 text-white font-bold rounded-xl hover:bg-green-700 transition-colors disabled:opacity-70"
            >
              {confirming ? (
                <span className="material-icons text-base animate-spin" aria-hidden="true">refresh</span>
              ) : (
                <span className="material-icons text-base" aria-hidden="true">thumb_up</span>
              )}
              {confirming ? "Confirmation…" : "Confirmer la réception"}
            </button>
          </div>
        )}

        {(order.status === "confirmed" || confirmed) && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 mb-6 flex items-center gap-3">
            <span className="material-icons text-emerald-600 text-2xl" aria-hidden="true">verified</span>
            <div>
              <p className="font-bold text-emerald-800">Réception confirmée</p>
              <p className="text-sm text-emerald-700">Le paiement a été libéré au vendeur. Merci pour votre achat !</p>
            </div>
          </div>
        )}

        {/* Items */}
        <div className="bg-white rounded-2xl border border-gray-100 p-6 mb-6">
          <h2 className="font-bold text-gray-900 mb-4">Articles commandés</h2>
          <div className="flex flex-col gap-4">
            {order.items.map((item, i) => (
              <div key={i} className="flex items-center gap-4">
                <img
                  src={item.image}
                  alt={item.title}
                  className="w-16 h-16 rounded-xl object-cover bg-gray-50 flex-shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <Link
                    href={`/marketplace/product/${item.productId}`}
                    className="font-semibold text-sm text-gray-800 hover:text-orange-500 line-clamp-2"
                  >
                    {item.title}
                  </Link>
                  <div className="text-xs text-gray-500 mt-0.5">Quantité : {item.quantity}</div>
                </div>
                <span className="font-extrabold text-orange-500 shrink-0">{money(item.price, order.currency)}</span>
              </div>
            ))}
          </div>
          <div className="border-t border-gray-100 mt-5 pt-4 flex justify-between font-extrabold text-gray-900">
            <span>Total</span>
            <span className="text-orange-500">{money(order.total, order.currency)}</span>
          </div>
        </div>

        {/* Address */}
        <div className="bg-white rounded-2xl border border-gray-100 p-6 mb-6">
          <h2 className="font-bold text-gray-900 mb-4 flex items-center gap-2">
            <span className="material-icons text-orange-500" aria-hidden="true">location_on</span>
            Adresse de livraison
          </h2>
          <div className="text-sm text-gray-600 space-y-1">
            <div className="font-semibold text-gray-800">{order.address.name}</div>
            <div>{order.address.street}</div>
            <div>{order.address.zip} {order.address.city}</div>
            <div>{order.address.country}</div>
          </div>
        </div>

        <div className="mt-2">
          <Link
            href="/my-orders"
            className="inline-flex items-center gap-2 text-orange-500 font-semibold hover:underline"
          >
            <span className="material-icons text-base" aria-hidden="true">arrow_back</span>
            Retour aux commandes
          </Link>
        </div>
      </div>
    </MainLayout>
  );
}

