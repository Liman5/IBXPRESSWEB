"use client";

import {notifyAdminResult} from "../admin/AdminSaveFeedback";
/**
 * IBXpress – Livraison : administration des livreurs (§8 étape 7, §30).
 *
 * Permet à IBXpress d'examiner un dossier, de vérifier les documents, puis
 * d'approuver, de demander une correction, de refuser, de suspendre ou de
 * réactiver un livreur. Aucune transition n'est possible si elle n'est pas
 * autorisée par la machine d'état (le serveur la refuse de toute façon).
 *
 * La consultation d'un document passe par une URL signée temporaire : le
 * `storage_path` n'est jamais transmis au navigateur.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import {
  DRIVER_DOCUMENT_LABELS,
  type DriverDocumentType,
} from "../../lib/delivery/driverDocuments";
import { DRIVER_STATUS, DRIVER_STATUS_LABELS, type DriverStatus } from "../../lib/delivery/constants";
import { DRIVER_LEVELS, getDriverLevelDefinition } from "../../lib/delivery/driverLevels";
import type {
  AdminDriverDetailResponse,
  AdminDriversResponse,
  DriverDocumentUrlResponse,
} from "../../lib/delivery/apiTypes";

const STATUS_STYLES: Record<string, string> = {
  pending: "bg-orange-100 text-orange-700",
  under_review: "bg-blue-100 text-blue-700",
  approved: "bg-green-100 text-green-700",
  rejected: "bg-red-100 text-red-700",
  suspended: "bg-red-100 text-red-700",
  expired: "bg-gray-200 text-gray-700",
};

const STATUS_FILTERS: Array<{ key: string; label: string }> = [
  { key: "all", label: "Tous" },
  { key: "pending", label: "En attente" },
  { key: "under_review", label: "En examen" },
  { key: "approved", label: "Approuvés" },
  { key: "rejected", label: "Refusés" },
  { key: "suspended", label: "Suspendus" },
  { key: "expired", label: "Expirés" },
];

/** Niveaux de vérification admis (0 à 5), comme la contrainte en base. */
const VERIFICATION_LEVELS = [0, 1, 2, 3, 4, 5] as const;

/**
 * §9 / §11 : un livreur n'est proposé une mission que si son niveau de
 * vérification atteint celui exigé par son niveau. Une promotion (niveau 1 → 4)
 * sans vérification correspondante rend le livreur inéligible à TOUTES les
 * missions : l'interface le dit AVANT d'appliquer la décision.
 */
function ineligibilityWarning(
  level: number,
  verificationLevel: number,
): string | null {
  const definition = getDriverLevelDefinition(level);
  if (!definition) return null;
  if (verificationLevel >= definition.requiredVerificationLevel) return null;
  return `Inéligible aux missions : le niveau ${definition.level} (${definition.name}) exige une vérification ${definition.requiredVerificationLevel}, actuellement ${verificationLevel}. Ce livreur ne verra aucune mission.`;
}

/** Référence affichée : niveau de vérification exigé par chaque niveau. */
function requiredVerificationLabel(): string {
  return DRIVER_LEVELS.map(
    (definition) =>
      `N${definition.level} → vérif. ${definition.requiredVerificationLevel}`,
  ).join(" · ");
}

