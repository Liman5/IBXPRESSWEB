"use client";

import {useAdminNotice} from "./AdminSaveFeedback";
/**
 * IBXpress – Administration : taux de change des devises (§30, migration 64).
 *
 * CE QUE FAIT CET ÉCRAN
 *   L'administration ajuste, pour chaque devise, COMBIEN DE FCFA VAUT 1 UNITÉ
 *   (« 1 USD = 623,16 FCFA »). Le site web et l'application mobile lisent ces taux
 *   au démarrage : une modification ici s'applique partout, sans republication.
 *
 * CE QU'IL NE FAIT PAS
 *   Il ne change aucun montant enregistré. Le FCFA reste la devise de référence
 *   (migration 63) : les commandes, factures et tarifs restent stockés en FCFA, et
 *   ces taux ne servent qu'à l'AFFICHAGE. Le FCFA lui-même est verrouillé à 1.
 *
 * Une saisie invalide est refusée par le serveur avant toute écriture : un taux
 * faux afficherait des prix faux à tous les acheteurs.
 */

import { useCallback, useEffect, useMemo, useState } from "react";

import { getAccessToken } from "../../lib/delivery/clientApi";
import { applyCurrencyRates, formatPrice } from "../../lib/currency";

/** Devise de référence : son taux est figé à 1. */
const BASE = "XOF";

/** Libellé d'un taux : « 623,16 FCFA » (jusqu'à 6 décimales, sans arrondi trompeur). */
function rateLabel(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  return `${number.toLocaleString("fr-FR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 6,
  })} FCFA`;
}

