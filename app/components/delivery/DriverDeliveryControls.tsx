"use client";
import {locateForDeparture} from "../../lib/delivery/clientApi";

/**
 * IBXpress – Livraison : remise du colis au client (§18, §19, §28).
 *
 * Le livreur :
 *  1. part en transit après la collecte ;
 *  2. signale son arrivée chez le client ;
 *  3. saisit le code communiqué par le CLIENT (jamais le sien) ;
 *  4. peut joindre une preuve de livraison (facultative par défaut, §19).
 *
 * Le code saisi est vérifié côté serveur ; l'interface ne décide rien.
 */

import { useEffect, useState } from "react";

import { deliveryApiFetch, deliveryApiUpload } from "../../lib/delivery/clientApi";
import { DELIVERY_STATUS, type DeliveryStatus } from "../../lib/delivery/constants";
import CelebrationDialog from "../ui/CelebrationDialog";
import type {
  DriverMissionView,
  MissionProofsResponse,
  PickupVerifyResponse,
} from "../../lib/delivery/apiTypes";

interface Props {
  view: DriverMissionView;
  onChanged: () => void;
}

const DELIVERY_PROOF_OPTIONS = [
  { value: "delivery_photo", label: "Photo du colis livré" },
  { value: "signature", label: "Signature du client" },
  { value: "package_number", label: "Numéro de colis" },
];

