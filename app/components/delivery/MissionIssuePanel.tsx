"use client";

/**
 * IBXpress – Livraison : incidents et litiges d'une expédition (§23 à §26).
 *
 * Accessible à l'acheteur, au vendeur, au livreur assigné et à IBXpress : chacun
 * peut déclarer un incident ou ouvrir un litige. AUCUNE responsabilité n'est
 * décidée ici : c'est le support qui tranche, avec une décision écrite.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import type { MissionCasesPayload } from "../../lib/delivery/apiTypes";

const INCIDENT_TYPES = [
  { value: "package_damaged", label: "Colis endommagé" },
  { value: "package_lost", label: "Colis perdu" },
  { value: "delivery_failed", label: "Livraison impossible" },
  { value: "address_issue", label: "Problème d'adresse" },
  { value: "buyer_absent", label: "Client absent" },
  { value: "seller_unavailable", label: "Vendeur indisponible" },
  { value: "payment_issue", label: "Problème de paiement" },
  { value: "other", label: "Autre" },
];

const DISPUTE_CATEGORIES = [
  { value: "not_delivered", label: "Colis non reçu" },
  { value: "not_as_described", label: "Produit non conforme" },
  { value: "damaged", label: "Produit endommagé" },
  { value: "late", label: "Retard de livraison" },
  { value: "wrong_amount", label: "Montant contesté" },
  { value: "driver_conduct", label: "Comportement du livreur" },
  { value: "other", label: "Autre" },
];

const RETURN_ACTION_LABELS = {
  confirm_custody: "Confirmer que j’ai le colis",
  start_return: "Partir vers le vendeur",
  confirm_received: "Confirmer la réception du colis",
} as const;
const RETURN_ACTION_CONFIRMATION = {
  confirm_custody: "Confirmez-vous avoir le colis en main ?",
  start_return: "Confirmez-vous partir avec le colis vers le vendeur ?",
  confirm_received: "Confirmez-vous avoir reçu le colis du livreur ?",
} as const;

interface Props {
  missionId: string;
}

export default function MissionIssuePanel({ missionId }: Props) {
  const [cases, setCases] = useState<MissionCasesPayload | null>(null);
  const [mode, setMode] = useState<"" | "incident" | "dispute">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const [incidentType, setIncidentType] = useState("package_damaged");
  const [incidentDescription, setIncidentDescription] = useState("");
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState("not_delivered");
  const [body, setBody] = useState("");

  const load = useCallback(async () => {
    const result = await deliveryApiFetch<MissionCasesPayload>(
      `/api/delivery/missions/${missionId}/cases`,
    );
    if (result.ok) setCases(result.data);
  }, [missionId]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function submit(payload: Record<string, unknown>) {
    setBusy(true);
    setError("");
    setInfo("");
    try {
      const result = await deliveryApiFetch<Record<string, unknown>>(
        `/api/delivery/missions/${missionId}/cases`,
        { method: "POST", body: JSON.stringify(payload) },
      );

      if (!result.ok) {
        setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
        return;
      }
      setInfo(payload.kind === "return_progress" ? "Étape du retour enregistrée." : "Déclaration enregistrée. Le support IBXpress en est informé.");
      setMode("");
      setIncidentDescription("");
      setSubject("");
      setBody("");
      await load();
    } finally {
      setBusy(false);
    }
  }

  const hasCases =
    (cases?.incidents.length ?? 0) + (cases?.disputes.length ?? 0) + (cases?.returns.length ?? 0) >
    0;

  return (
    <div className="mt-3 border-t border-gray-100 pt-3">
      <p className="text-[11px] font-bold text-gray-700 mb-2">Signaler un problème</p>

      {error && <p className="text-[11px] text-red-600 mb-2">{error}</p>}
      {info && <p className="text-[11px] text-green-700 mb-2">{info}</p>}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setMode(mode === "incident" ? "" : "incident")}
          className="text-[11px] font-bold px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-700 hover:bg-gray-50"
        >
          Déclarer un incident
        </button>
        <button
          type="button"
          onClick={() => setMode(mode === "dispute" ? "" : "dispute")}
          className="text-[11px] font-bold px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-700 hover:bg-gray-50"
        >
          Ouvrir un litige
        </button>
      </div>

      {mode === "incident" && (
        <div className="mt-2 flex flex-col gap-2">
          <select
            value={incidentType}
            onChange={(event) => setIncidentType(event.target.value)}
            className="border border-gray-200 rounded-lg px-2 py-2 text-xs"
          >
            {INCIDENT_TYPES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <textarea
            value={incidentDescription}
            onChange={(event) => setIncidentDescription(event.target.value)}
            rows={2}
            placeholder="Décrivez précisément ce qui s'est passé (obligatoire)"
            className="border border-gray-200 rounded-lg px-3 py-2 text-xs"
          />
          <button
            type="button"
            disabled={busy || incidentDescription.trim().length < 10}
            onClick={() =>
              submit({ kind: "incident", incidentType, description: incidentDescription })
            }
            className="self-start text-[11px] font-bold px-3 py-2 rounded-lg bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50"
          >
            {busy ? "Envoi…" : "Envoyer l'incident"}
          </button>
        </div>
      )}

      {mode === "dispute" && (
        <div className="mt-2 flex flex-col gap-2">
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className="border border-gray-200 rounded-lg px-2 py-2 text-xs"
          >
            {DISPUTE_CATEGORIES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <input
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            placeholder="Objet du litige (obligatoire)"
            className="border border-gray-200 rounded-lg px-3 py-2 text-xs"
          />
          <textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            rows={2}
            placeholder="Expliquez votre demande (facultatif)"
            className="border border-gray-200 rounded-lg px-3 py-2 text-xs"
          />
          <button
            type="button"
            disabled={busy || subject.trim().length < 5}
            onClick={() => submit({ kind: "dispute", subject, category, body })}
            className="self-start text-[11px] font-bold px-3 py-2 rounded-lg bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50"
          >
            {busy ? "Envoi…" : "Ouvrir le litige"}
          </button>
        </div>
      )}

      {hasCases && (
        <div className="mt-3 flex flex-col gap-1">
          {cases?.incidents.map((incident) => (
            <p key={incident.id} className="text-[11px] text-gray-600">
              Incident · {incident.incidentTypeLabel} · {incident.status} · responsable :{" "}
              {incident.responsibleParty}
            </p>
          ))}
          {cases?.disputes.map((dispute) => (
            <p key={dispute.id} className="text-[11px] text-gray-600">
              Litige · {dispute.subject} · {dispute.status}
            </p>
          ))}
          {cases?.returns.map((item) => (
            <div key={item.id} className="rounded-lg border border-orange-100 bg-orange-50 px-3 py-2">
              <p className="text-sm font-semibold text-gray-900">Retour au vendeur · {item.statusLabel ?? item.status}</p>
              <p className="text-xs text-gray-600">{item.reasonLabel}</p>
              {item.allowedActions?.map((action) => (
                <button key={action} type="button" disabled={busy}
                  onClick={() => {
                    if (window.confirm(RETURN_ACTION_CONFIRMATION[action]))
                      void submit({ kind: "return_progress", returnId: item.id, action, confirmed: true });
                  }}
                  className="mt-2 rounded-lg bg-orange-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                  {RETURN_ACTION_LABELS[action]}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
