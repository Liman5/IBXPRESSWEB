"use client";

/**
 * IBXpress – Livraison : incidents et litiges (administration, §23 à §26).
 * Aucune responsabilité automatique : l'attribution exige une décision écrite.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import type { AdminCasesResponse } from "../../lib/delivery/apiTypes";
import {
  DISPUTE_CATEGORIES,
  DISPUTE_FLOW,
  DISPUTE_STATUS_LABELS,
  RETURN_FLOW,
  RETURN_REASONS,
  RETURN_STATUS_LABELS,
  RESPONSIBLE_PARTIES,
  RESPONSIBLE_PARTY_LABELS,
  type ResponsibleParty,
  type DisputeStatus,
  type ReturnStatus,
} from "../../lib/delivery/casePolicy";

const PARTIES = RESPONSIBLE_PARTIES;
const SECTIONS = [
  ["incidents", "Signalements"],
  ["disputes", "Litiges"],
  ["returns", "Retours"],
  ["tracking", "Alertes GPS"],
] as const;
type Section = (typeof SECTIONS)[number][0];
type Incident = AdminCasesResponse["incidents"][number];

function partyLabel(party: string) {
  return RESPONSIBLE_PARTY_LABELS[party as ResponsibleParty] ?? "À déterminer";
}

function incidentStatusLabel(status: string) {
  if (status === "open") return "À examiner";
  if (status === "resolved") return "Résolu";
  if (status === "closed") return "Clôturé";
  return "En cours";
}

function groupTracking(incidents: Incident[]) {
  const groups = new Map<string, Incident[]>();
  for (const incident of incidents) {
    const group = groups.get(incident.deliveryId) ?? [];
    group.push(incident);
    groups.set(incident.deliveryId, group);
  }
  return Array.from(groups.values());
}

interface DisputeDraft {
  status: string;
  resolution: string;
  responsibleParty: string;
  financialImpact: string;
}

function formatDateTime(value: string): string {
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

function disputeCategoryLabel(category: string): string {
  return DISPUTE_CATEGORIES[category] ?? category;
}

function disputeStatusLabel(status: string): string {
  return DISPUTE_STATUS_LABELS[status as DisputeStatus] ?? status;
}

function returnStatusLabel(status: string): string {
  return RETURN_STATUS_LABELS[status as ReturnStatus] ?? status;
}

export default function AdminCasesPanel() {
  const [section, setSection] = useState<Section>("incidents");
  const [showHistory, setShowHistory] = useState(false);
  const [data, setData] = useState<AdminCasesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [parties, setParties] = useState<Record<string, string>>({});
  /** Brouillons de décision par litige (statut suivant, décision, responsable, impact). */
  const [disputes, setDisputes] = useState<Record<string, DisputeDraft>>({});
  /** Message en cours de rédaction par litige. */
  const [messages, setMessages] = useState<Record<string, string>>({});
  /** Formulaire de création d'un retour. */
  const [returnForm, setReturnForm] = useState({
    deliveryId: "",
    reason: "damaged",
    notes: "",
  });

  const load = useCallback(async () => {
    setError("");
    const result = await deliveryApiFetch<AdminCasesResponse>("/api/delivery/admin/cases");
    if (result.ok) setData(result.data);
    else setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(key: string, payload: Record<string, unknown>) {
    setBusy(key);
    setError("");
    setInfo("");
    try {
      const result = await deliveryApiFetch<Record<string, unknown>>(
        "/api/delivery/admin/cases",
        { method: "POST", body: JSON.stringify(payload) },
      );

      if (!result.ok) {
        setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
        return;
      }
      setInfo("Décision enregistrée.");
      await load();
    } finally {
      setBusy("");
    }
  }

  /** Brouillon de décision d'un litige, initialisé depuis le dossier réel. */
  function draftOf(dispute: AdminCasesResponse["disputes"][number]): DisputeDraft {
    return (
      disputes[dispute.id] ?? {
        status: DISPUTE_FLOW[dispute.status as DisputeStatus]?.[0] ?? dispute.status,
        resolution: dispute.resolution ?? "",
        responsibleParty: dispute.responsibleParty ?? "unknown",
        financialImpact:
          dispute.financialImpact === null ? "" : String(dispute.financialImpact),
      }
    );
  }

  function updateDisputeDraft(
    dispute: AdminCasesResponse["disputes"][number],
    patch: Partial<DisputeDraft>,
  ) {
    setDisputes((previous) => ({
      ...previous,
      [dispute.id]: { ...draftOf(dispute), ...patch },
    }));
  }

  /** Décision de litige (§26) : statut suivant + décision écrite + responsable. */
  async function saveDispute(dispute: AdminCasesResponse["disputes"][number]) {
    const draft = draftOf(dispute);
    await act(`dispute-${dispute.id}`, {
      action: "resolve_dispute",
      disputeId: dispute.id,
      status: draft.status,
      resolution: draft.resolution,
      responsibleParty: draft.responsibleParty,
      financialImpact: draft.financialImpact === "" ? null : Number(draft.financialImpact),
    });
  }

  async function sendDisputeMessage(dispute: AdminCasesResponse["disputes"][number]) {
    const body = (messages[dispute.id] ?? "").trim();
    if (body.length === 0) {
      setError("Saisissez un message avant de l'envoyer.");
      return;
    }
    await act(`note-${dispute.id}`, { action: "add_note", disputeId: dispute.id, body });
    setMessages((previous) => ({ ...previous, [dispute.id]: "" }));
  }

  async function moveReturn(returnId: string, to: string) {
    await act(`return-${returnId}`, { action: "advance_return", returnId, to });
  }

  async function createReturn() {
    const deliveryId = returnForm.deliveryId.trim();
    if (deliveryId.length === 0) {
      setError("Indiquez l'identifiant de l'expédition concernée.");
      return;
    }
    await act("create-return", {
      action: "create_return",
      deliveryId,
      reason: returnForm.reason,
      notes: returnForm.notes.trim() || null,
    });
    setReturnForm({ deliveryId: "", reason: returnForm.reason, notes: "" });
  }

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-gray-100 p-6 text-sm text-gray-500">
        Chargement des dossiers…
      </div>
    );
  }

  const incidentRows = data?.incidents ?? [];
  const visibleIncidents = incidentRows.filter(
    (incident) => showHistory || !["resolved", "closed"].includes(incident.status),
  );
  const trackingGroups = groupTracking(data?.trackingAlerts ?? []);
  const counts = {
    incidents: incidentRows.filter((incident) => !["resolved", "closed"].includes(incident.status)).length,
    disputes: data?.disputes.length ?? 0,
    returns: data?.returns.length ?? 0,
    tracking: trackingGroups.length,
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-2xl border border-gray-200 bg-white p-5">
        <h2 className="text-lg font-bold text-gray-900">Incidents et litiges</h2>
        <p className="mt-1 text-sm text-gray-600">Traitez les dossiers de livraison sans les confondre avec les alertes de suivi.</p>
        <nav aria-label="Dossiers de livraison" className="mt-4 flex flex-wrap gap-2">
          {SECTIONS.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={section === key}
              onClick={() => setSection(key)}
              className={section === key
                ? "rounded-lg bg-orange-100 px-3 py-2 text-sm font-semibold text-orange-900"
                : "rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"}>
              {label}{data ? " (" + counts[key] + ")" : ""}
            </button>
          ))}
        </nav>
      </div>
      {((section === "incidents" && data?.incidents.length === 200) ||
        (section === "tracking" && data?.trackingAlerts.length === 200)) && (
        <p className="text-sm text-gray-600">Les compteurs portent sur les 200 enregistrements les plus récents de cette rubrique.</p>
      )}
      {error && (
        <p className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
          {error}
        </p>
      )}
      {info && (
        <p className="text-xs text-green-700 bg-green-50 border border-green-100 rounded-xl px-3 py-2">
          {info}
        </p>
      )}

      {section === "incidents" && (
        <section className="rounded-2xl border border-gray-200 bg-white p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-gray-900">Signalements de livraison</h3>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={showHistory} onChange={(event) => setShowHistory(event.target.checked)} />
              Inclure les dossiers traités
            </label>
          </div>
          {data && visibleIncidents.length === 0 && (
            <p className="text-sm text-gray-600">{showHistory ? "Aucun signalement." : "Aucun signalement à examiner."}</p>
          )}
          <ul className="divide-y divide-gray-100">
            {visibleIncidents.map((incident) => (
              <li key={incident.id} className="py-3">
                <details className="rounded-xl border border-gray-200 p-3">
                  <summary className="cursor-pointer text-sm text-gray-800">
                    <strong>{incident.incidentTypeLabel}</strong>
                    <span className="ml-2 rounded-md bg-gray-100 px-2 py-1 text-xs font-semibold">{incidentStatusLabel(incident.status)}</span>
                    <span className="mt-1 block text-xs text-gray-600">Mission #{incident.deliveryId.slice(0, 8)} · {formatDateTime(incident.createdAt)}</span>
                  </summary>
                  <p className="mt-3 text-sm text-gray-700">{incident.description}</p>
                  <p className="mt-1 text-xs text-gray-600">Responsabilité : {partyLabel(incident.responsibleParty)}</p>
                  {incident.resolution && <p className="mt-1 text-sm text-gray-700">Décision : {incident.resolution}</p>}
                  {!["resolved", "closed"].includes(incident.status) && (
                    <div className="mt-3">
                      <p className="mb-2 text-xs text-gray-600">Choisir une partie désigne un responsable. Une décision écrite et des preuves sont nécessaires.</p>
                      <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    value={notes[incident.id] ?? ""}
                    onChange={(event) =>
                      setNotes((current) => ({ ...current, [incident.id]: event.target.value }))
                    }
                    placeholder="Décision écrite (obligatoire si responsabilité désignée)"
                    className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-xs"
                  />
                  <select
                    value={parties[incident.id] ?? "unknown"}
                    onChange={(event) =>
                      setParties((current) => ({ ...current, [incident.id]: event.target.value }))
                    }
                    className="border border-gray-200 rounded-lg px-2 py-2 text-xs"
                  >
                    {PARTIES.map((party) => (
                      <option key={partyLabel(party)} value={partyLabel(party)}>
                        {partyLabel(party)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busy === incident.id}
                    onClick={() =>
                      act(incident.id, {
                        action: "resolve_incident",
                        incidentId: incident.id,
                        resolution: notes[incident.id] ?? "",
                        responsibleParty: parties[incident.id] ?? "unknown",
                        evidence:
                          Object.keys(incident.evidence ?? {}).length > 0
                            ? incident.evidence
                            : undefined,
                      })
                    }
                    className="shrink-0 text-xs font-bold px-3 py-2 rounded-lg bg-green-50 text-green-700 hover:bg-green-100 disabled:opacity-50"
                  >
                    Enregistrer la décision
                  </button>
                      </div>
                    </div>
                  )}
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}

      {section === "tracking" && (
        <section className="rounded-2xl border border-gray-200 bg-white p-5">
          <h3 className="font-bold text-gray-900">Alertes techniques GPS</h3>
          <p className="mb-4 mt-1 text-sm text-gray-600">Les remontées automatiques sont regroupées par mission. Une coupure GPS ne désigne aucun responsable.</p>
          {data && trackingGroups.length === 0 && <p className="text-sm text-gray-600">Aucune alerte GPS.</p>}
          <ul className="space-y-2">
            {trackingGroups.map((group) => (
              <li key={group[0].deliveryId}>
                <details className="rounded-xl border border-gray-200 px-4 py-3">
                  <summary className="cursor-pointer text-sm font-semibold text-gray-800">
                    Mission #{group[0].deliveryId.slice(0, 8)} · {group.length} {group.length === 1 ? "alerte" : "alertes"}
                    <span className="mt-1 block text-xs font-normal text-gray-600">Dernière remontée : {formatDateTime(group[0].createdAt)}</span>
                  </summary>
                  <ul className="mt-3 space-y-2 border-t border-gray-100 pt-3 text-sm text-gray-700">
                    {group.map((incident) => (
                      <li key={incident.id}>
                        {formatDateTime(incident.createdAt)} · {incident.description || "Position indisponible"}
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* LITIGES (§26) : absents avant ce correctif — l'administration ne voyait
          ni la plainte du client, ni les échanges, ni les décisions à prendre. */}
      {section === "disputes" && <div className="bg-white rounded-2xl border border-gray-100 p-5">
        <h2 className="text-sm font-bold text-gray-900 mb-3">
          Litiges ({data?.disputes.length ?? 0})
        </h2>
        <a className="text-sm text-orange-700 underline" href="/trust?category=Assistance">Règles de médiation et de recours</a>
        {data && data.disputes.length === 0 && (
          <p className="text-sm text-gray-500">Aucun litige enregistré.</p>
        )}

        <div className="flex flex-col gap-3">
          {data?.disputes.map((dispute) => {
            const nextStatuses = DISPUTE_FLOW[dispute.status as DisputeStatus] ?? [];
            const closed = ["closed", "resolved", "rejected"].includes(dispute.status);

            return (
              <div key={dispute.id} className="border border-gray-100 rounded-xl px-4 py-3">
                <p className="text-xs font-bold text-gray-900">
                  {disputeCategoryLabel(dispute.category)} ·{" "}
                  {disputeStatusLabel(dispute.status)} · ouvert par {dispute.openerRole === "admin" ? "Assistance" : partyLabel(dispute.openerRole)} ·
                  responsable : {partyLabel(dispute.responsibleParty)}
                </p>
                <p className="text-sm text-gray-800 mt-1">{dispute.subject}</p>
                <a className="inline-block mt-1 text-sm font-semibold text-orange-700" href={"/trust/mediation?id="+dispute.id}>Accéder à la médiation</a>
                <p className="text-[11px] text-gray-400 mt-1">
                  Expédition #{dispute.deliveryId.slice(0, 8)} · déposé le{" "}
                  {formatDateTime(dispute.createdAt)}
                  {dispute.resolvedAt ? ` · traité le ${formatDateTime(dispute.resolvedAt)}` : ""}
                  {dispute.financialImpact !== null
                    ? ` · impact financier ${dispute.financialImpact.toLocaleString("fr-FR")}`
                    : ""}
                </p>

                {dispute.resolution && (
                  <p className="text-xs text-green-700 bg-green-50 border border-green-100 rounded-lg px-3 py-2 mt-2">
                    Décision : {dispute.resolution}
                  </p>
                )}

                <div className="mt-3 border-t border-gray-100 pt-2">
                  <p className="text-[11px] font-bold text-gray-600 mb-1">
                    Échanges ({dispute.notes.length})
                  </p>
                  {dispute.notes.length === 0 && (
                    <p className="text-[11px] text-gray-400">Aucun message pour ce dossier.</p>
                  )}
                  <ul className="flex flex-col gap-1">
                    {dispute.notes.map((note) => (
                      <li key={note.id} className="text-[11px] text-gray-600">
                        <span className="font-bold text-gray-700">{note.authorRole}</span> ·{" "}
                        {formatDateTime(note.createdAt)} — {note.body}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2 flex flex-col sm:flex-row gap-2">
                    <input
                      value={messages[dispute.id] ?? ""}
                      onChange={(event) =>
                        setMessages((previous) => ({
                          ...previous,
                          [dispute.id]: event.target.value,
                        }))
                      }
                      placeholder="Ajouter un message au dossier"
                      className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      disabled={busy === `note-${dispute.id}`}
                      onClick={() => sendDisputeMessage(dispute)}
                      className="shrink-0 text-xs font-bold px-3 py-2 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                    >
                      Envoyer
                    </button>
                  </div>
                </div>

                {!closed && (
                  <div className="mt-3 border-t border-gray-100 pt-3 flex flex-col gap-2">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select
                        value={draftOf(dispute).status}
                        onChange={(event) =>
                          updateDisputeDraft(dispute, { status: event.target.value })
                        }
                        className="border border-gray-200 rounded-lg px-2 py-2 text-xs"
                      >
                        {nextStatuses.length === 0 && (
                          <option value={dispute.status}>
                            {disputeStatusLabel(dispute.status)}
                          </option>
                        )}
                        {nextStatuses.map((status) => (
                          <option key={status} value={status}>
                            {disputeStatusLabel(status)}
                          </option>
                        ))}
                      </select>
                      <select
                        value={draftOf(dispute).responsibleParty}
                        onChange={(event) =>
                          updateDisputeDraft(dispute, { responsibleParty: event.target.value })
                        }
                        className="border border-gray-200 rounded-lg px-2 py-2 text-xs"
                      >
                        {PARTIES.map((party) => (
                          <option key={partyLabel(party)} value={partyLabel(party)}>
                            {partyLabel(party)}
                          </option>
                        ))}
                      </select>
                      <input
                        value={draftOf(dispute).financialImpact}
                        onChange={(event) =>
                          updateDisputeDraft(dispute, { financialImpact: event.target.value })
                        }
                        placeholder="Impact financier (FCFA)"
                        inputMode="numeric"
                        className="w-44 border border-gray-200 rounded-lg px-3 py-2 text-xs"
                      />
                    </div>
                    <textarea
                      value={draftOf(dispute).resolution}
                      onChange={(event) =>
                        updateDisputeDraft(dispute, { resolution: event.target.value })
                      }
                      placeholder="Décision écrite (10 caractères minimum pour « Résolu » ou « Rejeté »)"
                      rows={2}
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs"
                    />
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={busy === `dispute-${dispute.id}`}
                        onClick={() => saveDispute(dispute)}
                        className="text-xs font-bold px-4 py-2 rounded-lg bg-green-500 text-white hover:bg-green-600 disabled:opacity-50"
                      >
                        Enregistrer la décision
                      </button>
                      <span className="text-[11px] text-gray-400">
                        Transitions autorisées :{" "}
                        {nextStatuses.length === 0
                          ? "aucune"
                          : nextStatuses.map((status) => disputeStatusLabel(status)).join(" · ")}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>}

      {/* RETOURS (§25) : même absence — le support ne pouvait ni voir ni faire
          progresser un retour, alors que l'API le permettait déjà. */}
      {section === "returns" && <div className="bg-white rounded-2xl border border-gray-100 p-5">
        <h2 className="text-sm font-bold text-gray-900 mb-3">
          Retours ({data?.returns.length ?? 0})
        </h2>
        {data && data.returns.length === 0 && (
          <p className="text-sm text-gray-500">Aucun retour enregistré.</p>
        )}

        <div className="flex flex-col gap-3">
          {data?.returns.map((record) => {
            const nextStatuses = RETURN_FLOW[record.status as ReturnStatus] ?? [];

            return (
              <div key={record.id} className="border border-gray-100 rounded-xl px-4 py-3">
                <p className="text-xs font-bold text-gray-900">
                  {record.reasonLabel} · {returnStatusLabel(record.status)}
                  {record.feeAmount !== null
                    ? ` · frais ${record.feeAmount.toLocaleString("fr-FR")} ${record.currency}`
                    : ""}
                </p>
                <p className="text-[11px] text-gray-400 mt-1">
                  Expédition #{record.deliveryId.slice(0, 8)} · créé le{" "}
                  {formatDateTime(record.createdAt)}
                </p>
                {record.notes && (
                  <p className="text-[11px] text-gray-600 mt-1">Notes : {record.notes}</p>
                )}
                {nextStatuses.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {nextStatuses.map((status) => (
                      <button
                        key={status}
                        type="button"
                        disabled={busy === `return-${record.id}`}
                        onClick={() => moveReturn(record.id, status)}
                        className="text-xs font-bold px-3 py-2 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                      >
                        {returnStatusLabel(status)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-4 border-t border-gray-100 pt-3">
          <p className="text-[11px] font-bold text-gray-600 mb-2">
            Ouvrir un retour sur une expédition
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={returnForm.deliveryId}
              onChange={(event) =>
                setReturnForm((previous) => ({ ...previous, deliveryId: event.target.value }))
              }
              placeholder="Identifiant de l'expédition (UUID)"
              className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-xs"
            />
            <select
              value={returnForm.reason}
              onChange={(event) =>
                setReturnForm((previous) => ({ ...previous, reason: event.target.value }))
              }
              className="border border-gray-200 rounded-lg px-2 py-2 text-xs"
            >
              {Object.entries(RETURN_REASONS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <input
              value={returnForm.notes}
              onChange={(event) =>
                setReturnForm((previous) => ({ ...previous, notes: event.target.value }))
              }
              placeholder="Notes (facultatif)"
              className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-xs"
            />
            <button
              type="button"
              disabled={busy === "create-return"}
              onClick={createReturn}
              className="shrink-0 text-xs font-bold px-3 py-2 rounded-lg bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50"
            >
              Créer le retour
            </button>
          </div>
        </div>
      </div>}
    </div>
  );
}
