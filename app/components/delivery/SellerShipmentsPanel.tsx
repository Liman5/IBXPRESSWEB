"use client";

/**
 * IBXpress – Livraison : expéditions côté vendeur (§6, §29).
 *
 * Le vendeur crée l'expédition d'un de ses articles (mode + colis + adresse de
 * livraison), confirme l'envoi (§1 : commande payée/confirmée), valide un devis
 * de livraison (§3) ou annule avant collecte. Le prix est TOUJOURS calculé par
 * le serveur : aucun montant n'est envoyé depuis ce formulaire.
 */

import { useCallback, useEffect, useState } from "react";

import MissionTimeline from "./MissionTimeline";
import MissionDistancePanel from "./MissionDistancePanel";
import SellerTeamAssignment from "./SellerTeamAssignment";
import SellerCarrierPanel from "./SellerCarrierPanel";
import MissionIssuePanel from "./MissionIssuePanel";
import SellerPickupCodePanel from "./SellerPickupCodePanel";
import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import {
  DELIVERY_MODE_LABELS,
  DELIVERY_STATUS_LABELS,
  MISSION_MODES,
  type DeliveryMode,
  type DeliveryStatus,
} from "../../lib/delivery/constants";
import type {
  MissionActionResponse,
  MissionsListResponse,
} from "../../lib/delivery/apiTypes";
import type { DeliveryOrder } from "../../lib/delivery/types";

const STATUS_STYLES: Record<string, string> = {
  created: "bg-gray-100 text-gray-700",
  waiting_for_driver: "bg-orange-100 text-orange-700",
  driver_assigned: "bg-blue-100 text-blue-700",
  cancelled: "bg-red-100 text-red-700",
};

const EMPTY_FORM = {
  orderId: "",
  mode: "ibxpress_driver" as DeliveryMode,
  description: "",
  value: "",
  weightKg: "",
  isFragile: false,
  address: "",
  city: "",
  contactName: "",
  contactPhone: "",
  instructions: "",
};

function formatAmount(amount: number | null, currency: string): string {
  if (amount === null) return "sur devis";
  return `${amount.toLocaleString("fr-FR")} ${currency}`;
}

