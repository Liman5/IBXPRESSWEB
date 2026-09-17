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
import { deliveryApiFetch, formatApiDetails } from "../lib/delivery/clientApi";

const STATUS_CONFIG = {
  pending: { label: "En attente", icon: "hourglass_empty", color: "bg-yellow-100 text-yellow-800" },
  confirmed: { label: "Confirmée", icon: "check_circle", color: "bg-blue-100 text-blue-800" },
  paid: { label: "Payée", icon: "payments", color: "bg-blue-100 text-blue-800" },
  shipped: { label: "Expédiée", icon: "local_shipping", color: "bg-purple-100 text-purple-800" },
  delivered: { label: "Livrée", icon: "inventory", color: "bg-green-100 text-green-800" },
  cancelled: { label: "Annulée", icon: "cancel", color: "bg-red-100 text-red-800" },
  refunded: { label: "Remboursée", icon: "replay", color: "bg-gray-200 text-gray-700" },
};

const STEPS = ["pending", "confirmed", "shipped", "delivered"];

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

  const filtered = orders.filter((order) => filter === "all" || order.status === filter);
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
            <p className="text-gray-500 text-sm">
              {orders.length} commande{orders.length > 1 ? "s" : ""} · {totalItems} article
              {totalItems > 1 ? "s" : ""} · données réelles IBXpress
            </p>
          </div>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1 mb-6">
          {[
            { key: "all", label: "Toutes" },
            { key: "pending", label: "En attente" },
            { key: "confirmed", label: "Confirmées" },
            { key: "shipped", label: "Expédiées" },
            { key: "delivered", label: "Livrées" },
          ].map((f) => (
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
              const stepIdx = STEPS.indexOf(order.status);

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
                          {cfg.label}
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
                            {STEPS.map((s, i) => (
                              <span
                                key={s}
                                className={`font-medium ${i <= stepIdx ? "text-orange-500" : ""}`}
                              >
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
                        href="/deliveries"
                        className="block text-center py-2.5 bg-orange-50 text-orange-500 font-bold rounded-xl hover:bg-orange-100 transition-colors text-sm"
                      >
                        Suivre la livraison
                      </Link>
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

