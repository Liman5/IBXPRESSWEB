"use client";

import {notifyAdminResult} from "./AdminSaveFeedback";
/**
 * IBXpress – Administration : COMMANDES À VÉRIFIER (E8).
 *
 * Une commande peut se retrouver dans un état anormal : aucune réception
 * enregistrée (anciennes commandes créées avant le garde-fou E3), total
 * incohérent, devis jamais chiffré, expédition jamais créée ou bloquée, ou
 * impayée depuis longtemps.
 *
 * RIEN n'est supprimé automatiquement. Ce panneau :
 *   * liste ces commandes avec la raison exacte ;
 *   * indique si la suppression est possible, ou pourquoi elle est verrouillée
 *     (paiement encaissé, frais à encaisser, expédition existante…) ;
 *   * n'autorise la suppression qu'après confirmation explicite.
 *
 * Les règles viennent du serveur (`/api/admin/orders/health`) et sont
 * recalculées à la suppression : le navigateur ne décide jamais.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";

const STATUS_LABELS = {
  pending: "En attente",
  confirmed: "Confirmée",
  paid: "Payée",
  preparing: "En préparation",
  shipped: "Expédiée",
  in_delivery: "En livraison",
  delivered: "Livrée",
  ready_for_pickup: "Prête à retirer",
  picked_up: "Récupérée",
  cancelled: "Annulée",
  refunded: "Remboursée",
};

const PAYMENT_LABELS = {
  unpaid: "Non réglée",
  declared: "Paiement annoncé",
  paid: "Réglée",
  cod_pending: "Frais à encaisser",
  cod_collected: "Frais encaissés",
  cod_incident: "Incident d'encaissement",
  refunded: "Remboursée",
  written_off: "Clôturée impayée",
};

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
}

function formatAmount(amount, currency) {
  const value = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  return `${value.toLocaleString("fr-FR")} ${currency || "XOF"}`;
}

function severityClass(severity) {
  if (severity === "blocking") return "bg-red-100 text-red-700";
  if (severity === "warning") return "bg-amber-100 text-amber-800";
  return "bg-gray-100 text-gray-600";
}

export default function AdminOrderHealthPanel() {
  const [rows, setRows] = useState([]);
  const [scanned, setScanned] = useState(0);
  const [available, setAvailable] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await deliveryApiFetch("/api/admin/orders/health");
    setLoading(false);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      setRows([]);
      return;
    }

    setError("");
    setAvailable(result.data?.available !== false);
    setRows(result.data?.rows || []);
    setScanned(Number(result.data?.scanned ?? 0));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function remove(row) {
    const confirmation = window.prompt(
      `Supprimer définitivement la commande #${row.reference} ?\n`
        + `Total : ${formatAmount(row.totalAmount, row.currency)} · statut : ${
          STATUS_LABELS[row.status] ?? row.status
        }\n\n`
        + "Cette action est irréversible. Saisissez la référence pour confirmer.",
      "",
    );

    if (confirmation === null) return;
    if (confirmation.trim().toUpperCase() !== row.reference) {
      setError("Référence incorrecte : suppression annulée.");
      return;
    }

    setBusyId(row.orderId);
    setError("");
    setNotice("");

    const result = await deliveryApiFetch(`/api/admin/orders/${row.orderId}`, {
      method: "DELETE",
    });
    setBusyId(null);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }

    setNotice(`Commande #${row.reference} supprimée (aucune ligne orpheline).`);notifyAdminResult("Commande supprimée.");
    await load();
  }

  const deletableCount = rows.filter((row) => row.health?.deletable).length;

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-6">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
        <div>
          <h2 className="font-bold text-gray-900 flex items-center gap-2">
            <span className="material-icons text-orange-500" aria-hidden="true">report_problem</span>
            Commandes à vérifier
          </h2>
          <p className="text-xs text-gray-500 mt-1">
            {scanned} commande(s) analysée(s) · {rows.length} à examiner · {deletableCount} supprimable(s).
            Aucune suppression automatique : chaque cas est examiné ici.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gray-100 text-gray-700 text-xs font-bold hover:bg-gray-200"
        >
          <span className="material-icons text-base" aria-hidden="true">refresh</span>
          Actualiser
        </button>
      </div>

      {!available && (
        <p className="mb-3 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2">
          Lecture des commandes indisponible : vérifiez la connexion à la base.
        </p>
      )}
      {error.length > 0 && (
        <p className="mb-3 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl p-2 whitespace-pre-line">
          {error}
        </p>
      )}
      {notice.length > 0 && (
        <p className="mb-3 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-2">
          {notice}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-gray-500">Analyse des commandes…</p>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="text-sm font-bold text-emerald-800">Aucune anomalie détectée</p>
          <p className="text-xs text-emerald-700 mt-1">
            Les {scanned} dernières commandes ont un mode de réception, un total cohérent et une
            expédition en règle.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px]">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-gray-400 border-b border-gray-100">
                <th className="pb-2 pr-3">Commande</th>
                <th className="pb-2 pr-3">Statut</th>
                <th className="pb-2 pr-3">Paiement</th>
                <th className="pb-2 pr-3">Total</th>
                <th className="pb-2 pr-3">Anomalies</th>
                <th className="pb-2">Action</th>
              </tr>
            </thead>
            <tbody>

              {rows.map((row) => (
                <tr key={row.orderId} className="border-b border-gray-50 last:border-0 align-top">
                  <td className="py-3 pr-3">
                    <p className="text-sm font-bold text-gray-900">#{row.reference}</p>
                    <p className="text-[11px] text-gray-400">{formatDate(row.createdAt)}</p>
                    <p className="text-[11px] text-gray-400">
                      {row.itemsCount} ligne(s) ·{" "}
                      {row.deliveryModes.length > 0
                        ? row.deliveryModes.join(" + ")
                        : "aucune réception"}
                    </p>
                  </td>
                  <td className="py-3 pr-3 text-xs text-gray-700">
                    {STATUS_LABELS[row.status] ?? row.status}
                  </td>
                  <td className="py-3 pr-3 text-xs text-gray-700">
                    {PAYMENT_LABELS[row.paymentStatus] ?? row.paymentStatus}
                  </td>
                  <td className="py-3 pr-3 text-xs font-bold text-orange-600 whitespace-nowrap">
                    {formatAmount(row.totalAmount, row.currency)}
                    {!row.health.reconciles && (
                      <span className="block text-[10px] font-semibold text-amber-700">
                        écart {formatAmount(Math.abs(row.health.difference), row.currency)}
                      </span>
                    )}
                  </td>
                  <td className="py-3 pr-3">
                    <div className="flex flex-col gap-1">
                      {row.health.reasons.map((reason) => (
                        <span
                          key={reason.code}
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${severityClass(reason.severity)}`}
                        >
                          {reason.label}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="py-3">
                    {row.health.deletable ? (
                      <button
                        type="button"
                        onClick={() => void remove(row)}
                        disabled={busyId === row.orderId}
                        className="px-2.5 py-1.5 rounded-lg bg-red-50 text-red-600 text-[11px] font-bold hover:bg-red-100 disabled:opacity-50 whitespace-nowrap"
                      >
                        {busyId === row.orderId ? "…" : "Supprimer"}
                      </button>
                    ) : (
                      <div className="max-w-[220px]">
                        <span className="text-[11px] font-bold text-gray-400">Verrouillée</span>
                        <ul className="mt-1 list-disc pl-3">
                          {row.health.blockers.map((blocker) => (
                            <li key={blocker} className="text-[10px] text-gray-500">
                              {blocker}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-[11px] text-gray-400 mt-4">
        La suppression efface la commande et ses lignes (articles, réception, codes de retrait).
        Une commande avec paiement encaissé, frais à encaisser, portefeuille débité ou expédition
        existante reste verrouillée : ces cas se traitent dans « Incidents & litiges ».
      </p>
    </div>
  );
}