export default function SellerShipmentsPanel() {
  const [missions, setMissions] = useState<MissionsListResponse["missions"]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [quotingId, setQuotingId] = useState<string | null>(null);
  const [quoteAmount, setQuoteAmount] = useState("");
  const [cancelReasons, setCancelReasons] = useState<Record<string, string>>({});
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setError("");
    const result = await deliveryApiFetch<MissionsListResponse>(
      "/api/delivery/missions?scope=seller",
    );
    if (!result.ok) {
      if (result.status !== 401 && result.status !== 403) {
        setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      }
      setMissions([]);
    } else {
      setMissions(result.data.missions);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function createShipment() {
    setCreating(true);
    setError("");
    setInfo("");

    const result = await deliveryApiFetch<{ mission: DeliveryOrder }>("/api/delivery/missions", {
      method: "POST",
      body: JSON.stringify({
        orderId: form.orderId.trim(),
        mode: form.mode,
        parcel: {
          description: form.description.trim() || null,
          value: form.value.trim() === "" ? 0 : Number(form.value),
          weightKg: form.weightKg.trim() === "" ? null : Number(form.weightKg),
          isFragile: form.isFragile,
        },
        dropoff: {
          address: form.address.trim(),
          city: form.city.trim() || null,
          contactName: form.contactName.trim() || null,
          contactPhone: form.contactPhone.trim() || null,
          instructions: form.instructions.trim() || null,
        },
      }),
    });

    setCreating(false);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }

    setInfo(
      result.data.mission.pricing.requiresQuote
        ? "Expédition créée. Le tarif doit être validé avant confirmation."
        : "Expédition créée. Confirmez-la pour déclencher la recherche d'un livreur.",
    );
    setForm({ ...EMPTY_FORM });
    await load();
  }

  async function runAction(
    mission: DeliveryOrder,
    action: "confirm" | "cancel" | "validate_quote",
    payload: Record<string, unknown> = {},
  ) {
    setBusyId(mission.id);
    setError("");
    setInfo("");
    const result = await deliveryApiFetch<MissionActionResponse>(
      `/api/delivery/missions/${mission.id}/actions`,
      { method: "POST", body: JSON.stringify({ action, ...payload }) },
    );
    setBusyId(null);
    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }
    setQuotingId(null);
    setQuoteAmount("");
    await load();
  }

  return (
    <div className="flex flex-col gap-6">
      {/* ── Création d'une expédition (§6) ─────────────────────────────────── */}
      <div className="bg-white rounded-2xl border border-gray-100 p-6">
        <h2 className="font-bold text-gray-900 mb-1 flex items-center gap-2">
          <span className="material-icons text-orange-500 text-xl" aria-hidden="true">
            local_shipping
          </span>
          Préparer une expédition
        </h2>
        <p className="text-xs text-gray-400 mb-5">
          Indiquez la commande à expédier et l&apos;adresse de livraison. Le tarif est calculé par
          IBXpress à partir de votre grille&nbsp;: aucun montant n&apos;est saisi ici.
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            value={form.orderId}
            onChange={(event) => setForm({ ...form, orderId: event.target.value })}
            placeholder="Identifiant de la commande (UUID)"
            className="sm:col-span-2 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
          <select
            value={form.mode}
            onChange={(event) => setForm({ ...form, mode: event.target.value as DeliveryMode })}
            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          >
            {MISSION_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {DELIVERY_MODE_LABELS[mode]}
              </option>
            ))}
          </select>
          <input
            value={form.description}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
            placeholder="Contenu du colis"
            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
          <input
            value={form.value}
            onChange={(event) => setForm({ ...form, value: event.target.value })}
            placeholder="Valeur déclarée (FCFA)"
            inputMode="numeric"
            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
          <input
            value={form.weightKg}
            onChange={(event) => setForm({ ...form, weightKg: event.target.value })}
            placeholder="Poids (kg)"
            inputMode="numeric"
            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
          <input
            value={form.address}
            onChange={(event) => setForm({ ...form, address: event.target.value })}
            placeholder="Adresse de livraison"
            className="sm:col-span-2 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
          <input
            value={form.city}
            onChange={(event) => setForm({ ...form, city: event.target.value })}
            placeholder="Ville de livraison"
            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
          <input
            value={form.contactPhone}
            onChange={(event) => setForm({ ...form, contactPhone: event.target.value })}
            placeholder="Téléphone du destinataire"
            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
          <input
            value={form.contactName}
            onChange={(event) => setForm({ ...form, contactName: event.target.value })}
            placeholder="Nom du destinataire"
            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
          <input
            value={form.instructions}
            onChange={(event) => setForm({ ...form, instructions: event.target.value })}
            placeholder="Instructions de livraison"
            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        </div>

        <div className="flex flex-wrap items-center gap-4 mt-4">
          <label className="flex items-center gap-2 select-none cursor-pointer">
            <input
              type="checkbox"
              checked={form.isFragile}
              onChange={(event) => setForm({ ...form, isFragile: event.target.checked })}
              className="w-4 h-4 accent-orange-500"
            />
            <span className="text-sm text-gray-700">Colis fragile</span>
          </label>
          <button
            type="button"
            onClick={createShipment}
            disabled={
              creating || form.orderId.trim().length === 0 || form.address.trim().length < 5
            }
            className="px-5 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition-colors text-sm disabled:opacity-50"
          >
            {creating ? "Création…" : "Créer l'expédition"}
          </button>
        </div>
      </div>

      {loading && <p className="text-sm text-gray-500">Chargement de vos expéditions…</p>}

      {!loading && missions.length === 0 && (
        <p className="text-sm text-gray-500">Aucune expédition enregistrée pour l&apos;instant.</p>
      )}

      {!loading &&
        missions.map(({ mission, events }) => {
          const open = expandedId === mission.id;
          const canQuote = mission.status === "created" && mission.pricing.requiresQuote;
          const canConfirm = mission.status === "created" && !mission.pricing.requiresQuote;
          const canCancel =
            mission.status === "created" ||
            mission.status === "waiting_for_driver" ||
            mission.status === "driver_assigned";

          return (
            <div key={mission.id} className="bg-white rounded-2xl border border-gray-100 p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold text-gray-900">
                    Commande #{mission.orderId.slice(0, 8)}
                    <span
                      className={`ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        STATUS_STYLES[mission.status] ?? "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {DELIVERY_STATUS_LABELS[mission.status as DeliveryStatus] ?? mission.status}
                    </span>
                  </p>
                  <p className="text-xs text-gray-500 mt-1">
                    {DELIVERY_MODE_LABELS[mission.mode as DeliveryMode] ?? mission.mode} · vers{" "}
                    {mission.dropoff.address}
                    {mission.dropoff.city ? `, ${mission.dropoff.city}` : ""}
                  </p>
                  <p className="text-xs text-gray-400 mt-1">
                    Produit {mission.pricing.productAmount.toLocaleString("fr-FR")}{" "}
                    {mission.pricing.currency} · livraison{" "}
                    {formatAmount(mission.pricing.deliveryFee, mission.pricing.currency)} · vous
                    recevez{" "}
                    {mission.pricing.sellerAmount === null
                      ? "—"
                      : `${mission.pricing.sellerAmount.toLocaleString("fr-FR")} ${
                          mission.pricing.currency
                        }`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setExpandedId(open ? null : mission.id)}
                  className="shrink-0 text-xs font-bold px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200"
                >
                  {open ? "Masquer le suivi" : "Suivi"}
                </button>
              </div>

              {open && (
                <div className="mt-4 border-t border-gray-100 pt-4">
                  <MissionDistancePanel
                    missionId={mission.id}
                    storedKm={mission.pricing.distanceKm}
                    storedMinutes={mission.pricing.durationMinutes}
                    editable={[
                      "created",
                      "waiting_for_driver",
                      "driver_assigned",
                    ].includes(mission.status)}
                    onChanged={load}
                  />
                  <SellerTeamAssignment mission={mission} onChanged={load} />
                  {mission.mode === "external_carrier" && (
                    <SellerCarrierPanel mission={mission} onChanged={load} />
                  )}
                  <MissionIssuePanel missionId={mission.id} />
                  <MissionTimeline events={events} />
                </div>
              )}

              {[
                "driver_accepted",
                "driver_en_route_to_pickup",
                "driver_arrived_pickup",
                "pickup_verification",
              ].includes(mission.status) && (
                <div className="mt-4">
                  <SellerPickupCodePanel missionId={mission.id} />
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center gap-2">
                {canQuote && (
                  <>
                    <input
                      value={quotingId === mission.id ? quoteAmount : ""}
                      onFocus={() => {
                        setQuotingId(mission.id);
                        setQuoteAmount("");
                      }}
                      onChange={(event) => setQuoteAmount(event.target.value)}
                      placeholder="Montant du devis (FCFA)"
                      inputMode="numeric"
                      className="w-48 border border-gray-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
                    />
                    <button
                      type="button"
                      disabled={busyId === mission.id || Number(quoteAmount) <= 0}
                      onClick={() =>
                        runAction(mission, "validate_quote", { quoteAmount: Number(quoteAmount) })
                      }
                      className="text-xs font-bold px-4 py-2 rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                    >
                      Valider le tarif
                    </button>
                  </>
                )}

                {canConfirm && (
                  <button
                    type="button"
                    disabled={busyId === mission.id}
                    onClick={() => runAction(mission, "confirm")}
                    className="text-xs font-bold px-4 py-2 rounded-xl bg-green-500 text-white hover:bg-green-600 disabled:opacity-50"
                  >
                    Confirmer l&apos;expédition
                  </button>
                )}

                {canCancel && (
                  <>
                    <input
                      value={cancelReasons[mission.id] ?? ""}
                      onChange={(event) =>
                        setCancelReasons((current) => ({
                          ...current,
                          [mission.id]: event.target.value,
                        }))
                      }
                      placeholder="Motif d'annulation"
                      className="flex-1 min-w-40 border border-gray-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
                    />
                    <button
                      type="button"
                      disabled={busyId === mission.id}
                      onClick={() =>
                        runAction(mission, "cancel", {
                          reason: cancelReasons[mission.id]?.trim() || null,
                        })
                      }
                      className="text-xs font-bold px-4 py-2 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-50"
                    >
                      Annuler
                    </button>
                  </>
                )}

                {mission.pricing.requiresQuote && mission.status !== "created" && (
                  <span className="text-xs text-amber-700">
                    Devis non validé&nbsp;: l&apos;expédition ne peut pas être confirmée.
                  </span>
                )}
              </div>
            </div>
          );
        })}
    </div>
  );
}

