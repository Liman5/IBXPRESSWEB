"use client";

/**
 * IBXpress – Livraison : incidents et litiges (administration, §23 à §26).
 * Aucune responsabilité automatique : l'attribution exige une décision écrite.
 */

import { useCallback, useEffect, useState } from "react";
import {notifyAdminResult} from "../admin/AdminSaveFeedback";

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
const RETURN_NOTE_TEMPLATES = [
  { label: "Incident de transport", text: "Retour au vendeur demandé à la suite d’un incident de transport. Confirmer la remise au vendeur avant de clôturer le retour." },
  { label: "Client injoignable", text: "Le client n’a pas pu être joint à l’arrivée. Organiser le retour au vendeur et consigner la confirmation de remise." },
  { label: "Colis endommagé", text: "Dommage signalé sur le colis. Demander une photo avant le retour si possible, puis noter l’état du colis lors de la remise au vendeur." },
  { label: "Nouvelle livraison à envisager", text: "Après réception du colis par le vendeur, vérifier si une nouvelle livraison est possible avec l’acheteur. Ne pas relancer avant confirmation du retour." },
] as const;
const SECTIONS = [
  ["incidents", "Signalements"],
  ["disputes", "Litiges"],
  ["returns", "Retours"],
  ["tracking", "Alertes GPS"],
] as const;
type Section = (typeof SECTIONS)[number][0];
type TrackingAlert = AdminCasesResponse["trackingAlerts"][number];
const DECISION_MODELS = [
  { id: "role-conflict", label: "Conflit de rôles confirmé", text: "L’acheteur et le livreur de cette mission utilisent le même compte. La remise ne peut pas être validée par ce compte. Aucune responsabilité individuelle n’est attribuée." },
  { id: "duplicate", label: "Signalement en double", text: "Ce signalement fait doublon avec un dossier déjà ouvert pour la même livraison. Le traitement se poursuit dans le dossier initial." },
  { id: "resumed", label: "Reprise confirmée", text: "Le problème empêchant la livraison a été réglé. La reprise de la mission a été confirmée." },
  { id: "returned", label: "Retour au vendeur confirmé", text: "Le vendeur a confirmé la réception du colis retourné. Le signalement de livraison peut être clôturé." },
  { id: "unconfirmed", label: "Signalement non confirmé", text: "Les éléments disponibles ne permettent pas de confirmer le signalement ni de désigner un responsable." },
] as const;

function reporterRole(role: string) {
  if (role === "system") return "Automatique";
  if (role === "admin" || role === "support") return "Assistance";
  if (role === "unknown") return "Rôle non renseigné";
  return role in RESPONSIBLE_PARTY_LABELS ? partyLabel(role) : "Rôle non renseigné";
}

function partyLabel(party: string) {
  return RESPONSIBLE_PARTY_LABELS[party as ResponsibleParty] ?? "À déterminer";
}

function incidentStatusLabel(status: string) {
  if (status === "open") return "À examiner";
  if (status === "resolved") return "Résolu";
  if (status === "closed") return "Clôturé";
  return "En cours";
}