function DeliveryProofForm({ missionId, onChanged }: { missionId: string; onChanged: () => void }) {
  const [kind, setKind] = useState("delivery_photo");
  const [file, setFile] = useState<File | null>(null);
  const [valueText, setValueText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit() {
    setBusy(true);
    setMessage("");
    try {
      const form = new FormData();
      form.append("kind", kind);
      if (file) form.append("file", file);
      if (valueText.trim()) form.append("valueText", valueText.trim());

      const result = await deliveryApiUpload<MissionProofsResponse>(
        `/api/delivery/driver/missions/${missionId}/proofs`,
        form,
      );

      if (!result.ok) {
        setMessage(result.error);
        return;
      }
      setMessage("Preuve enregistrée.");
      setFile(null);
      setValueText("");
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 border-t border-orange-100 pt-3">
      <p className="text-[11px] font-bold text-gray-700 mb-2">
        Preuve de livraison (facultative)
      </p>
      <div className="flex flex-col sm:flex-row gap-2">
        <select
          value={kind}
          onChange={(event) => setKind(event.target.value)}
          className="border border-gray-200 rounded-lg px-2 py-2 text-xs"
        >
          {DELIVERY_PROOF_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>

        {kind === "package_number" ? (
          <input
            value={valueText}
            onChange={(event) => setValueText(event.target.value)}
            placeholder="Numéro de colis"
            className="flex-1 border border-gray-200 rounded-lg px-2 py-2 text-xs"
          />
        ) : (
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            className="flex-1 border border-gray-200 rounded-lg px-2 py-1.5 text-xs"
          />
        )}

        <button
          type="button"
          onClick={submit}
          disabled={busy || (!file && valueText.trim().length === 0)}
          className="shrink-0 text-xs font-bold px-3 py-2 rounded-lg bg-white border border-orange-200 text-orange-700 hover:bg-orange-50 disabled:opacity-50"
        >
          {busy ? "Envoi…" : "Ajouter"}
        </button>
      </div>
      {message && <p className="text-[11px] text-gray-600 mt-2">{message}</p>}
    </div>
  );
}

export default function DriverDeliveryControls({ view, onChanged }: Props) {
  const { mission } = view;
  const status = mission.status as DeliveryStatus;

  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [celebration, setCelebration] = useState<{
    title: string;
    message: string;
    detail: string;
  } | null>(null);

  /**
   * Paiement à la livraison (spec §21) : le livreur déclare ce qu'il encaisse
   * AVANT la remise. Sans cette déclaration, le code de livraison est refusé.
   */
  const [cod, setCod] = useState<{
    paymentStatus: string;
    expectedAmount: number;
    currency: string;
    collectedAmount: number | null;
    incident: string | null;
  } | null>(null);
  const [codAmount, setCodAmount] = useState("");
  const [codIncident, setCodIncident] = useState("");
  const [codMode, setCodMode] = useState<"collect" | "incident">("collect");

  useEffect(() => {
    let active = true;

    void (async () => {
      const result = await deliveryApiFetch<{ cod: typeof cod }>(
        `/api/delivery/driver/missions/${mission.id}/cod`,
      );
      if (!active || !result.ok) return;
      setCod(result.data.cod ?? null);
      if (result.data.cod) setCodAmount(String(result.data.cod.expectedAmount));
    })();

    return () => {
      active = false;
    };
  }, [mission.id]);

  async function declareCod(collected: boolean) {
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const result = await deliveryApiFetch<{ cod: typeof cod }>(
        `/api/delivery/driver/missions/${mission.id}/cod`,
        {
          method: "POST",
          body: JSON.stringify({
            collected,
            amount: collected ? Number(codAmount) : null,
            incident: collected ? null : codIncident,
          }),
        },
      );

      if (!result.ok) {
        setError(result.error);
        return;
      }

      setCod(result.data.cod ?? null);
      setMessage(
        collected
          ? "Encaissement enregistré. Vous pouvez maintenant saisir le code du client."
          : "Incident enregistré : la remise sera tracée sans paiement.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function progress(action: string) {
    setBusy(true);
    if((action==="en_route"||action==="in_transit")&&!await locateForDeparture(mission.id)){
      setBusy(false);setError("Activez le GPS précis, puis réessayez à l’extérieur.");return;
    }
    setError("");
    setMessage("");
    try {
      const result = await deliveryApiFetch<{ mission: typeof mission }>(
        `/api/delivery/driver/missions/${mission.id}/progress`,
        { method: "POST", body: JSON.stringify({ action }) },
      );

      if (!result.ok) {
        setError(result.error);
        return;
      }
      setMessage("Étape enregistrée.");
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await deliveryApiFetch<PickupVerifyResponse>(
        `/api/delivery/driver/missions/${mission.id}/delivery-code`,
        { method: "POST", body: JSON.stringify({ code }) },
      );

      if (!result.ok) {
        setError(result.error);
        return;
      }
      setCode("");
      setMessage("");
      /*
       * FIN DE MISSION : confirmation VISIBLE (popup + confettis). Le message
       * dit aussi ce qui est acquis (rémunération déposée) et ce qui suit.
       */
      setCelebration({
        title: "Mission effectuée avec succès 🎉",
        message:
          "Le colis a été remis au client. Votre rémunération est déposée dans votre portefeuille.",
        detail: "Le client et le vendeur ont été prévenus. Vous pouvez accepter d'autres missions.",
      });
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  const showProofForm =
    status === DELIVERY_STATUS.DRIVER_ARRIVED_DELIVERY ||
    status === DELIVERY_STATUS.DELIVERY_VERIFICATION ||
    status === DELIVERY_STATUS.DELIVERED;

  const canGoTransit = status === DELIVERY_STATUS.PICKED_UP;
  const canArrive = status === DELIVERY_STATUS.PICKED_UP || status === DELIVERY_STATUS.IN_TRANSIT;
  const canVerify =
    status === DELIVERY_STATUS.DRIVER_ARRIVED_DELIVERY ||
    status === DELIVERY_STATUS.DELIVERY_VERIFICATION;

  return (
    <div className="mt-3 border-t border-orange-100 pt-3">
      <p className="text-[11px] font-bold text-gray-700 mb-2">Remise au client</p>

      {(error || message) && (
        <p className={`text-[11px] mb-2 ${error ? "text-red-600" : "text-green-700"}`}>
          {error || message}
        </p>
      )}

      {/* Paiement à la livraison : à déclarer AVANT la remise (spec §21). Il ne
          porte que sur les FRAIS DE LIVRAISON — le produit est déjà payé. */}
      {cod && cod.paymentStatus !== "paid" && (
        <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-2.5">
          <p className="text-[11px] font-bold text-amber-800">
            Frais de livraison à encaisser — {Number(cod.expectedAmount).toLocaleString("fr-FR")}{" "}
            {cod.currency}
          </p>

          {cod.paymentStatus === "cod_collected" ? (
            <p className="text-[11px] text-green-700 mt-1">
              Encaissé : {Number(cod.collectedAmount ?? 0).toLocaleString("fr-FR")} {cod.currency}.
              Saisissez maintenant le code du client.
            </p>
          ) : cod.incident ? (
            <p className="text-[11px] text-red-700 mt-1">
              Remise sans paiement déclarée — motif : {cod.incident}
            </p>
          ) : (
            <div className="mt-2 space-y-2">
              {codMode === "collect" ? (
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    value={codAmount}
                    onChange={(event) => setCodAmount(event.target.value)}
                    className="w-28 border border-amber-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-amber-400"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void declareCod(true)}
                    className="text-xs font-bold px-3 py-1.5 rounded-lg bg-green-600 text-white hover:bg-green-700 disabled:opacity-50"
                  >
                    J&apos;ai encaissé
                  </button>
                  <button
                    type="button"
                    onClick={() => setCodMode("incident")}
                    className="text-[11px] font-semibold text-amber-800 underline"
                  >
                    Le client n&apos;a pas payé les frais
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <input
                    value={codIncident}
                    onChange={(event) => setCodIncident(event.target.value)}
                    placeholder="Motif (obligatoire : le colis part sans paiement)"
                    maxLength={500}
                    className="w-full border border-amber-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-amber-400"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy || codIncident.trim().length === 0}
                      onClick={() => void declareCod(false)}
                      className="text-xs font-bold px-3 py-1.5 rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      Déclarer l&apos;incident
                    </button>
                    <button
                      type="button"
                      onClick={() => setCodMode("collect")}
                      className="text-[11px] font-semibold text-gray-600 underline"
                    >
                      Retour
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {canGoTransit && (
          <button
            type="button"
            disabled={busy}
            onClick={() => progress("in_transit")}
            className="text-xs font-bold px-3 py-2 rounded-lg bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50"
          >
            Je pars vers le client
          </button>
        )}
        {canArrive && (
          <button
            type="button"
            disabled={busy}
            onClick={() => progress("arrived_delivery")}
            className="text-xs font-bold px-3 py-2 rounded-lg bg-white border border-orange-200 text-orange-700 hover:bg-orange-50 disabled:opacity-50"
          >
            Je suis arrivé chez le client
          </button>
        )}
      </div>

      {canVerify && (
        <div className="mt-3 flex flex-col sm:flex-row gap-2">
          <input
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, ""))}
            inputMode="numeric"
            maxLength={10}
            placeholder="Code de livraison donné par le client"
            className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm tracking-widest focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
          <button
            type="button"
            disabled={busy || code.length < 4}
            onClick={verify}
            className="shrink-0 text-xs font-bold px-4 py-2 rounded-xl bg-green-600 text-white hover:bg-green-700 disabled:opacity-50"
          >
            {busy ? "Vérification…" : "Valider la livraison"}
          </button>
        </div>
      )}

      {showProofForm && <DeliveryProofForm missionId={mission.id} onChanged={onChanged} />}

      {/* POPUP DE RÉUSSITE : mission terminée (avec confettis). */}
      <CelebrationDialog
        open={celebration !== null}
        title={celebration?.title ?? ""}
        message={celebration?.message ?? ""}
        detail={celebration?.detail ?? ""}
        onClose={() => setCelebration(null)}
      />
    </div>
  );
}
