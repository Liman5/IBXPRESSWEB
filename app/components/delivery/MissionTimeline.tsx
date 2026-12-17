"use client";

/**
 * IBXpress – Livraison : journal de mission affiché aux parties prenantes (§27).
 *
 * Le journal est IMMUABLE : ce composant ne fait que le lire. Aucun événement
 * n'est jamais recalculé ni réordonné côté client (l'ordre vient du serveur).
 */

import { DELIVERY_STATUS_LABELS, type DeliveryStatus } from "../../lib/delivery/constants";
import type { DeliveryEvent } from "../../lib/delivery/types";

const EVENT_LABELS: Record<string, string> = {
  ORDER_CREATED: "Commande créée",
  DELIVERY_CREATED: "Expédition créée",
  DELIVERY_CONFIRMED: "Expédition confirmée",
  DELIVERY_CANCELLED: "Expédition annulée",
  QUOTE_REQUESTED: "Devis de livraison demandé",
  QUOTE_VALIDATED: "Tarif de livraison validé",
  DRIVER_ASSIGNED: "Livreur assigné",
  DRIVER_ACCEPTED: "Mission acceptée par le livreur",
  PICKUP_CONFIRMED: "Code de collecte validé",
  PACKAGE_PICKED_UP: "Colis récupéré",
  LOCATION_UPDATED: "Position mise à jour",
  LOCATION_UNAVAILABLE: "Localisation indisponible",
  DRIVER_ARRIVED_DELIVERY: "Livreur arrivé chez le client",
  DELIVERY_CODE_VERIFIED: "Code de livraison validé",
  DISTANCE_ESTIMATED: "Distance estimée",
  DRIVER_EARNING_PENDING: "Rémunération en attente",
  DRIVER_EARNING_AVAILABLE: "Rémunération disponible",
  DRIVER_EARNING_PAID: "Rémunération versée",
  DRIVER_EARNING_WITHHELD: "Rémunération retenue",
  DELIVERED: "Colis livré",
  DELIVERY_FAILED: "Livraison échouée",
  INCIDENT_CREATED: "Incident déclaré",
  STATUS_CHANGED: "Changement de statut",
};

const ACTOR_LABELS: Record<string, string> = {
  buyer: "Acheteur",
  seller: "Vendeur",
  driver: "Livreur",
  admin: "IBXpress",
  system: "Système",
  provider: "Partenaire",
};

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

function statusLabel(status: string | null): string | null {
  if (!status) return null;
  return DELIVERY_STATUS_LABELS[status as DeliveryStatus] ?? status;
}

export default function MissionTimeline({
  events,
  title = "Historique de la livraison",
}: {
  events: DeliveryEvent[];
  title?: string;
}) {
  return (
    <div>
      <p className="text-xs font-bold text-gray-700 mb-3">{title}</p>

      {events.length === 0 ? (
        <p className="text-xs text-gray-500">Aucun événement enregistré.</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {events.filter(event=>!event.eventType.startsWith("LOCATION_")).slice(-20).map((event) => {
            const from = statusLabel(event.statusFrom);
            const to = statusLabel(event.statusTo);
            return (
              <li key={event.id} className="flex gap-3">
                <span
                  className="mt-1 w-2 h-2 rounded-full bg-orange-400 shrink-0"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-gray-800">
                    {EVENT_LABELS[event.eventType] ?? "Événement de livraison"}
                  </p>
                  <p className="text-[11px] text-gray-400">
                    {formatDateTime(event.createdAt)} ·{" "}
                    {ACTOR_LABELS[event.actorType] ?? event.actorType}
                    {from && to && from !== to ? ` · ${from} → ${to}` : ""}
                    {event.lat !== null && event.lng !== null ? " · position enregistrée" : ""}
                  </p>
                  {typeof event.metadata.reason === "string" && event.metadata.reason.length > 0 && (
                    <p className="text-[11px] text-gray-500">Motif : {event.metadata.reason}</p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