export default function AdminCurrencyPanel() {
  const [rates, setRates] = useState([]);
  /** Brouillons : `{ USD: { xofPerUnit: "700", label: "…" } }` — seuls les champs touchés. */
  const [drafts, setDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useAdminNotice(null);

  const load = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setNotice({ type: "error", text: "Connectez-vous avec un compte administrateur." });
        return;
      }

      const response = await fetch("/api/admin/currency", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        const message = payload?.error || "Chargement des taux impossible.";
        setNotice({
          type: "error",
          text: /currency_rates|does not exist/i.test(message)
            ? "La table des taux n'existe pas encore : exécutez la migration prisma/sql/64_currency_rates.sql."
            : message,
        });
        return;
      }

      setRates(payload.data?.rates ?? []);
      setDrafts({});
    } catch {
      setNotice({ type: "error", text: "Serveur injoignable." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** Lignes réellement modifiées : on n'enregistre que celles-là. */
  const changed = useMemo(
    () => Object.entries(drafts).filter(([, patch]) => Object.keys(patch).length > 0),
    [drafts],
  );

  function edit(code, field, value) {
    setDrafts((current) => ({ ...current, [code]: { ...(current[code] ?? {}), [field]: value } }));
    setNotice(null);
  }

  function currentValue(rate, field) {
    const draft = drafts[rate.code];
    if (draft && draft[field] !== undefined) return draft[field];
    if (field === "xofPerUnit") return String(rate.xofPerUnit);
    if (field === "label") return rate.label;
    if (field === "symbol") return rate.symbol;
    if (field === "decimals") return String(rate.decimals);
    if (field === "isActive") return rate.isActive;
    return "";
  }

  async function save() {
    if (changed.length === 0) return;

    setBusy(true);
    setNotice(null);

    try {
      const payloadRates = [];
      const missing = [];

      for (const [code, patch] of changed) {
        const body = { code };

        if (patch.xofPerUnit !== undefined) {
          const value = Number(String(patch.xofPerUnit).replace(",", "."));
          if (!Number.isFinite(value) || value <= 0) {
            missing.push(code);
            continue;
          }
          body.xofPerUnit = value;
        }
        if (patch.label !== undefined) body.label = patch.label;
        if (patch.symbol !== undefined) body.symbol = patch.symbol;
        if (patch.decimals !== undefined) body.decimals = Number(patch.decimals);
        if (patch.isActive !== undefined) body.isActive = patch.isActive;

        payloadRates.push(body);
      }

      if (missing.length > 0) {
        setNotice({
          type: "error",
          text: `Taux invalide (doit être un nombre supérieur à 0) : ${missing.join(", ")}.`,
        });
        return;
      }

      const token = await getAccessToken();
      const response = await fetch("/api/admin/currency", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ rates: payloadRates }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        setNotice({ type: "error", text: payload?.error || "Enregistrement impossible." });
        return;
      }

      const saved = payload.data?.rates ?? [];
      setRates(saved);
      setDrafts({});

      /**
       * Les taux sont appliqués IMMÉDIATEMENT dans cette session : l'écran
       * d'administration affiche la même valeur que ce que verront les acheteurs,
       * sans attendre un rechargement de page.
       */
      applyCurrencyRates(saved);

      setNotice({
        type: "success",
        text:
          payload.data?.message ||
          `${payload.data?.updated ?? saved.length} taux enregistré(s).`,
      });
    } catch {
      setNotice({ type: "error", text: "Serveur injoignable : aucun taux enregistré." });
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <p className="text-sm text-gray-500">Chargement des taux…</p>;
  }

  return (
    <div className="flex flex-col gap-5">
      {notice && (
        <p
          className={`flex items-start gap-2 text-sm rounded-xl px-4 py-3 border ${
            notice.type === "success"
              ? "bg-green-50 border-green-200 text-green-800"
              : "bg-red-50 border-red-200 text-red-700"
          }`}
        >
          <span className="material-icons text-base" aria-hidden="true">
            {notice.type === "success" ? "check_circle" : "error_outline"}
          </span>
          <span className="flex-1">{notice.text}</span>
        </p>
      )}

      <div className="bg-white rounded-2xl border border-gray-100 p-6">
        <h2 className="font-bold text-gray-900 mb-1">Taux de conversion des devises</h2>
        <p className="text-xs text-gray-500 mb-2">
          Chaque taux indique <strong>combien de FCFA vaut 1 unité</strong> de la devise
          (exemple : 1 USD = 623,16 FCFA). Modifiez la valeur puis enregistrez : le site et
          l&apos;application mobile utilisent aussitôt les nouveaux taux.
        </p>
        <p className="text-xs text-gray-400 mb-5">
          Le <strong>FCFA</strong> est la devise de référence : les montants enregistrés
          (produits, commandes, factures) restent en FCFA — ces taux ne servent qu&apos;à
          l&apos;affichage. Une devise décochée disparaît des sélecteurs sans perdre son taux.
        </p>

        {rates.length === 0 ? (
          <p className="text-sm text-gray-500">Aucune devise enregistrée.</p>
        ) : (
          <div className="flex flex-col gap-3">
            {rates.map((rate) => {
              const isBase = rate.code === BASE;
              const value = currentValue(rate, "xofPerUnit");
              const preview = Number(String(value).replace(",", "."));

              return (
                <div
                  key={rate.code}
                  className={`border rounded-xl p-4 ${
                    isBase ? "bg-orange-50 border-orange-100" : "border-gray-100"
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-extrabold text-gray-900 w-14">{rate.code}</span>

                    <input
                      value={currentValue(rate, "label")}
                      onChange={(event) => edit(rate.code, "label", event.target.value)}
                      placeholder="Nom de la devise"
                      className="flex-1 min-w-[10rem] border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                    />

                    <input
                      value={currentValue(rate, "symbol")}
                      onChange={(event) => edit(rate.code, "symbol", event.target.value)}
                      placeholder="Symbole"
                      className="w-20 border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                    />

                    <div className="flex items-center gap-2">
                      <span className="text-xs text-gray-500">1 {rate.code} =</span>
                      <input
                        type="number"
                        min="0"
                        step="0.000001"
                        value={value}
                        disabled={isBase}
                        onChange={(event) => edit(rate.code, "xofPerUnit", event.target.value)}
                        className={`w-32 border rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 ${
                          isBase ? "bg-gray-100 text-gray-500 border-gray-200" : "border-gray-200"
                        }`}
                      />
                      <span className="text-xs font-semibold text-gray-600">FCFA</span>
                    </div>

                    <input
                      type="number"
                      min="0"
                      max="4"
                      step="1"
                      value={currentValue(rate, "decimals")}
                      onChange={(event) => edit(rate.code, "decimals", event.target.value)}
                      title="Nombre de décimales affichées"
                      className="w-16 border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                    />

                    <label className="flex items-center gap-2 text-xs text-gray-600">
                      <input
                        type="checkbox"
                        checked={currentValue(rate, "isActive") === true}
                        onChange={(event) => edit(rate.code, "isActive", event.target.checked)}
                        className="w-4 h-4 accent-orange-500"
                      />
                      Proposée
                    </label>
                  </div>

                  <p className="text-[11px] text-gray-500 mt-2">
                    {isBase
                      ? "Devise de référence : taux figé à 1 (les montants sont enregistrés en FCFA)."
                      : `Aperçu : 1 ${rate.code} = ${rateLabel(preview)} · 100 000 FCFA ≈ ${
                          Number.isFinite(preview) && preview > 0
                            ? formatPrice(100000 / preview, rate.code)
                            : "—"
                        }`}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 mt-5">
          <button
            type="button"
            onClick={save}
            disabled={busy || changed.length === 0}
            className="px-4 py-2.5 bg-orange-500 text-white font-bold rounded-xl text-sm disabled:opacity-50"
          >
            {busy ? "Enregistrement…" : `Enregistrer${changed.length > 0 ? ` (${changed.length})` : ""}`}
          </button>

          {changed.length > 0 && (
            <button
              type="button"
              onClick={() => setDrafts({})}
              disabled={busy}
              className="px-4 py-2.5 border border-gray-200 text-gray-600 font-semibold rounded-xl text-sm"
            >
              Annuler les modifications
            </button>
          )}

          <span className="text-xs text-gray-400">Seules les lignes modifiées sont envoyées.</span>
        </div>
      </div>
    </div>
  );
}
