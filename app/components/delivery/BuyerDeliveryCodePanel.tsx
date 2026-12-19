"use client";

/**
 * IBXpress – Livraison : code de livraison côté ACHETEUR (§18).
 *
 * Le client consulte ici le code unique qu'il devra communiquer au livreur une
 * fois le colis remis. Le code n'est jamais affiché au livreur (il ne peut que
 * le saisir) et le vendeur n'y a pas accès.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch } from "../../lib/delivery/clientApi";
import type { DeliveryCodePayload } from "../../lib/delivery/apiTypes";

const CODE_STATUSES = new Set([
  "picked_up",
  "in_transit",
  "driver_arrived_delivery",
  "delivery_verification",
  "delivered",
]);

interface Props {
  missionId: string;
  status: string;
}

export default function BuyerDeliveryCodePanel({ missionId, status }: Props) {
  const [code, setCode] = useState<DeliveryCodePayload | null>(null);
  const [consumed, setConsumed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [blocked, setBlocked] = useState(false);

  const enabled = CODE_STATUSES.has(status);

  const load = useCallback(async () => {
    if (!enabled) {
      setCode(null);
      return;
    }
    setError("");
    setLoaded(false);
    setBlocked(false);
    const result = await deliveryApiFetch<{ code: DeliveryCodePayload; consumed?: boolean }>(
      `/api/delivery/missions/${missionId}/delivery-code`,
    );

    if (result.ok) {
      setCode(result.data.code);
      setConsumed(result.data.consumed === true);
      setLoaded(true);
    } else {
      setCode(null);
      setBlocked(result.status === 403);
      setError(result.error);
    }
  }, [missionId, enabled]);

  useEffect(() => {
    void load();
  }, [load]);

  async function reissue() {
    setBusy(true);
    setError("");
    try {
      const result = await deliveryApiFetch<{ code: DeliveryCodePayload; consumed?: boolean }>(
        `/api/delivery/missions/${missionId}/delivery-code`,
        { method: "POST",body:JSON.stringify({expected:code?.issueCount}) },
      );

      if (!result.ok) {
        if (result.status === 403) { setBlocked(true); setCode(null); }
        setError(result.error);
        return;
      }
      setCode(result.data.code);
      setConsumed(false);
    } finally {
      setBusy(false);
    }
  }

  if (!enabled) return null;

  return (
    <div className="mb-3 rounded-xl border border-orange-200 bg-orange-50 px-3 py-3">
      <p className="text-xs font-bold text-gray-900 mb-1">Votre code de livraison</p>

      {error && <p className="text-xs text-red-600">{error}</p>}

      {!error && !loaded && <p className="text-xs text-gray-600">Vérification du code…</p>}
      {error && !blocked && !loaded && <button type="button" onClick={() => void load()}>Réessayer</button>}
      {!error && loaded && !code && <p className="text-xs text-gray-600">Communiquez ce code uniquement après avoir reçu le colis.</p>}

      {(loaded && !blocked && !code) && ["driver_arrived_delivery","delivery_verification"].includes(status) && <button type="button" className="mt-2 rounded-lg border border-orange-200 bg-white px-3 py-1.5 text-xs font-bold text-orange-700" disabled={busy} onClick={reissue}>{busy ? "Génération…" : "Générer mon code de livraison"}</button>}
      {!error && code && (
        <>
          <p className="text-2xl font-extrabold tracking-[0.3em] text-orange-700">
            {consumed ? "••••••" : code.code}
          </p>
          <p className="text-[11px] text-gray-600 mt-1">
            {consumed
              ? "Ce code a déjà servi à confirmer la livraison."
              : "Ne communiquez ce code au livreur qu'au moment où il vous remet le colis."}
          </p>
          {!consumed && (
            <>
              <p className="text-[11px] text-gray-500 mt-1">
                Valable jusqu&apos;au {new Date(code.expiresAt).toLocaleString("fr-FR")} ·{" "}
                {code.attemptsRemaining} tentative(s) restante(s).
              </p>
              {["driver_arrived_delivery","delivery_verification"].includes(status)&&<button
                type="button"
                onClick={reissue}
                disabled={busy}
                className="mt-2 text-[11px] font-bold px-3 py-1.5 rounded-lg bg-white border border-orange-200 text-orange-700 hover:bg-orange-100 disabled:opacity-50"
              >
                {busy ? "Génération…" : "Générer un nouveau code"}
              </button>}
            </>
          )}
        </>
      )}
    </div>
  );
}
