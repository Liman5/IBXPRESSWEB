"use client";

import {notifyAdminResult} from "./AdminSaveFeedback";
/**
 * IBXpress – Administration : commandes de la plateforme (§20, §30, §33).
 *
 * Écran qui manquait : l'entrée « Commandes » du menu admin n'affichait rien
 * (« section en développement »), et une lecture côté navigateur aurait de toute
 * façon échoué (politiques `orders`/`order_items` mutuellement récursives,
 * erreur 42P17 — corrigée par la migration 43).
 *
 * Toutes les données viennent de `GET /api/admin/orders` (lecture serveur) :
 * commande, acheteur, adresse de livraison, lignes par vendeur, expédition(s)
 * avec livreur et montants. Aucun chiffre n'est inventé.
 */

import { useCallback, useEffect, useState } from "react";

import { getAccessToken } from "../../lib/delivery/clientApi";

/** Libellés et couleurs des statuts réels de `order_status_enum`. */
const ORDER_STATUS_LABELS = {
  pending: "En attente",
  paid: "Payé",
  confirmed: "Confirmée",
  preparing: "En préparation",
  processing: "En traitement",
  shipped: "Expédiée",
  in_delivery: "En livraison",
  delivered: "Livrée",
  cancelled: "Annulée",
  refunded: "Remboursée",
};

const ORDER_STATUS_STYLES = {
  pending: "bg-gray-100 text-gray-700",
  paid: "bg-blue-100 text-blue-700",
  confirmed: "bg-emerald-100 text-emerald-700",
  preparing: "bg-yellow-100 text-yellow-700",
  processing: "bg-orange-100 text-orange-700",
  shipped: "bg-purple-100 text-purple-700",
  in_delivery: "bg-cyan-100 text-cyan-700",
  delivered: "bg-green-100 text-green-700",
  cancelled: "bg-red-100 text-red-700",
  refunded: "bg-gray-200 text-gray-700",
};

/** Statuts de livraison (delivery_status_enum) affichés dans le détail. */
const MISSION_STATUS_LABELS = {
  created: "Créée",
  waiting_for_driver: "Recherche d'un livreur",
  driver_assigned: "Livreur assigné",
  driver_accepted: "Mission acceptée",
  driver_en_route_to_pickup: "En route vers le vendeur",
  driver_arrived_pickup: "Arrivé chez le vendeur",
  pickup_verification: "Vérification du colis",
  picked_up: "Colis récupéré",
  in_transit: "En transit",
  driver_arrived_delivery: "Arrivé chez le client",
  delivery_verification: "Vérification de livraison",
  delivered: "Livrée",
  cancelled: "Annulée",
  failed: "Échec",
  return_required: "Retour demandé",
  returned_to_seller: "Retournée au vendeur",
};

function formatAmount(amount, currency) {
  if (typeof amount !== "number") return "—";
  return `${amount.toLocaleString("fr-FR")} ${currency || "XOF"}`;
}

