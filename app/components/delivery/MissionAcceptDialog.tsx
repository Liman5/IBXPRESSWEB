"use client";

/**
 * IBXpress – confirmation AVANT d'accepter une mission (web).
 *
 * Même logique que l'application mobile : le livreur voit le trajet, la distance
 * et la durée estimées, sa rémunération, le colis et le risque, puis confirme en
 * connaissance de cause. Les valeurs sont des ESTIMATIONS calculées par le
 * serveur ; si elles ne sont pas encore disponibles, l'écran le dit au lieu
 * d'inventer un délai.
 */

import { DELIVERY_MODE_LABELS, type DeliveryMode } from "../../lib/delivery/constants";
import { MISSION_RISK_LABELS, type MissionRiskLevel } from "../../lib/delivery/missionVisibility";
import { describeDropoffDetails } from "../../lib/delivery/missionDisplay";
import { retakeBlockedNotice } from "../../lib/delivery/missionCooldown";
import type { DriverMissionView } from "../../lib/delivery/apiTypes";

function formatAmount(amount: number | null, currency: string): string {
  if (amount === null) return "non défini";
  return `${amount.toLocaleString("fr-FR")} ${currency}`;
}

export default function MissionAcceptDialog({
  view,
  open,
  busy,
  declineReason,
  onDeclineReasonChange,
  onClose,
  onConfirm,
  onDecline,
}: {
  view: DriverMissionView | null;
  open: boolean;
  busy: boolean;
  declineReason: string;
  onDeclineReasonChange: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
  onDecline: () => void;
}) {
  if (!open || !view) return null;

  const { mission, risk, payoutAmount } = view;
  const distance = mission.pricing.distanceKm;
  const duration = mission.pricing.durationMinutes;
  const currency = mission.pricing.currency;
  // §6/§20.5 : mission refusée ou libérée il y a moins de 24 h par ce livreur.
  const retakeNotice = retakeBlockedNotice(view.retakeBlockedUntil);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-gray-900/60 p-0 sm:p-4">
      <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h3 className="font-extrabold text-gray-900">Confirmer l&apos;acceptation</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100"
            aria-label="Fermer"
          >
            <span className="material-icons text-xl" aria-hidden="true">close</span>
          </button>
        </div>

        <div className="px-6 py-5 overflow-y-auto flex flex-col gap-4">
          <div className="rounded-xl bg-gray-50 p-3 flex flex-col gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold text-gray-800">
              <span className="material-icons text-base text-orange-500" aria-hidden="true">trip_origin</span>
              {mission.pickup.city ?? mission.pickup.address}
            </p>
            <p className="flex items-center gap-2 text-sm font-semibold text-gray-800">
              <span className="material-icons text-base text-green-600" aria-hidden="true">place</span>
              {mission.dropoff.city ?? mission.dropoff.address}
            </p>
            {describeDropoffDetails(mission.dropoff) && (
              <p className="text-xs text-amber-700 pl-6">
                {describeDropoffDetails(mission.dropoff)}
              </p>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-gray-100 py-3 text-center">
              <p className="text-sm font-extrabold text-gray-900">
                {distance !== null ? `${distance.toFixed(1)} km` : "n.c."}
              </p>
              <p className="text-[10px] text-gray-500">Distance estimée</p>
            </div>
            <div className="rounded-xl border border-gray-100 py-3 text-center">
              <p className="text-sm font-extrabold text-gray-900">
                {duration !== null ? `~${duration} min` : "n.c."}
              </p>
              <p className="text-[10px] text-gray-500">Durée estimée</p>
            </div>
            <div className="rounded-xl border border-gray-100 py-3 text-center">
              <p className="text-sm font-extrabold text-orange-600">
                {formatAmount(payoutAmount, currency)}
              </p>
              <p className="text-[10px] text-gray-500">Rémunération</p>
            </div>
          </div>

          <div className="text-xs text-gray-600 flex flex-col gap-1.5">
            <p className="flex justify-between border-b border-gray-100 pb-1.5">
              <span className="font-semibold">Colis</span>
              <span>
                {mission.parcel.weightKg !== null ? `${mission.parcel.weightKg} kg` : "poids n.c."}
                {mission.parcel.isFragile ? " · fragile" : ""}
              </span>
            </p>
            <p className="flex justify-between border-b border-gray-100 pb-1.5">
              <span className="font-semibold">Valeur déclarée</span>
              <span>{formatAmount(mission.parcel.value, currency)}</span>
            </p>
            <p className="flex justify-between border-b border-gray-100 pb-1.5">
              <span className="font-semibold">Niveau de risque</span>
              <span>{MISSION_RISK_LABELS[risk.level as MissionRiskLevel] ?? risk.level}</span>
            </p>
            <p className="flex justify-between">
              <span className="font-semibold">Mode de livraison</span>
              <span>{DELIVERY_MODE_LABELS[mission.mode as DeliveryMode] ?? mission.mode}</span>
            </p>
          </div>

          {/*
            §6/§20.5 : le livreur a refusé ou libéré cette mission il y a moins de
            24 h. La décision appartient à la base (`delivery_accept_mission`) :
            on l'annonce AVANT le clic plutôt que de laisser afficher une erreur.
          */}
          {retakeNotice !== null && (
            <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-800 flex gap-2">
              <span className="material-icons text-base shrink-0" aria-hidden="true">hourglass_top</span>
              <div className="flex flex-col gap-1.5">
                <p className="font-extrabold">Reprise impossible pour le moment</p>
                <p>{retakeNotice}</p>
                <p>
                  La mission reste affichée car elle est toujours ouverte : un autre livreur peut la
                  prendre entre-temps.
                </p>
              </div>
            </div>
          )}

          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex gap-2">
            <span className="material-icons text-base shrink-0" aria-hidden="true">schedule</span>
            <div className="flex flex-col gap-1.5">
              <p className="font-extrabold">Ce que vous acceptez</p>
              <p>
                Récupérer le colis chez le vendeur avec le{" "}
                <span className="font-extrabold">code de collecte</span>, puis le livrer au client
                dans le délai estimé{duration !== null ? ` d'environ ${duration} min` : ""}
                {distance !== null ? ` (${distance.toFixed(1)} km)` : ""}. La remise finale est
                confirmée par le <span className="font-extrabold">code de livraison</span> du client.
              </p>
              {distance === null && (
                <p>
                  La distance et la durée ne sont pas encore calculées par le serveur : elles
                  s&apos;afficheront dès que l&apos;itinéraire sera disponible.
                </p>
              )}
              <p>Votre position est suivie pendant la mission (nécessaire au suivi client).</p>
            </div>
          </div>

          <input
            value={declineReason}
            onChange={(event) => onDeclineReasonChange(event.target.value)}
            placeholder="Motif de refus (facultatif)"
            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        </div>

        <div className="flex gap-2 px-6 py-4 border-t border-gray-100">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="flex-1 py-3 rounded-xl border border-gray-200 text-sm font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-60"
          >
            Fermer
          </button>
          <button
            type="button"
            onClick={onDecline}
            disabled={busy}
            className="flex-1 py-3 rounded-xl border border-red-200 text-sm font-bold text-red-600 hover:bg-red-50 disabled:opacity-60"
          >
            Refuser
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy || retakeNotice !== null}
            className="flex-[1.4] py-3 rounded-xl bg-green-600 text-white text-sm font-extrabold hover:bg-green-700 disabled:opacity-60"
          >
            {busy
              ? "Traitement…"
              : retakeNotice !== null
                ? "Reprise après 24 h"
                : "Accepter la mission"}
          </button>
        </div>
      </div>
    </div>
  );
}
