"use client";

/**
 * IBXpress – Livraison : code de collecte côté vendeur (§13).
 *
 * Le vendeur AFFICHE le code et le communique de vive voix au livreur ; il ne
 * clique jamais « remis ». Le code n'est jamais envoyé au livreur par l'app.
 *
 * Le composant n'affiche un code que si le serveur en renvoie un (statut
 * compatible). Les métadonnées (expiration, tentatives restantes) permettent au
 * vendeur de régénérer un code devenu inutilisable.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import type { PickupCodeResponse, PickupCodeViewPayload } from "../../lib/delivery/apiTypes";

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function SellerPickupCodePanel({
  missionId,
  orderReference = null,
}: {
  missionId: string;
  /**
   * Référence lisible de la commande. Indispensable dès qu'un vendeur a
   * PLUSIEURS expéditions en collecte : sans elle, il peut dicter au livreur le
   * code d'une autre commande (le livreur reçoit alors un refus « code
   * incorrect » alors que sa saisie est correcte).
   */
  orderReference?: string | null;
}) {
  const [code, setCode] = useState<PickupCodeViewPayload | null>(null);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    const result = await deliveryApiFetch<PickupCodeResponse>(
      `/api/delivery/missions/${missionId}/pickup-code`,
    );

    if (!result.ok) {
      // 409 : le code n'est pas (ou plus) pertinent à ce stade — pas une erreur.
      if (result.status !== 409) {
        setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      }
      setCode(null);
    } else {
      setCode(result.data.code);
    }
    setLoading(false);
  }, [missionId]);

  useEffect(() => {
    load();
  }, [load]);

  async function reissue() {
    setBusy(true);
    setError("");
    setInfo("");
    const result = await deliveryApiFetch<PickupCodeResponse>(
      `/api/delivery/missions/${missionId}/pickup-code`,
      { method: "POST" },
    );
    setBusy(false);
    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }
    setCode(result.data.code);
    setInfo("Nouveau code généré. L'ancien code n'est plus valable.");
  }

  if (loading) {
    return <p className="text-xs text-gray-500">Chargement du code de collecte…</p>;
  }

  if (!code) {
    return error ? (
      <p className="text-xs text-gray-500">{error}</p>
    ) : (
      <p className="text-xs text-gray-500">
        Aucun code à afficher pour le moment (il apparaît dès qu&apos;un livreur a accepté la
        mission).
      </p>
    );
  }

  const consumed = code.consumedAt !== null;

  return (
    <div className="border border-orange-200 bg-orange-50/50 rounded-xl px-4 py-3">
      <p className="text-xs font-bold text-gray-800">
        Code de collecte à dicter au livreur
        {orderReference ? ` — commande #${orderReference}` : ""}
      </p>

      {consumed ? (
        <p className="text-sm text-gray-600 mt-2">
          Code déjà utilisé · colis collecté le {formatDateTime(code.consumedAt ?? "")}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-4 mt-2">
          <span className="text-2xl font-extrabold tracking-[0.35em] text-orange-700">
            {code.code ?? "••••••"}
          </span>
          <span className="text-[11px] text-gray-500">
            valable jusqu&apos;au {formatDateTime(code.expiresAt)} ·{" "}
            {code.attemptsRemaining} tentative(s) restante(s) sur {code.maxAttempts}
          </span>
        </div>
      )}

      {info && <p className="text-xs text-green-700 mt-2">{info}</p>}
      {error && <p className="text-xs text-red-600 mt-2">{error}</p>}

      {!consumed && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={reissue}
            disabled={busy}
            className="text-xs font-bold px-3 py-1.5 rounded-lg bg-white border border-orange-200 text-orange-700 hover:bg-orange-100 disabled:opacity-50"
          >
            {busy ? "Génération…" : "Régénérer le code"}
          </button>
          <span className="text-[11px] text-gray-400">
            Régénérez si le code est expiré ou verrouillé. L&apos;historique est conservé.
          </span>
        </div>
      )}
    </div>
  );
}
