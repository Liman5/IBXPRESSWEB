"use client";

import {notifyAdminResult} from "./AdminSaveFeedback";
/**
 * IBXpress – Administration : ANNUAIRE DES UTILISATEURS (données réelles).
 *
 * Ce panneau remplace la liste `MOCK_USERS` de `app/admin/page.jsx` : les
 * personnes affichées viennent de `public.profiles`, avec leur fiche boutique
 * (nom, statut de candidature, bannissement) et leur statut administrateur.
 *
 * Actions, toutes écrites CÔTÉ SERVEUR (`/api/admin/users`) :
 *   - changer le rôle (acheteur / vendeur / livreur) ;
 *   - bannir ou réhabiliter une boutique.
 * Aucune écriture directe depuis le navigateur : la RLS la refuserait
 * silencieusement, ce qui était précisément le bug de l'approbation vendeur.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { deliveryApiFetch } from "../../lib/delivery/clientApi";

const ROLE_LABELS = {
  buyer: "Acheteur",
  seller: "Vendeur",
  delivery_driver: "Livreur",
  admin: "Administrateur",
};

const STATUS_LABELS = {
  approved: "Approuvée",
  pending: "En attente",
  rejected: "Refusée",
};

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
}

export default function AdminUsersPanel() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [payload, setPayload] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  /** Une seule requête à la fois : la recherche tape vite. */
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const current = ++requestId.current;
    setLoading(true);

    const query = new URLSearchParams({ page: String(page), pageSize: "20" });
    if (search.trim().length > 0) query.set("search", search.trim());

    const result = await deliveryApiFetch(`/api/admin/users?${query.toString()}`);
    if (current !== requestId.current) return; /* réponse obsolète : ignorée */

    setLoading(false);
    if (!result.ok) {
      setError(result.error ?? "Annuaire indisponible.");
      return;
    }
    setError("");
    setPayload(result.data);
  }, [page, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 300);
    return () => clearTimeout(timer);
  }, [load]);

  const items = useMemo(() => payload?.items ?? [], [payload]);

  const patch = useCallback(
    async (body) => {
      setBusy(`${body.action}:${body.userId ?? body.sellerId}`);
      const result = await deliveryApiFetch("/api/admin/users", {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      setBusy("");

      if (!result.ok) {
        setError(result.error ?? "Modification refusée.");
        return;
      }
      setError("");
      notifyAdminResult("Utilisateur mis à jour.");
      void load();
    },
    [load],
  );

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h2 className="font-bold text-gray-900">Utilisateurs ({payload?.total ?? 0})</h2>
          <p className="text-xs text-gray-400">
            Comptes réels de la plateforme. Les rôles et les bannissements sont
            enregistrés côté serveur.
          </p>
        </div>
        <div className="relative">
          <span
            className="material-icons absolute left-3 top-2 text-gray-400 text-base"
            aria-hidden="true"
          >
            search
          </span>
          <input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Nom ou e-mail…"
            className="pl-9 pr-4 py-2 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
          />
        </div>
      </div>

      {error && (
        <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2 mb-4" role="alert">
          {error}
        </p>
      )}
      {loading && <p className="text-sm text-gray-500">Chargement de l&apos;annuaire…</p>}
      {!loading && items.length === 0 && (
        <p className="text-sm text-gray-500">Aucun utilisateur ne correspond à cette recherche.</p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px]">
          <thead>
            <tr className="text-left text-xs font-semibold text-gray-500 border-b border-gray-100">
              <th className="pb-3 pr-4">Nom</th>
              <th className="pb-3 pr-4">E-mail</th>
              <th className="pb-3 pr-4">Rôle</th>
              <th className="pb-3 pr-4">Boutique</th>
              <th className="pb-3 pr-4">Inscription</th>
              <th className="pb-3">Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((user) => (
              <tr key={user.id} className="border-b border-gray-50 last:border-0 align-top">
                <td className="py-3 pr-4 text-sm font-semibold text-gray-800">
                  {user.fullName}
                  {user.isAdmin && (
                    <span className="ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-50 text-red-600">
                      Admin
                    </span>
                  )}
                </td>
                <td className="py-3 pr-4 text-sm text-gray-500">{user.email || "—"}</td>
                <td className="py-3 pr-4">
                  <select
                    value={user.role}
                    disabled={user.isAdmin || busy.startsWith("role:")}
                    onChange={(event) =>
                      void patch({ action: "role", userId: user.id, role: event.target.value })
                    }
                    className="text-xs font-semibold rounded-lg border border-gray-200 px-2 py-1 disabled:bg-gray-50 disabled:text-gray-400"
                  >
                    {Object.entries(ROLE_LABELS).map(([value, label]) => (
                      <option key={value} value={value} disabled={value === "admin"}>
                        {label}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="py-3 pr-4 text-sm text-gray-600">
                  {user.shopName ? (
                    <div className="flex flex-col gap-1">
                      <span className="font-medium text-gray-800">{user.shopName}</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full w-fit ${
                          user.sellerBanned
                            ? "bg-red-100 text-red-700"
                            : user.applicationStatus === "approved"
                              ? "bg-green-100 text-green-700"
                              : "bg-orange-100 text-orange-700"
                        }`}
                      >
                        {user.sellerBanned
                          ? "Bannie"
                          : (STATUS_LABELS[user.applicationStatus] ?? user.applicationStatus)}
                      </span>
                    </div>
                  ) : (
                    <span className="text-gray-400">—</span>
                  )}
                </td>
                <td className="py-3 pr-4 text-sm text-gray-500">{formatDate(user.createdAt)}</td>
                <td className="py-3">
                  {user.sellerId ? (
                    <button
                      type="button"
                      onClick={() =>
                        void patch({
                          action: user.sellerBanned ? "unban_seller" : "ban_seller",
                          sellerId: user.sellerId,
                        })
                      }
                      disabled={busy.includes("ban_seller:")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                        user.sellerBanned
                          ? "bg-green-50 text-green-700 hover:bg-green-100"
                          : "bg-red-50 text-red-600 hover:bg-red-100"
                      }`}
                    >
                      {user.sellerBanned ? "Réhabiliter" : "Bannir"}
                    </button>
                  ) : (
                    <span className="text-xs text-gray-400">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between mt-4">
        <button
          type="button"
          onClick={() => setPage((current) => Math.max(1, current - 1))}
          disabled={page <= 1 || loading}
          className="px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold disabled:opacity-40"
        >
          Précédent
        </button>
        <span className="text-xs text-gray-500">Page {payload?.page ?? page}</span>
        <button
          type="button"
          onClick={() => setPage((current) => current + 1)}
          disabled={!payload?.hasMore || loading}
          className="px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold disabled:opacity-40"
        >
          Suivant
        </button>
      </div>
    </div>
  );
}