function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function AdminOrdersPanel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState(null);

  /**
   * CLÔTURE DES IMPAYÉES (migration 76) : commandes livrées mais jamais réglées,
   * qui restent en dette et que le client ne reconnaît plus. La décision est
   * réservée à l'administration, exige un motif écrit, et laisse une trace.
   */
  const [writeOffCandidates, setWriteOffCandidates] = useState([]);
  const [writeOffSelected, setWriteOffSelected] = useState([]);
  const [writeOffReason, setWriteOffReason] = useState("");
  const [writeOffBusy, setWriteOffBusy] = useState(false);
  const [writeOffNotice, setWriteOffNotice] = useState("");
  const [writeOffError, setWriteOffError] = useState("");

  const loadWriteOff = useCallback(async () => {
    try {
      const token = await getAccessToken();
      if (!token) return;
      const response = await fetch("/api/admin/orders/write-off", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);
      if (response.ok && payload?.ok) setWriteOffCandidates(payload.data.orders ?? []);
    } catch {
      // Un échec de cette liste ne doit jamais empêcher la consultation des commandes.
    }
  }, []);

  async function submitWriteOff() {
    setWriteOffBusy(true);
    setWriteOffError("");
    setWriteOffNotice("");
    try {
      const token = await getAccessToken();
      if (!token) {
        setWriteOffError("Session expirée : reconnectez-vous.");
        return;
      }

      const response = await fetch("/api/admin/orders/write-off", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ orderIds: writeOffSelected, reason: writeOffReason }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        setWriteOffError(payload?.error || `Clôture impossible (${response.status}).`);
        return;
      }

      setWriteOffNotice(payload.data.message);notifyAdminResult(payload.data.message);
      setWriteOffSelected([]);
      setWriteOffReason("");
      await Promise.all([load(), loadWriteOff()]);
    } catch (thrown) {
      setWriteOffError(thrown instanceof Error ? thrown.message : "Clôture impossible.");
    } finally {
      setWriteOffBusy(false);
    }
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = await getAccessToken();
      if (!token) {
        setError("Connectez-vous avec un compte administrateur.");
        setData(null);
        return;
      }

      const params = new URLSearchParams();
      if (status) params.set("status", status);
      if (search) params.set("q", search);
      const query = params.toString();

      const response = await fetch(`/api/admin/orders${query ? `?${query}` : ""}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        setError(payload?.error || `Chargement impossible (${response.status}).`);
        setData(null);
        return;
      }

      setData(payload.data);
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : "Chargement impossible.");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [status, search]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    void loadWriteOff();
  }, [loadWriteOff]);

  const orders = data?.orders ?? [];
  const stats = data?.stats ?? null;
  const byStatus = stats?.byStatus ?? {};
  const statusKeys = Object.keys(byStatus).sort((a, b) => byStatus[b] - byStatus[a]);
  const expandedOrder = orders.find((order) => order.id === expandedId) ?? null;

  return (
    <div className="flex flex-col gap-5">
      {/* ── COMMANDES IMPAYÉES À CLÔTURER ────────────────────────────────────
          Des commandes ont pu être livrées sans être réglées : elles restent en
          dette et le client ne les reconnaît plus. Cette décision retire une
          recette au vendeur : elle exige un motif écrit et laisse une trace. */}
      {writeOffCandidates.length > 0 && (
        <div className="bg-white rounded-2xl border border-amber-200 p-5">
          <h2 className="font-bold text-gray-900 mb-1">
            Commandes non réglées à clôturer ({writeOffCandidates.length})
          </h2>
          <p className="text-xs text-gray-500 mb-4">
            Clôturer une commande comme « impayée » arrête de la proposer au client : elle
            n&apos;est ni supprimée, ni payée — la décision, son motif, sa date et son auteur restent
            enregistrés. Les commandes en paiement à la livraison n&apos;apparaissent pas ici.
          </p>

          {writeOffNotice && (
            <p className="mb-3 text-xs text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-xl px-3 py-2">
              {writeOffNotice}
            </p>
          )}
          {writeOffError && (
            <p className="mb-3 text-xs text-red-700 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
              {writeOffError}
            </p>
          )}

          <div className="flex flex-col gap-2 max-h-64 overflow-y-auto mb-4">
            {writeOffCandidates.map((order) => {
              const checked = writeOffSelected.includes(order.id);
              return (
                <label
                  key={order.id}
                  className={`flex items-center gap-3 border rounded-xl px-3 py-2 cursor-pointer ${
                    checked ? "border-amber-400 bg-amber-50" : "border-gray-100 hover:bg-gray-50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setWriteOffSelected((current) =>
                        current.includes(order.id)
                          ? current.filter((id) => id !== order.id)
                          : [...current, order.id],
                      )
                    }
                    className="w-4 h-4 accent-orange-500"
                  />
                  <span className="text-xs font-bold text-gray-800">
                    N° {order.id.slice(0, 8).toUpperCase()}
                  </span>
                  <span className="text-xs text-gray-500">{order.status}</span>
                  <span className="text-xs font-bold text-orange-500 ml-auto">
                    {formatAmount(order.totalAmount, order.currency)}
                  </span>
                  <span className="text-[11px] text-gray-400">
                    {order.createdAt
                      ? new Date(order.createdAt).toLocaleDateString("fr-FR")
                      : "date inconnue"}
                  </span>
                </label>
              );
            })}
          </div>

          <textarea
            value={writeOffReason}
            onChange={(event) => setWriteOffReason(event.target.value)}
            rows={2}
            placeholder="Motif (obligatoire, 10 caractères minimum) : ex. commande livrée avant la mise en place du paiement, relance restée sans réponse."
            className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />

          <div className="flex flex-wrap items-center gap-3 mt-3">
            <button
              type="button"
              disabled={writeOffBusy || writeOffSelected.length === 0 || writeOffReason.trim().length < 10}
              onClick={() => void submitWriteOff()}
              className="px-4 py-2 bg-red-600 text-white font-bold text-xs rounded-xl hover:bg-red-700 disabled:opacity-50"
            >
              {writeOffBusy
                ? "Clôture…"
                : `Clôturer comme impayée${writeOffSelected.length > 1 ? `s (${writeOffSelected.length})` : ""}`}
            </button>
            {writeOffSelected.length > 0 && (
              <button
                type="button"
                onClick={() => setWriteOffSelected([])}
                className="text-xs font-bold text-gray-500 hover:text-gray-700"
              >
                Tout décocher
              </button>
            )}
            <span className="text-[11px] text-gray-400">
              Seules les commandes jamais réglées peuvent être clôturées.
            </span>
          </div>
        </div>
      )}

      {/* Indicateurs : uniquement des valeurs réelles (jamais extrapolées). */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-gray-100 p-5">
          <p className="text-sm text-gray-500 mb-1">Commandes enregistrées</p>
          <p className="text-2xl font-extrabold text-gray-900">
            {stats ? stats.ordersCount.toLocaleString("fr-FR") : "—"}
          </p>
          {stats?.truncated && (
            <p className="text-[11px] text-gray-400 mt-1">
              Au-delà de {stats.ordersCount} lignes, un agrégat SQL dédié est requis.
            </p>
          )}
        </div>
        <div className="bg-white rounded-2xl border border-gray-100 p-5">
          <p className="text-sm text-gray-500 mb-1">Montant engagé (statuts confirmés)</p>
          <p className="text-2xl font-extrabold text-gray-900">
            {stats ? formatAmount(stats.revenue, stats.currency) : "—"}
          </p>
          <p className="text-[11px] text-gray-400 mt-1">
            Somme réelle des commandes confirmées, expédiées ou livrées.
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-gray-100 p-5">
          <p className="text-sm text-gray-500 mb-2">Répartition par statut</p>
          <div className="flex flex-wrap gap-1.5">
            {statusKeys.length === 0 && <span className="text-xs text-gray-400">Aucune donnée.</span>}
            {statusKeys.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatus(status === key ? "" : key)}
                className={`text-[11px] font-bold px-2.5 py-1 rounded-full transition-colors ${
                  status === key
                    ? "bg-red-500 text-white"
                    : ORDER_STATUS_STYLES[key] || "bg-gray-100 text-gray-600"
                }`}
              >
                {ORDER_STATUS_LABELS[key] || key} · {byStatus[key]}
              </button>
            ))}
            {status && (
              <button
                type="button"
                onClick={() => setStatus("")}
                className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-gray-900 text-white"
              >
                Tout afficher
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Recherche */}
      <div className="bg-white rounded-2xl border border-gray-100 p-5 flex flex-col sm:flex-row gap-3">
        <input
          value={searchDraft}
          onChange={(event) => setSearchDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") setSearch(searchDraft.trim());
          }}
          placeholder="Rechercher un acheteur (nom, e-mail) ou un identifiant de commande exact"
          className="flex-1 border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
        />
        <button
          type="button"
          onClick={() => setSearch(searchDraft.trim())}
          className="px-5 py-2.5 bg-red-500 text-white font-bold rounded-xl hover:bg-red-600 text-sm"
        >
          Rechercher
        </button>
        <button
          type="button"
          onClick={load}
          className="px-5 py-2.5 bg-gray-100 text-gray-700 font-bold rounded-xl hover:bg-gray-200 text-sm"
        >
          Actualiser
        </button>
      </div>

      {error && (
        <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">
          {error}
        </div>
      )}

      {loading && <p className="text-sm text-gray-500">Chargement des commandes…</p>}

      {!loading && orders.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-100 p-5">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px]">
              <thead>
                <tr className="text-left text-xs font-semibold text-gray-500 border-b border-gray-100">
                  <th className="pb-3 pr-3">Référence</th>
                  <th className="pb-3 pr-3">Date</th>
                  <th className="pb-3 pr-3">Acheteur</th>
                  <th className="pb-3 pr-3">Articles</th>
                  <th className="pb-3 pr-3">Montant</th>
                  <th className="pb-3 pr-3">Statut</th>
                  <th className="pb-3 pr-3">Expédition</th>
                  <th className="pb-3">Détail</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => {
                  const open = expandedId === order.id;
                  const missionsLabel =
                    order.missions.length === 0
                      ? "Aucune"
                      : order.missions
                          .map((mission) => MISSION_STATUS_LABELS[mission.status] || mission.status)
                          .join(" · ");

                  return (
                    <tr key={order.id} className="border-b border-gray-50 last:border-0 align-top">
                      <td className="py-3 pr-3 text-sm font-mono text-gray-600">
                        #{order.reference}
                      </td>
                      <td className="py-3 pr-3 text-xs text-gray-400">
                        {formatDateTime(order.createdAt)}
                      </td>
                      <td className="py-3 pr-3 text-sm text-gray-700">
                        {order.buyer.fullName || "—"}
                        {order.buyer.email && (
                          <span className="block text-[11px] text-gray-400">
                            {order.buyer.email}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-3 text-sm text-gray-700 max-w-[200px]">
                        {order.items.length === 0
                          ? "—"
                          : order.items
                              .map((item) => `${item.quantity}× ${item.productName}`)
                              .join(", ")}
                      </td>
                      <td className="py-3 pr-3 text-sm font-bold text-gray-900">
                        {formatAmount(order.totalAmount, order.currency)}
                      </td>
                      <td className="py-3 pr-3">
                        <span
                          className={`text-[11px] font-bold px-2.5 py-1 rounded-full whitespace-nowrap ${
                            ORDER_STATUS_STYLES[order.status] || "bg-gray-100 text-gray-600"
                          }`}
                        >
                          {ORDER_STATUS_LABELS[order.status] || order.status}
                        </span>
                      </td>
                      <td className="py-3 pr-3 text-xs text-gray-500 max-w-[220px]">
                        {missionsLabel}
                      </td>
                      <td className="py-3">
                        <button
                          type="button"
                          onClick={() => setExpandedId(open ? null : order.id)}
                          className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200"
                        >
                          {open ? "Fermer" : "Ouvrir"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!loading && !error && orders.length === 0 && (
        <p className="text-sm text-gray-500 bg-white rounded-2xl border border-gray-100 p-5">
          Aucune commande pour ces critères.
        </p>
      )}

      {expandedOrder && (
        <div className="bg-white rounded-2xl border border-gray-100 p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-gray-900">
              Commande #{expandedOrder.reference}
              <span className="ml-2 text-xs font-normal text-gray-400">{expandedOrder.id}</span>
            </h3>
            <button
              type="button"
              onClick={() => setExpandedId(null)}
              className="text-xs font-bold px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200"
            >
              Fermer le détail
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="border border-gray-100 rounded-xl p-4">
              <p className="text-xs font-bold text-gray-700 mb-2">Acheteur</p>
              <p className="text-sm text-gray-800">{expandedOrder.buyer.fullName || "—"}</p>
              <p className="text-xs text-gray-500">{expandedOrder.buyer.email || "—"}</p>
              <p className="text-[11px] text-gray-400 mt-1">{expandedOrder.buyer.id}</p>
            </div>

            <div className="border border-gray-100 rounded-xl p-4">
              <p className="text-xs font-bold text-gray-700 mb-2">Livraison</p>
              {expandedOrder.dropoff ? (
                <>
                  <p className="text-sm text-gray-800">
                    {expandedOrder.dropoff.address}
                    {expandedOrder.dropoff.city ? `, ${expandedOrder.dropoff.city}` : ""}
                  </p>
                  <p className="text-xs text-gray-500">
                    {expandedOrder.dropoff.countryCode || "—"}
                  </p>
                  {(expandedOrder.dropoff.contactName ||
                    expandedOrder.dropoff.contactPhone) && (
                    <p className="text-xs text-gray-500 mt-1">
                      {expandedOrder.dropoff.contactName || "Destinataire non nommé"}
                      {expandedOrder.dropoff.contactPhone
                        ? ` · ${expandedOrder.dropoff.contactPhone}`
                        : ""}
                    </p>
                  )}
                </>
              ) : (
                <p className="text-sm text-gray-500">Aucune adresse rattachée.</p>
              )}
              <p className="text-xs text-gray-500 mt-2">
                Paiement : {expandedOrder.paymentMethod || "non renseigné"} · articles{" "}
                {formatAmount(expandedOrder.itemsAmount, expandedOrder.currency)}
              </p>
              {expandedOrder.note && (
                <p className="text-xs text-gray-500 mt-1">Note : {expandedOrder.note}</p>
              )}
            </div>
          </div>

          <div className="border border-gray-100 rounded-xl p-4">
            <p className="text-xs font-bold text-gray-700 mb-2">
              Articles ({expandedOrder.items.length})
            </p>
            {expandedOrder.items.length === 0 && (
              <p className="text-sm text-gray-500">Aucune ligne de commande.</p>
            )}
            <ul className="flex flex-col gap-1.5">
              {expandedOrder.items.map((item) => (
                <li
                  key={`${item.productId}-${item.sellerId || "na"}`}
                  className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-700"
                >
                  <span>
                    {item.quantity}× {item.productName}
                    <span className="text-xs text-gray-400">
                      {" "}
                      · vendeur {item.sellerName || "inconnu"}
                    </span>
                  </span>
                  <span className="text-xs text-gray-500">
                    {formatAmount(item.unitPrice, expandedOrder.currency)} / unité ={" "}
                    {formatAmount(item.lineTotal, expandedOrder.currency)}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="border border-gray-100 rounded-xl p-4">
            <p className="text-xs font-bold text-gray-700 mb-2">
              Expéditions ({expandedOrder.missions.length})
            </p>
            {expandedOrder.missions.length === 0 && (
              <p className="text-sm text-gray-500">
                Aucune expédition : le vendeur n&apos;a pas encore préparé le colis (onglet
                « Livraisons » de son espace).
              </p>
            )}
            <ul className="flex flex-col gap-2">
              {expandedOrder.missions.map((mission) => (
                <li key={mission.id} className="text-sm text-gray-700">
                  <span className="font-mono text-xs text-gray-500">
                    #{mission.id.slice(0, 8)}
                  </span>{" "}
                  · {MISSION_STATUS_LABELS[mission.status] || mission.status} ·{" "}
                  {mission.mode === "ibxpress_driver" ? "Livraison IBXpress" : mission.mode}
                  {mission.driverName ? ` · livreur ${mission.driverName}` : " · sans livreur"}
                  <span className="block text-xs text-gray-500">
                    Frais {formatAmount(mission.deliveryFee, mission.currency)} · part livreur{" "}
                    {formatAmount(mission.driverAmount, mission.currency)} · créée le{" "}
                    {formatDateTime(mission.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
