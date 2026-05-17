"use client";
import { useState } from "react";
import Link from "next/link";
import MainLayout from "../components/layout/MainLayout";

const MOCK_ORDERS = [
  {
    id: "ORDER001",
    date: "2025-10-15T14:30:00Z",
    total: 59.99,
    currency: "USD",
    status: "in_transit",
    items: [{ title: "Montre connectée intelligente", image: "https://fakestoreapi.com/img/71li-ujtlUL._AC_UX679_.jpg", quantity: 1, price: 59.99 }],
  },
  {
    id: "ORDER002",
    date: "2025-10-10T10:00:00Z",
    total: 39.95,
    currency: "USD",
    status: "delivered",
    items: [{ title: "Casque sans fil Bluetooth", image: "https://fakestoreapi.com/img/81Zt42ioCgL._AC_SX679_.jpg", quantity: 1, price: 39.95 }],
  },
  {
    id: "ORDER003",
    date: "2025-09-25T09:45:00Z",
    total: 24.99,
    currency: "USD",
    status: "processing",
    items: [{ title: "Lunettes de soleil homme", image: "https://fakestoreapi.com/img/71Yk7y3F8HL._AC_SX679_.jpg", quantity: 1, price: 24.99 }],
  },
];

const STATUS_CONFIG = {
  pending: { label: "En attente", icon: "hourglass_empty", color: "bg-yellow-100 text-yellow-800" },
  paid: { label: "Payé", icon: "check_circle", color: "bg-blue-100 text-blue-800" },
  processing: { label: "En traitement", icon: "settings", color: "bg-orange-100 text-orange-800" },
  shipped: { label: "Expédié", icon: "local_shipping", color: "bg-purple-100 text-purple-800" },
  in_transit: { label: "En transit", icon: "flight_takeoff", color: "bg-cyan-100 text-cyan-800" },
  delivered: { label: "Livré", icon: "inventory", color: "bg-green-100 text-green-800" },
  cancelled: { label: "Annulé", icon: "cancel", color: "bg-red-100 text-red-800" },
};

const STEPS = ["processing", "shipped", "in_transit", "delivered"];

export default function MyOrdersPage() {
  const [filter, setFilter] = useState("all");
  const [expanded, setExpanded] = useState(null);

  const orders = MOCK_ORDERS.filter((o) => filter === "all" || o.status === filter);

  return (
    <MainLayout>
      <div className="max-w-4xl mx-auto px-4 py-8">
        <div className="flex items-center gap-3 mb-6">
          <span className="material-icons text-3xl text-orange-500" aria-hidden="true">receipt_long</span>
          <div>
            <h1 className="text-2xl font-extrabold text-gray-900">Mes commandes</h1>
            <p className="text-gray-500 text-sm">{MOCK_ORDERS.length} commande{MOCK_ORDERS.length > 1 ? "s" : ""} au total</p>
          </div>
        </div>

        {/* Filter tabs */}
        <div className="flex gap-2 overflow-x-auto pb-1 mb-6">
          {[
            { key: "all", label: "Toutes" },
            { key: "processing", label: "En traitement" },
            { key: "in_transit", label: "En transit" },
            { key: "delivered", label: "Livrées" },
          ].map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`shrink-0 px-4 py-2 rounded-full text-sm font-semibold transition-colors ${
                filter === f.key ? "bg-orange-500 text-white" : "bg-white border border-gray-200 text-gray-600 hover:border-orange-300"
              }`}
            >
              {f.label}
              {f.key === "all" && ` (${MOCK_ORDERS.length})`}
            </button>
          ))}
        </div>

        {orders.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 gap-6 bg-white rounded-3xl border border-gray-100">
            <span className="material-icons text-5xl text-gray-300" aria-hidden="true">inbox</span>
            <h3 className="text-xl font-bold text-gray-700">Aucune commande</h3>
            <Link href="/dashboard" className="bg-orange-500 text-white font-bold px-8 py-3 rounded-full hover:bg-orange-600 transition-colors">
              Faire un achat
            </Link>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {orders.map((order) => {
              const cfg = STATUS_CONFIG[order.status] || STATUS_CONFIG.pending;
              const isExpanded = expanded === order.id;
              const stepIdx = STEPS.indexOf(order.status);

              return (
                <div key={order.id} className="bg-white rounded-2xl border border-gray-100 overflow-hidden hover:shadow-md transition-shadow">
                  {/* Header */}
                  <button
                    className="w-full flex items-center gap-4 p-5 text-left"
                    onClick={() => setExpanded(isExpanded ? null : order.id)}
                  >
                    <div className="w-14 h-14 rounded-2xl overflow-hidden bg-gray-50 shrink-0">
                      <img src={order.items[0]?.image} alt={order.items[0]?.title} className="w-full h-full object-cover" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-3 flex-wrap">
                        <span className="font-bold text-gray-900">#{order.id}</span>
                        <span className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full ${cfg.color}`}>
                          <span className="material-icons text-sm" aria-hidden="true">{cfg.icon}</span>
                          {cfg.label}
                        </span>
                      </div>
                      <div className="text-sm text-gray-500 mt-0.5">
                        {new Date(order.date).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}
                        {" · "}
                        {order.items.length} article{order.items.length > 1 ? "s" : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-extrabold text-orange-500">${order.total.toFixed(2)}</span>
                      <span className="material-icons text-gray-400 transition-transform duration-200" style={{ transform: isExpanded ? "rotate(180deg)" : "none" }} aria-hidden="true">expand_more</span>
                    </div>
                  </button>

                  {/* Expanded content */}
                  {isExpanded && (
                    <div className="border-t border-gray-100 p-5">
                      {/* Progress bar */}
                      {stepIdx >= 0 && (
                        <div className="mb-6">
                          <div className="flex items-center justify-between text-xs text-gray-500 mb-2 px-1">
                            {STEPS.map((s, i) => (
                              <span key={s} className={`font-medium ${i <= stepIdx ? "text-orange-500" : ""}`}>
                                {STATUS_CONFIG[s]?.label}
                              </span>
                            ))}
                          </div>
                          <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-orange-500 rounded-full transition-all duration-500"
                              style={{ width: `${((stepIdx + 1) / STEPS.length) * 100}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {/* Items */}
                      <div className="flex flex-col gap-3 mb-5">
                        {order.items.map((item, idx) => (
                          <div key={idx} className="flex items-center gap-3">
                            <img src={item.image} alt={item.title} className="w-12 h-12 rounded-xl object-cover bg-gray-50" />
                            <div className="flex-1">
                              <div className="text-sm font-semibold text-gray-800 line-clamp-1">{item.title}</div>
                              <div className="text-xs text-gray-500">Qté : {item.quantity}</div>
                            </div>
                            <span className="text-sm font-bold text-gray-800">${item.price.toFixed(2)}</span>
                          </div>
                        ))}
                      </div>

                      <div className="flex gap-3">
                        <Link
                          href={`/orders/${order.id}`}
                          className="flex-1 text-center py-2.5 bg-orange-50 text-orange-500 font-bold rounded-xl hover:bg-orange-100 transition-colors text-sm"
                        >
                          Voir les détails
                        </Link>
                        {order.status !== "delivered" && order.status !== "cancelled" && (
                          <button className="flex-1 py-2.5 bg-gray-50 text-gray-600 font-bold rounded-xl hover:bg-gray-100 transition-colors text-sm">
                            Suivre la livraison
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </MainLayout>
  );
}
