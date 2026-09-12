"use client";

/**
 * IBXpress – Livraison : documents justificatifs du livreur (§8 étape 4).
 *
 * - Dépôt via l'API serveur (multipart), stockage dans un bucket PRIVÉ.
 * - La consultation passe par une URL signée de courte durée, générée à la
 *   demande : aucune URL publique n'est jamais exposée.
 * - L'interface n'indique jamais qu'un document est validé si le serveur ne
 *   l'a pas décidé.
 */

import { useRef, useState } from "react";

import {
  deliveryApiFetch,
  deliveryApiUpload,
  formatApiDetails,
} from "../../lib/delivery/clientApi";
import {
  DRIVER_DOCUMENT_LABELS,
  DRIVER_DOCUMENT_STATUS_LABELS,
  OPTIONAL_DRIVER_DOCUMENTS,
  REQUIRED_DRIVER_DOCUMENTS,
  type DriverDocumentType,
} from "../../lib/delivery/driverDocuments";
import type {
  DriverDocumentMutationResponse,
  DriverDocumentUrlResponse,
} from "../../lib/delivery/apiTypes";
import type { DriverDocument } from "../../lib/delivery/types";

interface Props {
  documents: DriverDocument[];
  canUpload: boolean;
  /** Appelé après un dépôt ou un retrait réussi (rechargement serveur). */
  onChanged: () => void | Promise<void>;
  /** Affiche le motif de refus renvoyé par IBXpress. */
  showReviewNotes?: boolean;
}

const STATUS_STYLES: Record<string, string> = {
  pending: "bg-orange-100 text-orange-700",
  approved: "bg-green-100 text-green-700",
  rejected: "bg-red-100 text-red-700",
  expired: "bg-gray-200 text-gray-700",
  missing: "bg-gray-100 text-gray-500",
};

export default function DriverDocumentsPanel({
  documents,
  canUpload,
  onChanged,
  showReviewNotes = true,
}: Props) {
  const [busyType, setBusyType] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});

  const findDocument = (docType: DriverDocumentType): DriverDocument | undefined =>
    documents.find((document) => document.docType === docType);

  async function upload(docType: DriverDocumentType, file: File | null) {
    if (!file || !canUpload) return;
    setBusyType(docType);
    setError("");
    setInfo("");

    const form = new FormData();
    form.append("docType", docType);
    form.append("file", file);
    if (expiresAt.trim().length > 0) form.append("expiresAt", expiresAt.trim());

    const result = await deliveryApiUpload<DriverDocumentMutationResponse>(
      "/api/delivery/drivers/me/documents",
      form,
    );

    setBusyType(null);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }

    setInfo(result.data.message ?? "Document déposé.");
    setExpiresAt("");
    await onChanged();
  }

  async function openDocument(document: DriverDocument) {
    setError("");
    const result = await deliveryApiFetch<DriverDocumentUrlResponse>(
      `/api/delivery/drivers/me/documents?docId=${encodeURIComponent(document.id)}`,
    );
    if (!result.ok) {
      setError(result.error);
      return;
    }
    window.open(result.data.url, "_blank", "noopener,noreferrer");
  }

  async function removeDocument(document: DriverDocument) {
    if (!canUpload) return;
    setBusyType(document.docType);
    setError("");
    const result = await deliveryApiFetch<{ deleted: boolean }>(
      `/api/delivery/drivers/me/documents?docId=${encodeURIComponent(document.id)}`,
      { method: "DELETE" },
    );
    setBusyType(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    await onChanged();
  }

  function renderRow(docType: DriverDocumentType, required: boolean) {
    const document = findDocument(docType);
    const status = document?.status ?? "missing";
    const label = DRIVER_DOCUMENT_LABELS[docType];
    const statusLabel =
      status === "missing"
        ? "Non fourni"
        : DRIVER_DOCUMENT_STATUS_LABELS[status as keyof typeof DRIVER_DOCUMENT_STATUS_LABELS] ??
          status;

    return (
      <div
        key={docType}
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-gray-100 rounded-xl px-4 py-3"
      >
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-800">
            {label}
            <span
              className={`ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                required ? "bg-orange-500 text-white" : "bg-gray-100 text-gray-500"
              }`}
            >
              {required ? "Exigé" : "Optionnel"}
            </span>
          </p>
          <p className="text-xs text-gray-400 mt-1">
            <span
              className={`inline-block px-2 py-0.5 rounded-full font-bold ${
                STATUS_STYLES[status] ?? "bg-gray-100 text-gray-500"
              }`}
            >
              {statusLabel}
            </span>
            {document?.expiresAt ? ` · expire le ${document.expiresAt.slice(0, 10)}` : ""}
          </p>
          {showReviewNotes && document?.reviewNote && status === "rejected" && (
            <p className="text-xs text-red-600 mt-1">Motif IBXpress : {document.reviewNote}</p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {document && (
            <button
              type="button"
              onClick={() => openDocument(document)}
              className="text-xs font-bold px-3 py-1.5 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100"
            >
              Consulter
            </button>
          )}
          {canUpload && (
            <>
              <input
                ref={(element) => {
                  inputs.current[docType] = element;
                }}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  upload(docType, file);
                  event.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={busyType === docType}
                onClick={() => inputs.current[docType]?.click()}
                className="text-xs font-bold px-3 py-1.5 rounded-lg bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50"
              >
                {busyType === docType ? "Envoi…" : document ? "Remplacer" : "Déposer"}
              </button>
              {document && document.status === "pending" && (
                <button
                  type="button"
                  disabled={busyType === docType}
                  onClick={() => removeDocument(document)}
                  className="text-xs font-bold px-3 py-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-50"
                >
                  Retirer
                </button>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-6">
      <h2 className="font-bold text-gray-900 mb-1 flex items-center gap-2">
        <span className="material-icons text-orange-500 text-xl" aria-hidden="true">
          badge
        </span>
        Documents justificatifs
      </h2>
      <p className="text-xs text-gray-400 mb-5">
        Formats acceptés : JPEG, PNG, WEBP ou PDF (5 Mo maximum). Vos documents sont conservés dans
        un espace privé : ils ne sont consultables que par l&apos;équipe de vérification IBXpress,
        via un accès temporaire.
      </p>

      {error && (
        <div className="mb-4 text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">
          {error}
        </div>
      )}
      {info && (
        <div className="mb-4 text-sm text-green-700 bg-green-50 border border-green-100 rounded-xl px-4 py-2.5">
          {info}
        </div>
      )}

      {canUpload && (
        <div className="mb-4">
          <label className="block text-xs font-semibold text-gray-600 mb-1">
            Date d&apos;expiration du prochain document déposé (optionnel)
          </label>
          <input
            type="date"
            value={expiresAt}
            onChange={(event) => setExpiresAt(event.target.value)}
            className="w-full sm:w-64 border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        </div>
      )}

      <div className="flex flex-col gap-2">
        {REQUIRED_DRIVER_DOCUMENTS.map((docType) => renderRow(docType, true))}
        {OPTIONAL_DRIVER_DOCUMENTS.map((docType) => renderRow(docType, false))}
      </div>

      {!canUpload && (
        <p className="mt-4 text-xs text-gray-500">
          Le dépôt de documents est désactivé pour le statut actuel de votre compte. Contactez le
          support IBXpress si nécessaire.
        </p>
      )}
    </div>
  );
}
