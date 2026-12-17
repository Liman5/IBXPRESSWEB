"use client";
import {locateForDeparture} from "../../lib/delivery/clientApi";

/**
 * IBXpress – Livraison : collecte du colis côté livreur (§13, §14).
 *
 * Le livreur :
 *  1. se déclare en route puis arrivé chez le vendeur (suivi, §17) ;
 *  2. saisit le code de collecte DICTÉ PAR LE VENDEUR (jamais affiché ici) ;
 *  3. ajoute éventuellement une preuve (photo, poids, numéro de colis).
 *
 * Une photo n'est exigée que si la politique IBXpress le prévoit (colis de
 * valeur élevée) : le serveur le rappelle le cas échéant.
 */

import { useCallback, useEffect, useState } from "react";

import {
  deliveryApiFetch,
  deliveryApiUpload,
  formatApiDetails,
} from "../../lib/delivery/clientApi";
import { CODE_FAILURE_MESSAGES, PROOF_KIND_LABELS, type CodeFailureReason } from "../../lib/delivery/codePolicy";
import { DELIVERY_CONFIG } from "../../lib/delivery/config";
import CelebrationDialog from "../ui/CelebrationDialog";
import { DELIVERY_STATUS, type DeliveryStatus } from "../../lib/delivery/constants";
import type {
  DriverMissionView,
  MissionProofsResponse,
  PickupVerifyResponse,
  ProofViewPayload,
} from "../../lib/delivery/apiTypes";

interface Props {
  view: DriverMissionView;
  onChanged: () => void | Promise<void>;
}

const PROOF_UPLOAD_KINDS = [
  { value: "pickup_photo", label: "Photo du colis" },
  { value: "packaging_photo", label: "Photo de l'emballage" },
] as const;

const TEXT_PROOF_KINDS = [
  { value: "weight", label: "Poids relevé (kg)" },
  { value: "package_number", label: "Numéro de colis" },
] as const;

async function getPosition(): Promise<{ lat: number; lng: number; accuracy: number } | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return null;
  return new Promise((resolve) => {
    const timeout = setTimeout(() => resolve(null), 5000);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        clearTimeout(timeout);
        resolve({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
        });
      },
      () => {
        clearTimeout(timeout);
        resolve(null);
      },
      { timeout: 5000 },
    );
  });
}

const PICKED_UP_OR_LATER: readonly DeliveryStatus[] = [
  DELIVERY_STATUS.PICKED_UP,
  DELIVERY_STATUS.IN_TRANSIT,
  DELIVERY_STATUS.DRIVER_ARRIVED_DELIVERY,
  DELIVERY_STATUS.DELIVERY_VERIFICATION,
  DELIVERY_STATUS.DELIVERED,
];

