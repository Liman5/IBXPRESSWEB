"use client";

import {useAdminNotice} from "./AdminSaveFeedback";
/**
 * IBXpress – Administration : ÉTAT DE L'INDEX VECTORIEL (lot 7).
 *
 * POURQUOI CETTE CARTE
 *   La recherche par photo cherche aujourd'hui par mots-clés. L'index vectoriel
 *   permet de chercher un SENS (« ce fauteuil bleu » ≈ « chaise navy »). Il est
 *   livré en socle : c'est ICI qu'on l'alimente, et ici qu'on vérifie qu'il
 *   contient bien des PRODUITS RÉELS.
 *
 * CE QU'ELLE DIT SANS EMBELLIR
 *   * aucun fournisseur de vecteurs → elle le dit et propose la clé à renseigner ;
 *   * migration 78 non exécutée → elle donne le fichier SQL exact ;
 *   * index partiel → elle affiche « X produits indexés sur Y indexables ».
 */

import { useCallback, useEffect, useState } from "react";

import { getAccessToken } from "../../lib/delivery/clientApi";

function formatInt(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number).toLocaleString("fr-FR") : "0";
}

export default function AdminAiEmbeddingsCard() {
  const [status, setStatus] = useState(null);
  const [notice, setNotice] = useAdminNotice(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setNotice({ type: "error", text: "Connectez-vous avec un compte administrateur." });
        return;
      }

      const response = await fetch("/api/admin/ai/embeddings", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        setNotice({
          type: "error",
          text: payload?.error || "État de l'index indisponible.",
        });
        return;
      }

      setStatus(payload.data);
      if (payload.data?.reason) setNotice({ type: "info", text: payload.data.reason });
    } catch {
      setNotice({ type: "error", text: "Serveur injoignable." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function indexBatch() {
    setBusy(true);
    setNotice(null);
    try {
      const token = await getAccessToken();
      const response = await fetch("/api/admin/ai/embeddings", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ limit: 25 }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        setNotice({ type: "error", text: payload?.error || payload?.data?.reason || "Indexation impossible." });
        return;
      }

      const data = payload.data ?? {};
      setNotice({
        type: "success",
        text:
          `${formatInt(data.indexed)} produit(s) indexé(s) · ${formatInt(data.unchanged)} déjà à jour · `
          + `${formatInt(data.examined)} examiné(s).`,
      });
      await load();
    } catch {
      setNotice({ type: "error", text: "Serveur injoignable." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-6">
      <h2 className="font-bold text-gray-900 mb-1">Index de recherche (vecteurs)</h2>
      <p className="text-xs text-gray-500 mb-4">
        L&apos;index ne contient que des produits <strong>réels</strong> du catalogue. Tant qu&apos;il
        est vide, la recherche par mots-clés reste la seule utilisée : l&apos;IA ne devine jamais un
        produit. Un produit dont la fiche n&apos;a pas changé n&apos;est pas repayé.
      </p>

      {notice && (
        <p
          className={`text-xs mb-3 rounded-xl border p-3 ${
            notice.type === "error"
              ? "bg-red-50 border-red-200 text-red-700"
              : notice.type === "success"
                ? "bg-green-50 border-green-200 text-green-700"
                : "bg-blue-50 border-blue-200 text-blue-700"
          }`}
        >
          {notice.text}
        </p>
      )}

      {loading && !status ? (
        <p className="text-sm text-gray-400">Chargement de l&apos;index…</p>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-xl bg-gray-50 p-3">
            <p className="text-[11px] text-gray-500">Produits indexables</p>
            <p className="text-lg font-bold text-gray-900">{formatInt(status?.indexable)}</p>
          </div>
          <div className="rounded-xl bg-gray-50 p-3">
            <p className="text-[11px] text-gray-500">Vecteurs enregistrés</p>
            <p className="text-lg font-bold text-gray-900">{formatInt(status?.indexed)}</p>
          </div>
          <div className="rounded-xl bg-gray-50 p-3">
            <p className="text-[11px] text-gray-500">Fournisseur</p>
            <p className="text-sm font-bold text-gray-900">{status?.provider ?? "aucun"}</p>
          </div>
          <div className="rounded-xl bg-gray-50 p-3">
            <p className="text-[11px] text-gray-500">Modèle</p>
            <p className="text-sm font-bold text-gray-900 truncate">{status?.model ?? "—"}</p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 mt-4">
        <button
          type="button"
          onClick={indexBatch}
          disabled={busy || status?.missingTable === true || !status?.provider}
          className="px-4 py-2.5 bg-orange-500 text-white font-bold rounded-xl text-sm disabled:opacity-50"
        >
          {busy ? "Indexation…" : "Indexer 25 produits"}
        </button>
        <span className="text-[11px] text-gray-400">
          Chaque lot consomme du budget IA (journalisé dans le Centre de contrôle).
        </span>
      </div>
    </div>
  );
}