function groupTracking(incidents: TrackingAlert[]) {
  const groups = new Map<string, TrackingAlert[]>();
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
  const [models, setModels] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [parties, setParties] = useState<Record<string, string>>({});
  /** Brouillons de décision par litige (statut suivant, décision, responsable, impact). */
  const [disputes, setDisputes] = useState<Record<string, DisputeDraft>>({});
  /** Message en cours de rédaction par litige. */
  const [messages, setMessages] = useState<Record<string, string>>({});
  /** Formulaire de création d'un retour. */
  const [returnFormOpen, setReturnFormOpen] = useState(false);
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
        return false;
      }
      setInfo(payload.action === "create_return" ? "Retour enregistré." : "Décision enregistrée.");
      notifyAdminResult(payload.action==="create_return"?"Retour enregistré.":"Décision enregistrée.");
      await load();
      return true;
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
    const saved = await act("create-return", {
      action: "create_return",
      deliveryId,
      reason: returnForm.reason,
      notes: returnForm.notes.trim() || null,
    });
    if (saved) {
      setReturnForm({ deliveryId: "", reason: returnForm.reason, notes: "" });
      setReturnFormOpen(false);
    }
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
                    <span className="mt-1 block text-xs text-gray-600">Mission #{incident.deliveryId.slice(0, 8)} · {formatDateTime(incident.createdAt)} · {reporterRole(incident.reporter.role)}{incident.reporter.name ? " : " + incident.reporter.name : ""}</span>
                  </summary>
                  <dl className="mt-3 space-y-1 rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
                    <div><dt className="inline font-semibold">Signalé par : </dt><dd className="inline">{reporterRole(incident.reporter.role)} · {incident.reporter.name ?? "Nom non renseigné"}</dd></div>
                    {incident.reporter.role !== "system" && (
                      <div><dt className="inline font-semibold">Téléphone du profil : </dt><dd className="inline">{incident.reporter.phone ?? "Non renseigné"}</dd></div>
                    )}
                  </dl>
                  <p className="mt-3 text-sm text-gray-700">{incident.description}</p>
                  <p className="mt-1 text-xs text-gray-600">Responsabilité : {partyLabel(incident.responsibleParty)}</p>
                  {incident.resolution && <p className="mt-1 text-sm text-gray-700">Décision : {incident.resolution}</p>}
                  {!["resolved", "closed"].includes(incident.status) && (
                    <div className="mt-4 space-y-3 border-t border-gray-100 pt-4">
                      <button type="button" className="rounded-lg border border-orange-300 px-3 py-2 text-sm font-semibold text-orange-900"
                        onClick={() => {
                          setReturnForm({ deliveryId: incident.deliveryId, reason: "transport_incident", notes: "" });
                          setReturnFormOpen(true);
                          setSection("returns");
                        }}>
                        Préparer un retour
                      </button>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="text-xs font-semibold text-gray-700">
                          Modèle de décision
                          <select value={models[incident.id] ?? ""} className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                            onChange={(event) => {
                              const id = event.target.value;
                              const model = DECISION_MODELS.find((option) => option.id === id);
                              setModels((current) => ({ ...current, [incident.id]: id }));
                              if (model) setNotes((current) => ({ ...current, [incident.id]: model.text }));
                            }}>
                            <option value="">Rédiger sans modèle</option>
                            {DECISION_MODELS.map((model) => <option key={model.id} value={model.id}>{model.label}</option>)}
                          </select>
                        </label>
                        <label className="text-xs font-semibold text-gray-700">
                          Responsabilité (facultative)
                          <select value={parties[incident.id] ?? "unknown"}
                            onChange={(event) => setParties((current) => ({ ...current, [incident.id]: event.target.value }))}
                            className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm">
                            {PARTIES.map((party) => <option key={party} value={party}>{partyLabel(party)}</option>)}
                          </select>
                        </label>
                      </div>
                      <label className="block text-xs font-semibold text-gray-700">
                        Texte de la décision (modifiable)
                        <textarea rows={3} maxLength={2000} value={notes[incident.id] ?? ""}
                          onChange={(event) => setNotes((current) => ({ ...current, [incident.id]: event.target.value }))}
                          className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
                      </label>
                      <p className="text-xs text-gray-600">Le modèle remplit le texte uniquement. Clôturer le signalement ne modifie pas la mission. Une responsabilité exige des preuves.</p>
                      <button type="button" disabled={busy === incident.id || !notes[incident.id]?.trim()}
                        onClick={() => void act(incident.id, {
                          action: "resolve_incident", incidentId: incident.id, resolution: notes[incident.id],
                          responsibleParty: parties[incident.id] ?? "unknown",
                        })}
                        className="rounded-lg bg-green-50 px-3 py-2 text-sm font-semibold text-green-800 disabled:opacity-50">
                        Enregistrer et clôturer le signalement
                      </button>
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

      {section === "disputes" && (
        <section className="space-y-4" aria-label="Litiges de livraison">
          <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-gray-200 bg-white p-5">
            <div>
              <h3 className="text-lg font-bold text-gray-900">Litiges de livraison</h3>
              <p className="mt-1 text-sm text-gray-600">Ouvrez un dossier pour consulter les échanges et traiter la demande.</p>
            </div>
            <a href="/trust?category=Assistance" className="rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">
              Règles de médiation et de recours
            </a>
            {data && !data.mediationEnabled && (
              <p className="w-full rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                La médiation est désactivée. Les échanges du dossier restent accessibles ici.
              </p>
            )}
          </header>
          {data && data.disputes.length === 0 && (
            <p className="rounded-2xl border border-dashed border-gray-300 bg-white p-6 text-sm text-gray-600">Aucun litige enregistré.</p>
          )}
          {data?.disputes.map((dispute) => {
            const nextStatuses = DISPUTE_FLOW[dispute.status as DisputeStatus] ?? [];
            const closed = ["closed", "resolved", "rejected"].includes(dispute.status);
            const draft = draftOf(dispute);
            const needsReason = draft.status === "resolved" || draft.status === "rejected";
            return (
              <details key={dispute.id} className="rounded-2xl border border-gray-200 bg-white shadow-sm">
                <summary className="cursor-pointer rounded-2xl px-4 py-4 text-sm text-gray-900 hover:bg-gray-50 sm:px-5">
                  <span className="inline-flex flex-wrap items-center gap-2 align-middle">
                    <strong className="break-words text-base">{dispute.subject}</strong>
                    <span className={closed
                      ? "rounded-full bg-gray-100 px-2.5 py-1 text-xs font-semibold text-gray-700"
                      : "rounded-full bg-orange-100 px-2.5 py-1 text-xs font-semibold text-orange-900"}>
                      {disputeStatusLabel(dispute.status)}
                    </span>
                  </span>
                  <span className="mt-1 block text-xs text-gray-600">
                    {disputeCategoryLabel(dispute.category)} · Mission #{dispute.deliveryId.slice(0, 8)} · {formatDateTime(dispute.createdAt)}
                  </span>
                </summary>
                <div className="space-y-4 border-t border-gray-100 p-4 sm:p-5">
                  <dl className="grid gap-3 rounded-xl bg-gray-50 p-3 text-sm sm:grid-cols-3">
                    <div><dt className="text-xs text-gray-600">Ouvert par</dt><dd className="font-semibold text-gray-900">{reporterRole(dispute.openerRole)}</dd></div>
                    <div><dt className="text-xs text-gray-600">Responsabilité</dt><dd className="font-semibold text-gray-900">{partyLabel(dispute.responsibleParty)}</dd></div>
                    <div><dt className="text-xs text-gray-600">Impact financier enregistré</dt><dd className="font-semibold text-gray-900">
                      {dispute.financialImpact === null ? "Non renseigné" : dispute.financialImpact.toLocaleString("fr-FR") + " FCFA"}
                    </dd></div>
                  </dl>
                  {dispute.resolution && (
                    <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-900">
                      <h4 className="font-semibold">Décision enregistrée{dispute.resolvedAt ? " · " + formatDateTime(dispute.resolvedAt) : ""}</h4>
                      <p className="mt-1 whitespace-pre-wrap">{dispute.resolution}</p>
                    </div>
                  )}

                  <div className="grid gap-4 xl:grid-cols-2">
                    <section className="min-w-0 rounded-xl border border-gray-200 p-3 sm:p-4">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-semibold text-gray-900">Échanges ({dispute.notes.length})</h4>
                        {data?.mediationEnabled && (
                          <a className="text-sm font-semibold text-orange-800 underline" href={"/trust/mediation?id=" + dispute.id}>Accéder à la médiation</a>
                        )}
                      </div>
                      {dispute.notes.length === 0 && <p className="text-sm text-gray-600">Aucun message pour ce dossier.</p>}
                      <ol className="max-h-72 space-y-2 overflow-auto">
                        {dispute.notes.map((note) => (
                          <li key={note.id} className="rounded-lg bg-gray-50 px-3 py-2">
                            <p className="text-xs text-gray-600">
                              <strong className="text-gray-800">{reporterRole(note.authorRole)}</strong> · {formatDateTime(note.createdAt)}
                            </p>
                            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-gray-800">{note.body}</p>
                          </li>
                        ))}
                      </ol>
                      <label className="mt-3 block text-xs font-semibold text-gray-700">
                        Message au dossier
                        <textarea rows={2} value={messages[dispute.id] ?? ""}
                          onChange={(event) => setMessages((previous) => ({ ...previous, [dispute.id]: event.target.value }))}
                          className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
                      </label>
                      <button type="button"
                        disabled={busy === `note-${dispute.id}` || !messages[dispute.id]?.trim()}
                        onClick={() => void sendDisputeMessage(dispute)}
                        className="mt-2 rounded-lg bg-gray-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
                        Envoyer le message
                      </button>
                    </section>

                    {!closed && nextStatuses.length > 0 && (
                      <section className="min-w-0 rounded-xl border border-gray-200 p-3 sm:p-4">
                        <h4 className="mb-3 font-semibold text-gray-900">Traiter le litige</h4>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className="text-xs font-semibold text-gray-700">
                            Nouveau statut
                            <select value={draft.status}
                              onChange={(event) => updateDisputeDraft(dispute, { status: event.target.value })}
                              className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm">
                              {nextStatuses.map((status) => <option key={status} value={status}>{disputeStatusLabel(status)}</option>)}
                            </select>
                          </label>
                          <label className="text-xs font-semibold text-gray-700">
                            Responsabilité
                            <select value={draft.responsibleParty}
                              onChange={(event) => updateDisputeDraft(dispute, { responsibleParty: event.target.value })}
                              className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm">
                              {PARTIES.map((party) => <option key={party} value={party}>{partyLabel(party)}</option>)}
                            </select>
                          </label>
                        </div>
                        <label className="mt-3 block text-xs font-semibold text-gray-700">
                          Impact financier à consigner (FCFA, facultatif)
                          <input value={draft.financialImpact}
                            onChange={(event) => updateDisputeDraft(dispute, { financialImpact: event.target.value })}
                            inputMode="numeric" className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
                        </label>
                        <label className="mt-3 block text-xs font-semibold text-gray-700">
                          Décision écrite {needsReason ? "(10 caractères minimum)" : "(facultative)"}
                          <textarea rows={3} value={draft.resolution}
                            onChange={(event) => updateDisputeDraft(dispute, { resolution: event.target.value })}
                            className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
                        </label>
                        <button type="button"
                          disabled={busy === `dispute-${dispute.id}` || (needsReason && draft.resolution.trim().length < 10)}
                          onClick={() => void saveDispute(dispute)}
                          className="mt-3 rounded-lg bg-orange-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                          Enregistrer la décision
                        </button>
                      </section>
                    )}
                  </div>
                </div>
              </details>
            );
          })}
        </section>
      )}

      {/* RETOURS (§25) : même absence — le support ne pouvait ni voir ni faire
          progresser un retour, alors que l'API le permettait déjà. */}
      {section === "returns" && <div className="bg-white rounded-2xl border border-gray-100 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-gray-900">Retours ({data?.returns.length ?? 0})</h2>
          <button type="button" aria-expanded={returnFormOpen} aria-controls="new-delivery-return"
            onClick={() => setReturnFormOpen((show) => !show)}
            className="rounded-lg border border-orange-200 px-3 py-1.5 text-sm font-semibold text-orange-900 hover:bg-orange-50">
            {returnFormOpen ? "Masquer le formulaire" : "Nouveau retour"}
          </button>
        </div>
        {data && data.returns.length === 0 && !returnFormOpen && (
          <p className="text-sm text-gray-600">Aucun retour enregistré.</p>
        )}

        {returnFormOpen && <form id="new-delivery-return"
          className="mb-3 rounded-xl border border-gray-200 bg-gray-50 p-3 sm:p-4"
          onSubmit={(event) => { event.preventDefault(); void createReturn(); }}>
          <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <label className="min-w-0 text-xs font-semibold text-gray-700">
              Identifiant de l’expédition
              <input required value={returnForm.deliveryId}
                onChange={(event) => setReturnForm((previous) => ({ ...previous, deliveryId: event.target.value }))}
                placeholder="Identifiant de la mission (UUID)"
                className="mt-1 block h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm font-normal" />
            </label>
            <label className="min-w-0 text-xs font-semibold text-gray-700">
              Motif du retour
              <select value={returnForm.reason}
                onChange={(event) => setReturnForm((previous) => ({ ...previous, reason: event.target.value }))}
                className="mt-1 block h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm font-normal">
                {Object.entries(RETURN_REASONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
          <details className="mt-3 rounded-lg border border-gray-200 bg-white">
            <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-gray-700">
              {returnForm.notes.trim() ? "Note ajoutée (facultative)" : "Ajouter une note (facultative)"}
            </summary>
            <div className="space-y-2 border-t border-gray-100 p-3">
              <select aria-label="Insérer un modèle de note" value=""
                onChange={(event) => {
                  const model = RETURN_NOTE_TEMPLATES.find(({ label }) => label === event.target.value);
                  if (!model) return;
                  setReturnForm((previous) => {
                    const current = previous.notes.trim();
                    if (current.includes(model.text)) return previous;
                    const notes = current ? current + "\n\n" + model.text : model.text;
                    return notes.length <= 1000 ? { ...previous, notes } : previous;
                  });
                }}
                className="block h-9 w-full rounded-lg border border-gray-300 bg-white px-2 text-sm sm:max-w-xs">
                <option value="">Insérer un modèle de note</option>
                {RETURN_NOTE_TEMPLATES.map(({ label, text }) => {
                  const existing = returnForm.notes.trim();
                  return <option key={label} value={label}
                    disabled={existing.includes(text) || existing.length + (existing ? 2 : 0) + text.length > 1000}>
                    {label}
                  </option>;
                })}
              </select>
              <textarea aria-label="Note facultative" value={returnForm.notes}
                onChange={(event) => setReturnForm((previous) => ({ ...previous, notes: event.target.value }))}
                rows={2} maxLength={1000} placeholder="Écrire une consigne…"
                className="block w-full resize-y rounded-lg border border-gray-300 px-3 py-2 text-sm" />
            </div>
          </details>
          <div className="mt-3 flex justify-end">
            <button type="submit" disabled={busy === "create-return" || !returnForm.deliveryId.trim()}
              className="inline-flex h-9 items-center rounded-lg bg-orange-700 px-4 text-sm font-semibold text-white hover:bg-orange-800 disabled:opacity-50">
              {busy === "create-return" ? "Enregistrement…" : "Créer le retour"}
            </button>
          </div>
        </form>}

        <div className="flex flex-col gap-3">
          {data?.returns.map((record) => {
            const nextStatuses = record.managed ? [] : (RETURN_FLOW[record.status as ReturnStatus] ?? []);
            const canActivate = !record.managed && ["return_required", "return_assigned"].includes(record.status);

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
                {record.managed && (
                  <p className="mt-2 text-xs text-gray-600">Suivi synchronisé. Le livreur confirme la prise en charge et le trajet ; le vendeur confirme la réception.</p>
                )}
                {canActivate && (
                  <button type="button" disabled={busy === `return-${record.id}`}
                    onClick={() => {
                      if (!window.confirm("Confier le retour au livreur actuel et arrêter le parcours de remise au client ?")) return;
                      void act(`return-${record.id}`, { action: "activate_return_tracking", returnId: record.id, deliveryId: record.deliveryId });
                    }}
                    className="mt-2 rounded-lg border border-orange-200 px-3 py-2 text-xs font-semibold text-orange-800">
                    Activer le suivi du retour
                  </button>
                )}
                {nextStatuses.length > 0 && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs font-semibold text-gray-600">Ancien suivi manuel</summary>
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
                  </details>
                )}
              </div>
            );
          })}
        </div>


      </div>}
    </div>
  );
}
