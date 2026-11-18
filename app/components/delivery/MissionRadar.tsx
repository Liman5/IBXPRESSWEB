"use client";

/**
 * IBXpress – « radar » des missions disponibles (web).
 *
 * Ce que ce composant FAIT : il anime une recherche pendant que la page interroge
 * le serveur (rafraîchissement périodique) et fait apparaître chaque mission
 * proposée sous forme de point cliquable.
 *
 * Ce qu'il NE fait PAS : il ne détecte rien lui-même. C'est le serveur qui décide
 * (§11, §33) — zone, capacité, valeur du colis, niveau, disponibilité et suivi de
 * position actif. L'interface n'affiche que ce qu'il renvoie.
 *
 * Animations : uniquement `animate-spin` et `animate-ping` de Tailwind, aucune
 * librairie supplémentaire.
 */

import type { DriverMissionView } from "../../lib/delivery/apiTypes";
import { describeApproximateZone } from "../../lib/delivery/missionDisplay";

function formatAmount(amount: number | null, currency: string): string {
  if (amount === null) return "non défini";
  return `${amount.toLocaleString("fr-FR")} ${currency}`;
}

export default function MissionRadar({
  missions,
  searching,
  newIds,
  onSelect,
}: {
  missions: DriverMissionView[];
  searching: boolean;
  newIds: string[];
  onSelect: (view: DriverMissionView) => void;
}) {
  const size = 176;

  return (
    <div className="rounded-2xl border border-gray-100 p-4 flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <span className="w-9 h-9 rounded-xl bg-orange-50 flex items-center justify-center">
          <span className="material-icons text-orange-500" aria-hidden="true">radar</span>
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-gray-900">Missions autour de vous</p>
          <p className="text-xs text-gray-500">
            {searching
              ? "Recherche en cours… le serveur vérifie votre zone, votre niveau et votre capacité."
              : missions.length > 0
                ? `${missions.length} mission(s) disponible(s) maintenant.`
                : "Aucune mission disponible pour le moment."}
          </p>
        </div>
      </div>

      <div
        className="relative rounded-full bg-gray-50 border border-gray-200 overflow-hidden mx-auto"
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        <div className="absolute inset-[25%] rounded-full border border-gray-200" />
        <div className="absolute inset-[38%] rounded-full border border-orange-200" />

        {searching && (
          <>
            <div className="absolute inset-0 rounded-full border-2 border-orange-300 animate-ping [animation-duration:2.4s]" />
            <div className="absolute inset-0 animate-spin [animation-duration:2.6s]">
              <div className="absolute left-1/2 top-1/2 h-0.5 w-1/2 bg-orange-300 origin-left" />
            </div>
          </>
        )}

        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-orange-500 flex items-center justify-center">
          <span className="material-icons text-white text-base" aria-hidden="true">
            directions_bike
          </span>
        </div>

        {missions.slice(0, 6).map((view, index) => {
          const angle = (index / Math.max(missions.length, 1)) * Math.PI * 2;
          const distance = 30 + (index % 3) * 12;
          const isNew = newIds.includes(view.mission.id);

          return (
            <button
              key={view.mission.id}
              type="button"
              onClick={() => onSelect(view)}
              className={`absolute w-6 h-6 rounded-full flex items-center justify-center transition-transform ${
                isNew ? "bg-green-500 scale-125 ring-4 ring-green-200" : "bg-green-600 hover:scale-110"
              }`}
              style={{
                left: size / 2 - 12 + Math.cos(angle) * distance,
                top: size / 2 - 12 + Math.sin(angle) * distance,
              }}
              title="Voir la mission"
            >
              <span className="material-icons text-white text-xs" aria-hidden="true">
                local_shipping
              </span>
            </button>
          );
        })}
      </div>

      {missions.length === 0 && (
        <p className="text-xs text-gray-500 text-center">
          {searching
            ? "Laissez la page ouverte : une mission apparaîtra ici dès qu'un vendeur en aura besoin."
            : "Activez votre disponibilité pour recevoir des missions."}
        </p>
      )}


      {missions.map((view) => {
        const isNew = newIds.includes(view.mission.id);
        return (
          <button
            key={view.mission.id}
            type="button"
            onClick={() => onSelect(view)}
            className={`w-full text-left rounded-xl border px-3 py-2.5 flex items-center gap-3 transition-colors ${
              isNew
                ? "border-green-400 bg-green-50 ring-2 ring-green-200"
                : "border-gray-100 hover:border-orange-200 hover:bg-orange-50/40"
            }`}
          >
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-bold text-gray-900 truncate">
                {describeApproximateZone(view.mission.pickup)} →{" "}
                {describeApproximateZone(view.mission.dropoff)}
              </span>
              <span className="block text-xs text-gray-500 mt-0.5">
                {view.mission.pricing.distanceKm !== null
                  ? `${view.mission.pricing.distanceKm.toFixed(1)} km`
                  : "distance n.c."}
                {view.mission.pricing.durationMinutes !== null
                  ? ` · ~${view.mission.pricing.durationMinutes} min`
                  : ""}
                {view.mission.parcel.weightKg !== null
                  ? ` · ${view.mission.parcel.weightKg} kg`
                  : ""}
              </span>
            </span>
            <span className="text-sm font-extrabold text-orange-600 shrink-0">
              {formatAmount(view.payoutAmount, view.mission.pricing.currency)}
            </span>
            <span className="material-icons text-gray-400" aria-hidden="true">chevron_right</span>
          </button>
        );
      })}
    </div>
  );
}
