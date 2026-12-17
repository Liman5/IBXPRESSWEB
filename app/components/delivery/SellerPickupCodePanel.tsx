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
  const [offset, calibrate] = useState(0);
  const [code, setCode] = useState<PickupCodeViewPayload | null>(null);
  const [error, setError] = useState("");

  const [busy,setBusy]=useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError("");
    setCode(null);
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
      calibrate(Date.parse(result.data.code?.serverTime??new Date().toISOString()) - Date.now());
      setCode(result.data.code);
    }
    setLoading(false);
  }, [missionId]);

  useEffect(() => {
    load();
  }, [load]);

  async function issue(){
 setBusy(true);setError("");
 try{
 const result=await deliveryApiFetch<PickupCodeResponse>(`/api/delivery/missions/${missionId}/pickup-code`,{method:"POST",body:JSON.stringify({expected:code?.issueCount})});
 if(!result.ok){setError(result.error);return}
 setCode(result.data.code);calibrate(Date.parse(result.data.code.serverTime)-Date.now());
 }finally{setBusy(false)}
 }
 const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!code) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [code]);
  if (loading) {
    return <p className="text-xs text-gray-500">Chargement du code de collecte…</p>;
  }

  if (!code) {
    return (
      <p className="text-xs text-gray-500">
        {error&&<span role="alert">{error} </span>}Après remise du colis, <button disabled={busy} onClick={issue}>générer le code de collecte</button>.
      </p>
    );
  }

  const seconds = Math.max(0, Math.ceil((Date.parse(code.expiresAt) - now - offset) / 1000));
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
            {seconds && code.code ? code.code : "Expiré ou bloqué"}
          </span>
          {seconds > 0 && code.code && (
            <button onClick={() => void navigator.clipboard.writeText(code.code!)}>Copier</button>
          )}
          <span className="text-[11px] text-gray-500">
            {Math.floor(seconds / 60)} min {seconds % 60} s · {Math.max(0, 5 - code.issueCount)}{" "}
            génération(s) restante(s) · {code.attemptsRemaining} tentative(s) restante(s) sur{" "}
            {code.maxAttempts}
          </span>
        </div>
      )}

      {error && <p className="text-xs text-red-600 mt-2">{error}</p>}

      {!consumed && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={load}

            className="text-xs font-bold px-3 py-1.5 rounded-lg bg-white border border-orange-200 text-orange-700 hover:bg-orange-100 disabled:opacity-50"
          >
            Actualiser
          </button>
          <span className="text-[11px] text-gray-400">
            {(seconds===0||code.attemptsRemaining===0)&&code.issueCount<5&&<button disabled={busy} onClick={issue}>Générer un nouveau code</button>}
          </span>
        </div>
      )}
    </div>
  );
}