export default function DriverPickupControls({ view, onChanged }: Props) {
  const { mission } = view;
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [celebration, setCelebration] = useState<{
    title: string;
    message: string;
    detail: string;
  } | null>(null);
  const [pendingPhoto,setPhoto]=useState<{kind:string;file:File}>();
 const [photoUrl,setPhotoUrl]=useState("");
 useEffect(()=>{if(!pendingPhoto){setPhotoUrl("");return}const url=URL.createObjectURL(pendingPhoto.file);setPhotoUrl(url);return ()=>URL.revokeObjectURL(url)},[pendingPhoto]);
 const [proofs, setProofs] = useState<ProofViewPayload[]>([]);
  const [textKind, setTextKind] = useState<string>("weight");
  const [textValue, setTextValue] = useState("");

  const loadProofs = useCallback(async () => {
    const result = await deliveryApiFetch<MissionProofsResponse>(
      `/api/delivery/missions/${mission.id}/proofs`,
    );
    if (result.ok) setProofs(result.data.proofs);
  }, [mission.id]);

  useEffect(() => {
    loadProofs();
  }, [loadProofs]);

  const status = mission.status as DeliveryStatus;
  const canValidateCode =
    status === DELIVERY_STATUS.DRIVER_ARRIVED_PICKUP ||
    status === DELIVERY_STATUS.PICKUP_VERIFICATION;
  const pickedUp = PICKED_UP_OR_LATER.includes(status);

  async function progress(action: "en_route" | "arrived_pickup") {
    setBusy(true);
    if(action==="en_route"&&!await locateForDeparture(mission.id)){
      setBusy(false);setError("Activez le GPS précis, puis réessayez à l’extérieur.");return;
    }
    setError("");
    setInfo("");
    const result = await deliveryApiFetch<{ mission: unknown }>(
      `/api/delivery/driver/missions/${mission.id}/progress`,
      { method: "POST", body: JSON.stringify({ action }) },
    );
    setBusy(false);
    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }
    setInfo(action === "en_route" ? "Bon trajet !" : "Arrivée enregistrée.");
    await onChanged();
  }

  async function sendProof(form: FormData) {
    const position = await getPosition();
    if (position) {
      form.append("lat", String(position.lat));
      form.append("lng", String(position.lng));
      form.append("accuracy", String(position.accuracy));
    }

    const result = await deliveryApiUpload<{ proof: ProofViewPayload }>(
      `/api/delivery/driver/missions/${mission.id}/proofs`,
      form,
    );
    setBusy(false);
    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return false;
    }
    setInfo("Preuve enregistrée.");
    await loadProofs();
    return true;
  }

  async function uploadProofFile(kind: string, file: File | null) {
    if (!file) return;
    setBusy(true);
    setError("");
    setInfo("");
    const form = new FormData();
    form.append("kind", kind);
    form.append("file", file);
    if(await sendProof(form))setPhoto(undefined);
  }

  async function addTextProof() {
    if (textValue.trim().length === 0) return;
    setBusy(true);
    setError("");
    setInfo("");
    const form = new FormData();
    form.append("kind", textKind);
    form.append("valueText", textValue.trim());
    const ok = await sendProof(form);
    if (ok) setTextValue("");
  }

  async function submitCode() {
    setBusy(true);
    setError("");
    setInfo("");
    const result = await deliveryApiFetch<PickupVerifyResponse>(
      `/api/delivery/driver/missions/${mission.id}/pickup-code`,
      { method: "POST", body: JSON.stringify({ code: code.trim() }) },
    );
    setBusy(false);

    if (!result.ok) {
      const reason = (result.details as { reason?: string } | undefined)?.reason;
      const known = reason && reason in CODE_FAILURE_MESSAGES;
      setError(
        known
          ? CODE_FAILURE_MESSAGES[reason as CodeFailureReason]
          : `${result.error} ${formatApiDetails(result.details)}`.trim(),
      );
      setCode("");
      return;
    }

    setCode("");
    setCelebration({
      title: "Colis récupéré chez le vendeur 🎉",
      message: "Vous pouvez partir vers le client. Le vendeur et le client ont été prévenus.",
      detail: "Le suivi de position continue pendant toute la course.",
    });
    setInfo("");
    await onChanged();
  }

  return (
    <div className="mt-3 pt-3 border-t border-orange-100 flex flex-col gap-3">
      {error && (
        <div className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
          {error}
        </div>
      )}
      {info && (
        <div className="text-xs text-green-700 bg-green-50 border border-green-100 rounded-xl px-3 py-2">
          {info}
        </div>
      )}

      {pickedUp ? (
        <p className="text-xs font-semibold text-green-700">
          Colis récupéré · Prochaine étape, la remise au client.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {status === DELIVERY_STATUS.DRIVER_ACCEPTED && (
              <button
                type="button"
                disabled={busy}
                onClick={() => progress("en_route")}
                className="text-xs font-bold px-3 py-2 rounded-xl bg-white border border-orange-200 text-orange-700 hover:bg-orange-50 disabled:opacity-50"
              >
                Je pars vers le vendeur
              </button>
            )}
            {status===DELIVERY_STATUS.DRIVER_EN_ROUTE_TO_PICKUP && (
              <button
                type="button"
                disabled={busy}
                onClick={() => progress("arrived_pickup")}
                className="text-xs font-bold px-3 py-2 rounded-xl bg-white border border-orange-200 text-orange-700 hover:bg-orange-50 disabled:opacity-50"
              >
                Je suis arrivé chez le vendeur
              </button>
            )}
          </div>


          {canValidateCode && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold text-gray-700">
                Code de collecte (dicté par le vendeur — jamais envoyé au livreur par l&apos;app)
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={code}
                  onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, ""))}
                  inputMode="numeric"
                  maxLength={DELIVERY_CONFIG.codes.length}
                  placeholder={"•".repeat(DELIVERY_CONFIG.codes.length)}
                  className="w-36 border border-gray-200 rounded-xl px-3 py-2 text-center text-lg font-bold tracking-[0.35em] focus:outline-none focus:ring-2 focus:ring-orange-400"
                />
                <button
                  type="button"
                  disabled={busy || code.trim().length !== DELIVERY_CONFIG.codes.length}
                  onClick={submitCode}
                  className="text-xs font-bold px-4 py-2.5 rounded-xl bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50"
                >
                  {busy ? "Vérification…" : "Valider la collecte"}
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <p className="text-xs font-semibold text-gray-700">
              Preuves de collecte
            </p>
            <div className="flex flex-wrap gap-2">
              {PROOF_UPLOAD_KINDS.map((kind) => (
                <label
                  key={kind.value}
                  className="text-xs font-bold px-3 py-2 rounded-xl bg-gray-100 text-gray-700 hover:bg-gray-200 cursor-pointer"
                >
                  {kind.label}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(event) => {
                      const file = event.target.files?.[0] ?? null;
                      if(file)setPhoto({kind:kind.value,file});
                      event.target.value = "";
                    }}
                  />
                </label>
              ))}
            </div>
            {pendingPhoto&&photoUrl&&<div className="space-y-2"><img src={photoUrl} alt="Aperçu de la preuve" className="h-36 object-contain"/><button type="button" disabled={busy} onClick={()=>void uploadProofFile(pendingPhoto.kind,pendingPhoto.file)}>Envoyer la photo</button><button type="button" disabled={busy} onClick={()=>setPhoto(undefined)}>Retirer</button></div>}
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={textKind}
                onChange={(event) => setTextKind(event.target.value)}
                className="border border-gray-200 rounded-xl px-3 py-2 text-xs"
              >
                {TEXT_PROOF_KINDS.map((kind) => (
                  <option key={kind.value} value={kind.value}>
                    {kind.label}
                  </option>
                ))}
              </select>
              <input
                value={textValue}
                onChange={(event) => setTextValue(event.target.value)}
                placeholder="Valeur relevée"
                className="flex-1 min-w-32 border border-gray-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
              <button
                type="button"
                disabled={busy || textValue.trim().length === 0}
                onClick={addTextProof}
                className="text-xs font-bold px-3 py-2 rounded-xl bg-gray-100 text-gray-700 hover:bg-gray-200 disabled:opacity-50"
              >
                Ajouter
              </button>
            </div>

            {proofs.length > 0 && (
              <ul className="text-[11px] text-gray-500 list-disc pl-4">
                {proofs.map((proof) => (
                  <li key={proof.id}>
                    {PROOF_KIND_LABELS[proof.kind as keyof typeof PROOF_KIND_LABELS] ?? proof.kind}
                    {proof.valueText ? ` · ${proof.valueText}` : ""}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      {/* POPUP DE RÉUSSITE : le colis est récupéré (avec confettis). */}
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

