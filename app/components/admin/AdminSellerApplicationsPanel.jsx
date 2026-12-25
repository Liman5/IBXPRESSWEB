"use client";

import {notifyAdminResult} from "./AdminSaveFeedback";
/**
 * IBXpress – Administration : CANDIDATURES VENDEURS (approbation réelle).
 *
 * CE QUI ÉTAIT CASSÉ : la page écrivait `seller_profiles` et `profiles` depuis
 * le navigateur. La RLS refuse ces écritures (seul le propriétaire de la fiche
 * peut la modifier), et un UPDATE refusé ne renvoie AUCUNE erreur : le bouton
 * « Approuver » semblait fonctionner, puis la ligne revenait « en attente ».
 * Ici tout passe par `/api/admin/sellers/{id}/decision` (service role, après
 * `requireAdmin`) — et le vendeur reçoit une notification de félicitations.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch } from "../../lib/delivery/clientApi";

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function statusBadge(application) {
  if (application.isBanned) return { label: "Bannie", style: "bg-red-100 text-red-700" };
  if (application.status === "approved")
    return { label: "Approuvée", style: "bg-green-100 text-green-700" };
  if (application.status === "rejected")
    return { label: "Refusée", style: "bg-gray-200 text-gray-700" };
  return { label: "En attente", style: "bg-orange-100 text-orange-700" };
}

export default function AdminSellerApplicationsPanel() {
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const result = await deliveryApiFetch("/api/admin/sellers?status=all");
    setLoading(false);

    if (!result.ok) {
      setError(result.error ?? "Candidatures indisponibles.");
      return;
    }
    setError("");
    setItems(result.data?.items ?? []);
    setCounts(result.data?.counts ?? null);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = useCallback(
    async (application, decision) => {
      setBusy(application.id);
      setNotice("");
      const result = await deliveryApiFetch(
        `/api/admin/sellers/${application.id}/decision`,
        { method: "POST", body: JSON.stringify({ decision }) },
      );
      setBusy("");

      if (!result.ok) {
        setError(result.error ?? "Décision refusée.");
        return;
      }
      setError("");
      setNotice(
        decision === "approved"
          ? `« ${application.shopName} » est approuvée : le vendeur vient de recevoir sa notification 🎉`
          : decision === "rejected"
            ? `« ${application.shopName} » a été refusée : le vendeur est informé.`
            : `« ${application.shopName} » a été suspendue.`,
      );
      notifyAdminResult("Décision enregistrée.");
      await load();
    },
    [load],
  );

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div>
          <h2 className="font-bold text-gray-900">Candidatures vendeurs</h2>
          <p className="text-xs text-gray-400">
            {counts
              ? `${counts.pending} en attente · ${counts.approved} approuvées · ${counts.rejected} refusées · ${counts.banned} bannies`
              : "Chargement des compteurs…"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
        >
          Actualiser
        </button>
      </div>

      {error && (
        <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2 mb-3" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="text-sm text-green-700 bg-green-50 rounded-xl px-3 py-2 mb-3" role="status">
          {notice}
        </p>
      )}
      {loading && <p className="text-sm text-gray-500">Chargement des candidatures…</p>}
      {!loading && items.length === 0 && (
        <p className="text-sm text-gray-500">Aucune candidature enregistrée.</p>
      )}

      <div className="flex flex-col gap-3">
        {items.map((application) => {
          const badge = statusBadge(application);
          const isBusy = busy === application.id;

          return (
            <div
              key={application.id}
              className="border border-gray-100 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="min-w-0">
                <h3 className="font-bold text-gray-900">{application.shopName}</h3>
                <p className="text-sm text-gray-600">
                  {application.accountName}
                  {application.accountEmail ? ` · ${application.accountEmail}` : ""}
                </p>
                <p className="text-xs text-gray-500 line-clamp-2">
                  {application.description || "Sans description"}
                </p>
                <p className="text-xs text-gray-400 mt-1">
                  {application.country || "Pays non précisé"} ·{" "}
                  {application.contactPhone || "Téléphone non précisé"} · demandé le{" "}
                  {formatDate(application.createdAt)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${badge.style}`}>
                  {badge.label}
                </span>

                {!application.isBanned && application.status !== "approved" && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void decide(application, "approved")}
                    className="px-3 py-2 rounded-lg bg-green-500 text-white text-xs font-bold disabled:opacity-50"
                  >
                    {isBusy ? "…" : "Approuver"}
                  </button>
                )}

                {!application.isBanned && application.status !== "rejected" && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void decide(application, "rejected")}
                    className="px-3 py-2 rounded-lg bg-red-50 text-red-600 text-xs font-bold disabled:opacity-50"
                  >
                    Refuser
                  </button>
                )}

                {application.isBanned ? (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void decide(application, "unbanned")}
                    className="px-3 py-2 rounded-lg bg-green-50 text-green-700 text-xs font-bold disabled:opacity-50"
                  >
                    Réhabiliter
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void decide(application, "banned")}
                    className="px-3 py-2 rounded-lg bg-gray-900 text-white text-xs font-bold disabled:opacity-50"
                  >
                    Bannir
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
