"use client";

/**
 * IBXpress – IBX AI : ASSISTANT DE FICHE PRODUIT (visible dans le formulaire).
 *
 * POURQUOI CE BLOC EST TOUJOURS AFFICHÉ
 *   L'API de fiche IA existait, mais aucun écran ne l'appelait : le vendeur ne
 *   pouvait donc pas savoir que l'IA était disponible ici. Ce panneau rend la
 *   fonction VISIBLE et UTILISABLE, dès l'ouverture du formulaire (avant même le
 *   premier enregistrement).
 *
 * RÈGLES D'HONNÊTETÉ
 *   * l'IA propose des champs ; elle n'enregistre RIEN toute seule ;
 *   * un champ absent revient en « Information non fournie » et n'est jamais
 *     recopié dans le formulaire ;
 *   * `applyListingFields` ne remplit QUE les champs vides : une description déjà
 *     écrite par le vendeur n'est jamais écrasée ;
 *   * si l'IA refuse (coupée, sans clé, budget), le MOTIF est affiché.
 */

import { useState } from "react";

import {
  LISTING_FIELD_LABELS,
  isUsableListingValue,
} from "../../lib/ai/listingApply";
import { getAccessToken } from "../../lib/delivery/clientApi";
import AiStatusPill, { useAiStatus } from "./AiStatusPill";

/** Libellés lisibles des champs renvoyés par l'IA. */
const FIELD_LABELS = LISTING_FIELD_LABELS;

/**
 * Ré-exporté pour les écrans qui importaient la règle depuis ce fichier : la
 * logique vit dans `lib/ai/listingApply.ts` (pure, testée, sans React).
 */
export { applyListingFields, isUsableListingValue } from "../../lib/ai/listingApply";

export default function AiListingPanel({ onApply, disabled = false }) {
  const { status } = useAiStatus();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [draft, setDraft] = useState(null);
  const [open, setOpen] = useState(false);

  async function prepare() {
    const value = text.trim();
    if (value.length < 10) {
      setNotice({
        type: "error",
        text: "Décrivez le produit en quelques mots (au moins une phrase courte).",
      });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setNotice({ type: "error", text: "Connectez-vous pour utiliser l'assistant de fiche." });
        return;
      }

      const response = await fetch("/api/ai/listing", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ text: value, surface: "web" }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        setNotice({ type: "error", text: payload?.error || "Assistant de fiche indisponible." });
        return;
      }

      const data = payload.data ?? {};
      if (data.status !== "ok" || !data.draft) {
        setNotice({ type: "info", text: data.reason || "Aucune proposition n'a pu être produite." });
        return;
      }

      setDraft(data.draft);
      setNotice({
        type: "info",
        text: "Proposition prête : vérifiez chaque champ. Rien n'est inventé, et rien n'est enregistré sans vous.",
      });
    } catch {
      setNotice({ type: "error", text: "Serveur injoignable." });
    } finally {
      setBusy(false);
    }
  }

  function apply() {
    if (!draft) return;
    const result = onApply?.(draft.fields) ?? null;
    const applied = result?.applied ?? [];
    const skipped = result?.skipped ?? [];

    setNotice({
      type: "info",
      text:
        (applied.length > 0
          ? `Appliqué : ${applied.join(", ")}.`
          : "Rien à appliquer : ces champs étaient déjà remplis.")
        + (skipped.length > 0 ? ` Conservé (déjà saisi) : ${skipped.join(", ")}.` : "")
        + " Relisez avant d'enregistrer.",
    });
    setDraft(null);
    setOpen(false);
  }

  const entries = draft ? Object.entries(draft.fields ?? {}) : [];

  return (
    <section className="rounded-2xl border border-orange-100 bg-gradient-to-b from-orange-50/70 to-white p-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-bold text-gray-900">
            <span className="material-icons text-base text-orange-500" aria-hidden="true">
              auto_awesome
            </span>
            Préparer la fiche avec l&apos;IA
          </h3>
          <p className="mt-0.5 text-[11px] text-gray-500">
            Décrivez le produit en une phrase (prix, état, couleur, livraison…) : IBX AI propose le titre, la
            catégorie, les attributs, le prix barré, le poids et une description soignée. Vous vérifiez, puis vous
            appliquez.
          </p>
        </div>
        <AiStatusPill status={status} task="listing" />
      </div>

      <div className="mt-3 flex flex-col gap-2">
        <textarea
          rows={2}
          value={text}
          onChange={(event) => setText(event.target.value)}
          disabled={disabled || busy}
          placeholder="Ex. : iPhone 13 128 Go noir, batterie 88 %, utilisé mais propre, avec chargeur"
          className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 resize-none bg-white"
        />
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void prepare()}
            disabled={disabled || busy}
            className="px-3 py-2 rounded-xl bg-orange-500 text-white text-xs font-bold disabled:opacity-50"
          >
            {busy ? "IBX AI prépare…" : "Proposer une fiche"}
          </button>
          {status?.enabled !== true && (
            <span className="text-[11px] text-gray-500">
              L&apos;IA est coupée : activez-la dans /admin &gt; Centre de contrôle IA.
            </span>
          )}
        </div>
      </div>

      {notice && (
        <p className={`mt-2 text-[11px] ${notice.type === "error" ? "text-red-600" : "text-gray-600"}`}>
          {notice.text}
        </p>
      )}

      {draft && (
        <div className="mt-3 rounded-xl border border-gray-200 bg-white p-3">
          <button
            type="button"
            onClick={() => setOpen((current) => !current)}
            className="flex w-full items-center gap-2 text-left text-[11px] font-bold text-gray-700"
          >
            <span className="material-icons text-sm" aria-hidden="true">
              {open ? "expand_less" : "expand_more"}
            </span>
            Voir les {entries.length} champ(s) proposés
          </button>

          {open && (
            <ul className="mt-2 space-y-1">
              {entries.map(([key, value]) => {
                const usable = isUsableListingValue(value);
                return (
                  <li key={key} className="flex gap-2 text-[11px]">
                    <span className="w-24 shrink-0 font-semibold text-gray-500">
                      {FIELD_LABELS[key] ?? key}
                    </span>
                    <span className={usable ? "text-gray-800" : "italic text-amber-600"}>
                      {String(value)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          {(draft.missing ?? []).length > 0 && (
            <p className="mt-2 text-[11px] text-amber-700">
              À compléter par vous : {(draft.missing ?? []).join(", ")} — l&apos;IA ne les connaît pas.
            </p>
          )}
          {(draft.estimations ?? []).length > 0 && (
            <p className="mt-1 text-[11px] text-orange-700">
              Estimation IA (valeur de marché, pas une donnée de vous) :{" "}
              {(draft.estimations ?? []).map((key) => FIELD_LABELS[key] ?? key).join(", ")}. À vérifier avant
              d&apos;appliquer.
            </p>
          )}
          {(draft.dropped ?? []).length > 0 && (
            <p className="mt-1 text-[11px] text-gray-500">
              Ignoré (hors format IBXpress) : {(draft.dropped ?? []).join(", ")}.
            </p>
          )}

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={apply}
              disabled={disabled}
              className="px-3 py-2 rounded-xl border border-orange-200 text-orange-700 text-xs font-bold disabled:opacity-50"
            >
              Appliquer au formulaire
            </button>
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="text-xs text-gray-500 hover:text-gray-700"
            >
              Ignorer
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