export default function AdminDriversPanel() {
  const [data, setData] = useState<AdminDriversResponse | null>(null);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminDriverDetailResponse | null>(null);
  const [noteDraft, setNoteDraft] = useState<Record<string, string>>({});
  const [levelDraft, setLevelDraft] = useState<Record<string, string>>({});
  const [verificationDraft, setVerificationDraft] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setError("");
    const query = filter === "all" ? "" : `?status=${encodeURIComponent(filter)}`;
    const result = await deliveryApiFetch<AdminDriversResponse>(
      `/api/delivery/admin/drivers${query}`,
    );
    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      setData(null);
    } else {
      setData(result.data);
    }
    setLoading(false);
  }, [filter]);

  useEffect(() => {
    load();
  }, [load]);

  async function loadDetail(driverId: string) {
    setExpandedId(driverId);
    setDetail(null);
    const result = await deliveryApiFetch<AdminDriverDetailResponse>(
      `/api/delivery/admin/drivers/${driverId}`,
    );
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setDetail(result.data);
  }

  async function decide(driverId: string, status: DriverStatus) {
    const reviewNote = noteDraft[driverId]?.trim() ?? "";
    if ((status === DRIVER_STATUS.REJECTED || status === DRIVER_STATUS.SUSPENDED) && reviewNote.length === 0) {
      setError("Un motif est obligatoire pour refuser ou suspendre un livreur.");
      return;
    }

    setBusyId(driverId);
    setError("");

    const payload: Record<string, unknown> = { status, reviewNote: reviewNote || null };
    const level = levelDraft[driverId];
    if (level) payload.level = Number(level);

    /**
     * §9 : le niveau de vérification conditionne l'éligibilité aux missions
     * (niveau 4 ⇒ vérification 3). Il est envoyé explicitement ici : sans cela,
     * une promotion de niveau laissait `verification_level` à 0 et le livreur ne
     * voyait plus aucune mission.
     */
    const verification = verificationDraft[driverId];
    if (verification !== undefined && verification !== "") {
      payload.verificationLevel = Number(verification);
    }

    const result = await deliveryApiFetch<{ driver: unknown }>(
      `/api/delivery/admin/drivers/${driverId}`,
      { method: "PATCH", body: JSON.stringify(payload) },
    );

    setBusyId(null);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }

    notifyAdminResult("Décision concernant le livreur enregistrée.");
    // Les brouillons sont vidés après application : aucun risque de réappliquer
    // plus tard un niveau ou une vérification laissés à l'écran.
    setNoteDraft((current) => ({ ...current, [driverId]: "" }));
    setLevelDraft((current) => ({ ...current, [driverId]: "" }));
    setVerificationDraft((current) => ({ ...current, [driverId]: "" }));
    await load();
    if (expandedId === driverId) await loadDetail(driverId);
  }

  async function openDocument(driverId: string, documentId: string) {
    setError("");
    const result = await deliveryApiFetch<DriverDocumentUrlResponse>(
      `/api/delivery/admin/drivers/${driverId}/documents?docId=${encodeURIComponent(documentId)}`,
    );
    if (!result.ok) {
      setError(result.error);
      return;
    }
    window.open(result.data.url, "_blank", "noopener,noreferrer");
  }

  async function reviewDocument(
    driverId: string,
    documentId: string,
    status: "approved" | "rejected",
  ) {
    setBusyId(documentId);
    setError("");
    const result = await deliveryApiFetch<{ document: unknown }>(
      `/api/delivery/admin/drivers/${driverId}/documents`,
      {
        method: "PATCH",
        body: JSON.stringify({
          docId: documentId,
          status,
          reviewNote: status === "rejected" ? "Document non conforme" : null,
        }),
      },
    );
    setBusyId(null);
    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }
    notifyAdminResult("Document de livreur examiné.");
    await loadDetail(driverId);
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-2">
        {STATUS_FILTERS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setFilter(item.key)}
            className={`px-4 py-2 rounded-full text-sm font-semibold transition-colors ${
              filter === item.key
                ? "bg-orange-500 text-white"
                : "bg-white border border-gray-200 text-gray-600 hover:border-orange-300"
            }`}
          >
            {item.label}
            {data && item.key !== "all" ? ` (${data.counts[item.key] ?? 0})` : ""}
          </button>
        ))}
      </div>

      {error && (
        <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">
          {error}
        </div>
      )}

      {loading && <p className="text-sm text-gray-500">Chargement des dossiers livreurs…</p>}

      {!loading && data && data.drivers.length === 0 && (
        <p className="text-sm text-gray-500">Aucun dossier livreur pour ce filtre.</p>
      )}

      {!loading &&
        data?.drivers.map((item) => {
          const { driver } = item;
          const open = expandedId === driver.id;
          // Aperçu AVANT décision : niveau/vérification en cours de saisie.
          const pendingLevel = Number(levelDraft[driver.id] || "") || driver.level;
          const pendingVerification = verificationDraft[driver.id];
          const nextVerification =
            pendingVerification !== undefined && pendingVerification !== ""
              ? Number(pendingVerification)
              : driver.verificationLevel;
          const eligibilityWarning = ineligibilityWarning(pendingLevel, nextVerification);
          return (
            <div key={driver.id} className="bg-white rounded-2xl border border-gray-100 p-5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-bold text-gray-900">
                    {driver.fullName}
                    <span
                      className={`ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        STATUS_STYLES[driver.status] ?? "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {DRIVER_STATUS_LABELS[driver.status] ?? driver.status}
                    </span>
                  </p>
                  <p className="text-xs text-gray-500 mt-1">
                    {driver.phone}
                    {driver.city ? ` · ${driver.city}` : ""} · {driver.countryCode} · niveau{" "}
                    {driver.level} · vérification {driver.verificationLevel}
                  </p>
                  <p className="text-xs text-gray-400 mt-1">
                    {item.documentsCount} document(s), {item.pendingDocumentsCount} en attente ·
                    manquants : {item.missingDocuments.length}
                  </p>
                  {driver.reviewNote && (
                    <p className="text-xs text-amber-700 mt-1">Motif : {driver.reviewNote}</p>
                  )}
                  {eligibilityWarning && (
                    <p className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 mt-2">
                      {eligibilityWarning}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    value={levelDraft[driver.id] ?? ""}
                    onChange={(event) =>
                      setLevelDraft((current) => ({ ...current, [driver.id]: event.target.value }))
                    }
                    className="border border-gray-200 rounded-lg px-2 py-1.5 text-xs"
                  >
                    <option value="">Niveau : inchangé</option>
                    {[1, 2, 3, 4].map((level) => (
                      <option key={level} value={level}>
                        Niveau {level}
                      </option>
                    ))}
                  </select>

                  <select
                    value={verificationDraft[driver.id] ?? ""}
                    onChange={(event) =>
                      setVerificationDraft((current) => ({
                        ...current,
                        [driver.id]: event.target.value,
                      }))
                    }
                    title={`Niveau de vérification (condition d'éligibilité des missions) — ${requiredVerificationLabel()}`}
                    className="border border-gray-200 rounded-lg px-2 py-1.5 text-xs"
                  >
                    <option value="">Vérification : inchangée</option>
                    {VERIFICATION_LEVELS.map((level) => (
                      <option key={level} value={level}>
                        Vérification {level}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => decide(driver.id, DRIVER_STATUS.UNDER_REVIEW)}
                    disabled={busyId === driver.id}
                    className="text-xs font-bold px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                  >
                    Examiner
                  </button>
                  <button
                    type="button"
                    onClick={() => decide(driver.id, DRIVER_STATUS.APPROVED)}
                    disabled={busyId === driver.id}
                    className="text-xs font-bold px-3 py-1.5 rounded-lg bg-green-500 text-white hover:bg-green-600 disabled:opacity-50"
                  >
                    Approuver
                  </button>
                  <button
                    type="button"
                    onClick={() => decide(driver.id, DRIVER_STATUS.PENDING)}
                    disabled={busyId === driver.id}
                    className="text-xs font-bold px-3 py-1.5 rounded-lg bg-orange-50 text-orange-700 hover:bg-orange-100 disabled:opacity-50"
                  >
                    Demander correction
                  </button>
                  <button
                    type="button"
                    onClick={() => decide(driver.id, DRIVER_STATUS.SUSPENDED)}
                    disabled={busyId === driver.id}
                    className="text-xs font-bold px-3 py-1.5 rounded-lg bg-red-500 text-white hover:bg-red-600 disabled:opacity-50"
                  >
                    Suspendre
                  </button>
                  <button
                    type="button"
                    onClick={() => decide(driver.id, DRIVER_STATUS.REJECTED)}
                    disabled={busyId === driver.id}
                    className="text-xs font-bold px-3 py-1.5 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50"
                  >
                    Refuser
                  </button>
                  <button
                    type="button"
                    onClick={() => (open ? setExpandedId(null) : loadDetail(driver.id))}
                    className="text-xs font-bold px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200"
                  >
                    {open ? "Fermer" : "Documents"}
                  </button>
                </div>
              </div>

              <div className="mt-3">
                <input
                  value={noteDraft[driver.id] ?? ""}
                  onChange={(event) =>
                    setNoteDraft((current) => ({ ...current, [driver.id]: event.target.value }))
                  }
                  placeholder="Motif (obligatoire pour refuser ou suspendre)"
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
                />
              </div>

              {open && (
                <div className="mt-4 border-t border-gray-100 pt-4">
                  {!detail && <p className="text-xs text-gray-500">Chargement du dossier…</p>}
                  {detail && (
                    <div className="flex flex-col gap-2">
                      <p className="text-xs text-gray-500">
                        Score : {Math.round(detail.score.score)}/100 ·{" "}
                        {detail.score.deliveriesCompleted} livraison(s) · suspensions{" "}
                        {detail.score.suspensionsCount}
                      </p>
                      {detail.documents.length === 0 && (
                        <p className="text-xs text-gray-500">Aucun document déposé.</p>
                      )}
                      {detail.documents.map((document) => (
                        <div
                          key={document.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border border-gray-100 rounded-xl px-3 py-2"
                        >
                          <div>
                            <p className="text-xs font-semibold text-gray-800">
                              {DRIVER_DOCUMENT_LABELS[document.docType as DriverDocumentType] ??
                                document.docType}
                            </p>
                            <p className="text-[11px] text-gray-400">
                              {document.status}
                              {document.expiresAt
                                ? ` · expire ${document.expiresAt.slice(0, 10)}`
                                : ""}
                            </p>
                          </div>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => openDocument(driver.id, document.id)}
                              className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100"
                            >
                              Consulter
                            </button>
                            <button
                              type="button"
                              disabled={busyId === document.id}
                              onClick={() => reviewDocument(driver.id, document.id, "approved")}
                              className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-green-50 text-green-700 hover:bg-green-100 disabled:opacity-50"
                            >
                              Valider
                            </button>
                            <button
                              type="button"
                              disabled={busyId === document.id}
                              onClick={() => reviewDocument(driver.id, document.id, "rejected")}
                              className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-50"
                            >
                              Refuser
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
    </div>
  );
}
