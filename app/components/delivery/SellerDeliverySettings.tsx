"use client";

/**
 * IBXpress – Livraison : « Paramètres → Livraison » du vendeur (§2, §3, §6).
 *
 * - Toutes les écritures passent par l'API serveur (jeton de session en en-tête).
 * - Si la session n'est pas disponible, l'interface bascule en mode local
 *   (localStorage) SANS jamais prétendre avoir enregistré en base.
 * - Zones / tarifs / points de collecte ne sont modifiables qu'en mode connecté :
 *   le serveur est la seule source de vérité.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import {
  COVERAGE_LEVEL_LABELS,
  DELIVERY_MODES,
  DELIVERY_MODE_LABELS,
  DELIVERY_RATE_MODELS,
  DELIVERY_RATE_MODEL_LABELS,
} from "../../lib/delivery/constants";
import type { DeliveryMode } from "../../lib/delivery/constants";
import type {
  CatalogCity,
  CatalogCountry,
  DeliverySettingsResponse,
} from "../../lib/delivery/apiTypes";
import type {
  DeliveryRate,
  DeliveryZone,
  SellerDeliverySettings,
  SellerPickupPoint,
} from "../../lib/delivery/types";

import DeliveryRatesEditor from "./DeliveryRatesEditor";
import DeliveryZonesEditor from "./DeliveryZonesEditor";
import PickupPointsEditor from "./PickupPointsEditor";

/** Clé historique utilisée par le tableau de bord vendeur (compatibilité). */
const LEGACY_STORAGE_KEY = "ibx_seller_delivery";

type SyncMode = "loading" | "connected" | "local" | "error";

const EMPTY_SETTINGS: SellerDeliverySettings = {
  sellerId: "",
  enabledModes: [DELIVERY_MODES.SELLER_PICKUP],
  defaultMode: DELIVERY_MODES.SELLER_PICKUP,
  supportsLocal: true,
  supportsNational: false,
  supportsInternational: false,
  countryCode: "TG",
  currency: "XOF",
  minDays: 1,
  maxDays: 5,
  defaultRateModel: DELIVERY_RATE_MODELS.SELLER_FLAT,
  freeDeliveryAbove: null,
  acceptsCod: false,
  requiresQuote: false,
  notes: null,
};

/** Récupère les anciens réglages localStorage (pour ne rien perdre). */
function readLegacySettings(): SellerDeliverySettings {
  if (typeof window === "undefined") return { ...EMPTY_SETTINGS };
  try {
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return { ...EMPTY_SETTINGS };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const minDays = Number(parsed.minDays);
    const maxDays = Number(parsed.maxDays);
    const freeAbove = Number(parsed.freeAbove);
    return {
      ...EMPTY_SETTINGS,
      minDays: Number.isFinite(minDays) ? minDays : EMPTY_SETTINGS.minDays,
      maxDays: Number.isFinite(maxDays) ? maxDays : EMPTY_SETTINGS.maxDays,
      freeDeliveryAbove: Number.isFinite(freeAbove) && freeAbove > 0 ? freeAbove : null,
      notes: typeof parsed.zones === "string" ? parsed.zones : null,
    };
  } catch {
    return { ...EMPTY_SETTINGS };
  }
}

/** Miroir localStorage : conserve la compatibilité avec le tableau de bord. */
function writeLegacyMirror(settings: SellerDeliverySettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      LEGACY_STORAGE_KEY,
      JSON.stringify({
        minDays: settings.minDays,
        maxDays: settings.maxDays,
        zones: settings.notes ?? settings.countryCode,
        freeAbove: settings.freeDeliveryAbove ?? "",
      }),
    );
  } catch {
    /* quota indisponible : sans conséquence */
  }
}

export default function SellerDeliverySettings() {
  const [mode, setMode] = useState<SyncMode>("loading");
  const [settings, setSettings] = useState<SellerDeliverySettings>({ ...EMPTY_SETTINGS });
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [rates, setRates] = useState<DeliveryRate[]>([]);
  const [pickupPoints, setPickupPoints] = useState<SellerPickupPoint[]>([]);
  const [countries, setCountries] = useState<CatalogCountry[]>([]);
  const [cities, setCities] = useState<CatalogCity[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    setError("");

    const catalog = await deliveryApiFetch<{ countries: CatalogCountry[]; cities: CatalogCity[] }>(
      "/api/delivery/catalog",
    );
    if (catalog.ok) {
      setCountries(catalog.data.countries);
      setCities(catalog.data.cities);
    }

    const result = await deliveryApiFetch<DeliverySettingsResponse>("/api/delivery/settings");

    if (!result.ok) {
      if (result.status === 401) {
        // Non connecté : mode local explicite, aucune fausse synchronisation.
        setSettings(readLegacySettings());
        setMode("local");
        return;
      }
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      setSettings(readLegacySettings());
      setMode("error");
      return;
    }

    setSettings(result.data.settings);
    setZones(result.data.zones);
    setRates(result.data.rates);
    setPickupPoints(result.data.pickupPoints);
    setMode("connected");
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const connected = mode === "connected";
  const countryCode = settings.countryCode || "TG";
  const locked = !connected || busy;

  function update<K extends keyof SellerDeliverySettings>(
    key: K,
    value: SellerDeliverySettings[K],
  ) {
    setSettings((current) => ({ ...current, [key]: value }));
    setSaved(false);
  }

  function toggleMode(deliveryMode: DeliveryMode) {
    setSettings((current) => {
      const isEnabled = current.enabledModes.includes(deliveryMode);
      const enabledModes = isEnabled
        ? current.enabledModes.filter((item) => item !== deliveryMode)
        : [...current.enabledModes, deliveryMode];
      const defaultMode =
        enabledModes.length === 0
          ? current.defaultMode
          : enabledModes.includes(current.defaultMode)
            ? current.defaultMode
            : enabledModes[0];
      return { ...current, enabledModes, defaultMode };
    });
    setSaved(false);
  }

  async function save() {
    setError("");
    setBusy(true);

    if (!connected) {
      // Mode local : on enregistre le miroir, sans annoncer une sauvegarde serveur.
      writeLegacyMirror(settings);
      setBusy(false);
      setSaved(true);
      return;
    }

    const result = await deliveryApiFetch<{ settings: SellerDeliverySettings }>(
      "/api/delivery/settings",
      { method: "PUT", body: JSON.stringify(settings) },
    );

    setBusy(false);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }

    setSettings(result.data.settings);
    writeLegacyMirror(result.data.settings);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  }

  return (
    <div className="flex flex-col gap-6">
      {mode === "loading" && (
        <div className="bg-white rounded-2xl border border-gray-100 p-6 text-sm text-gray-500">
          Chargement de la configuration de livraison…
        </div>
      )}

      {mode === "local" && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 text-sm text-amber-800">
          <p className="font-bold mb-1 flex items-center gap-2">
            <span className="material-icons text-base" aria-hidden="true">info</span>
            Mode local (non synchronisé)
          </p>
          <p>
            Connectez-vous avec votre compte vendeur pour enregistrer cette configuration sur
            IBXpress. Les zones, tarifs et points de collecte nécessitent une connexion.
          </p>
        </div>
      )}

      {mode === "error" && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-5 text-sm text-red-700">
          <p className="font-bold mb-1">Impossible de charger la configuration de livraison.</p>
          {error && <p className="mb-2">{error}</p>}
          <button
            type="button"
            onClick={load}
            className="px-4 py-2 bg-red-600 text-white font-bold rounded-xl text-xs"
          >
            Réessayer
          </button>
        </div>
      )}

      {mode === "connected" && error && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {mode !== "loading" && (
        <>
          {/* ── Modes de livraison (§2) ───────────────────────────────────── */}
          <div className="bg-white rounded-2xl border border-gray-100 p-6">
            <h2 className="font-bold text-gray-900 mb-1 flex items-center gap-2">
              <span className="material-icons text-orange-500 text-xl" aria-hidden="true">
                local_shipping
              </span>
              Modes de livraison
            </h2>
            <p className="text-xs text-gray-400 mb-5">
              Vous pouvez proposer plusieurs options simultanément : l&apos;acheteur choisit celle
              qui lui convient.
            </p>

            <div className="flex flex-col gap-2">
              {Object.values(DELIVERY_MODES).map((deliveryMode) => {
                const checked = settings.enabledModes.includes(deliveryMode);
                return (
                  <label
                    key={deliveryMode}
                    className={`flex items-center gap-3 border rounded-xl px-4 py-3 cursor-pointer transition-colors ${
                      checked ? "border-orange-400 bg-orange-50" : "border-gray-100 hover:bg-gray-50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={busy}
                      onChange={() => toggleMode(deliveryMode)}
                      className="w-4 h-4 accent-orange-500"
                    />
                    <span className="text-sm font-semibold text-gray-800">
                      {DELIVERY_MODE_LABELS[deliveryMode]}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="mt-4">
              <label className="block text-xs font-semibold text-gray-600 mb-1">
                Mode proposé par défaut
              </label>
              <select
                value={settings.defaultMode}
                disabled={busy || settings.enabledModes.length === 0}
                onChange={(event) => update("defaultMode", event.target.value as DeliveryMode)}
                className="w-full sm:w-80 border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              >
                {settings.enabledModes.map((deliveryMode) => (
                  <option key={deliveryMode} value={deliveryMode}>
                    {DELIVERY_MODE_LABELS[deliveryMode]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* ── Zones de couverture (§2) ─────────────────────────────────── */}
          <div className="bg-white rounded-2xl border border-gray-100 p-6">
            <h2 className="font-bold text-gray-900 mb-5 flex items-center gap-2">
              <span className="material-icons text-orange-500 text-xl" aria-hidden="true">public</span>
              Zones de couverture
            </h2>

            <div className="flex flex-col gap-3">
              {[
                { key: "supportsLocal" as const, label: COVERAGE_LEVEL_LABELS.local },
                { key: "supportsNational" as const, label: COVERAGE_LEVEL_LABELS.national },
                { key: "supportsInternational" as const, label: COVERAGE_LEVEL_LABELS.international },
              ].map((item) => (
                <label
                  key={item.key}
                  className="flex items-center justify-between gap-4 border border-gray-100 rounded-xl px-4 py-3 cursor-pointer"
                >
                  <span className="text-sm text-gray-700">{item.label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(settings[item.key])}
                    disabled={busy}
                    onChange={(event) => update(item.key, event.target.checked)}
                    className="w-4 h-4 accent-orange-500"
                  />
                </label>
              ))}
            </div>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">
                  Pays de base
                </label>
                <select
                  value={settings.countryCode}
                  disabled={busy}
                  onChange={(event) => update("countryCode", event.target.value)}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                >
                  {countries.length === 0 && <option value="TG">Togo</option>}
                  {countries.map((country) => (
                    <option key={country.countryCode} value={country.countryCode}>
                      {country.name}
                      {country.isActive ? "" : " (non activé par IBXpress)"}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end text-xs text-gray-400">
                Une livraison internationale n&apos;est jamais supposée disponible : elle doit être
                explicitement activée par IBXpress.
              </div>
            </div>
          </div>

          {/* ── Délais et conditions ─────────────────────────────────────── */}
          <div className="bg-white rounded-2xl border border-gray-100 p-6">
            <h2 className="font-bold text-gray-900 mb-5 flex items-center gap-2">
              <span className="material-icons text-orange-500 text-xl" aria-hidden="true">
                schedule
              </span>
              Délais et conditions
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">
                  Délai minimum (jours)
                </label>
                <input
                  value={String(settings.minDays)}
                  disabled={busy}
                  inputMode="numeric"
                  onChange={(event) => update("minDays", Number(event.target.value) || 0)}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">
                  Délai maximum (jours)
                </label>
                <input
                  value={String(settings.maxDays)}
                  disabled={busy}
                  inputMode="numeric"
                  onChange={(event) => update("maxDays", Number(event.target.value) || 0)}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">
                  Modèle de tarification par défaut
                </label>
                <select
                  value={settings.defaultRateModel}
                  disabled={busy}
                  onChange={(event) =>
                    update(
                      "defaultRateModel",
                      event.target.value as SellerDeliverySettings["defaultRateModel"],
                    )
                  }
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                >
                  {Object.values(DELIVERY_RATE_MODELS).map((model) => (
                    <option key={model} value={model}>
                      {DELIVERY_RATE_MODEL_LABELS[model]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">
                  Livraison offerte au-delà de ({settings.currency})
                </label>
                <input
                  value={
                    settings.freeDeliveryAbove === null ? "" : String(settings.freeDeliveryAbove)
                  }
                  disabled={busy}
                  inputMode="numeric"
                  placeholder="Laisser vide pour désactiver"
                  onChange={(event) =>
                    update(
                      "freeDeliveryAbove",
                      event.target.value.trim() === "" ? null : Number(event.target.value),
                    )
                  }
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Devise</label>
                <input
                  value={settings.currency}
                  disabled
                  className="w-full border border-gray-100 bg-gray-50 rounded-xl px-3 py-2.5 text-sm text-gray-500"
                />
              </div>
            </div>

            <label className="flex items-center justify-between gap-4 mt-4 border border-gray-100 rounded-xl px-4 py-3 cursor-pointer">
              <span className="text-sm text-gray-700">
                Accepter le paiement à la livraison pour cette boutique
              </span>
              <input
                type="checkbox"
                checked={settings.acceptsCod}
                disabled={busy}
                onChange={(event) => update("acceptsCod", event.target.checked)}
                className="w-4 h-4 accent-orange-500"
              />
            </label>

            <label className="flex items-center justify-between gap-4 mt-3 border border-gray-100 rounded-xl px-4 py-3 cursor-pointer">
              <span className="text-sm text-gray-700">
                Livraison sur devis par défaut (tarif validé manuellement)
              </span>
              <input
                type="checkbox"
                checked={settings.requiresQuote}
                disabled={busy}
                onChange={(event) => update("requiresQuote", event.target.checked)}
                className="w-4 h-4 accent-orange-500"
              />
            </label>

            <div className="mt-4">
              <label className="block text-xs font-semibold text-gray-600 mb-1">
                Note interne (visible par vos équipes)
              </label>
              <textarea
                value={settings.notes ?? ""}
                disabled={busy}
                rows={2}
                onChange={(event) => update("notes", event.target.value || null)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 resize-none"
              />
            </div>
          </div>

          {/* ── Enregistrement des paramètres ─────────────────────────────── */}
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={save}
              disabled={busy}
              className="bg-orange-500 hover:bg-orange-600 text-white font-bold px-6 py-2.5 rounded-xl transition disabled:opacity-60"
            >
              {busy ? "Enregistrement…" : "Enregistrer la configuration"}
            </button>
            {saved && (
              <span className="text-green-600 font-semibold text-sm flex items-center gap-1">
                <span className="material-icons text-base" aria-hidden="true">check_circle</span>
                {connected ? "Enregistré !" : "Enregistré localement"}
              </span>
            )}
          </div>

          {/* ── Zones, tarifs et collecte (nécessite une connexion) ──────── */}
          {!connected ? (
            <div className="bg-gray-50 border border-gray-200 rounded-2xl p-6 text-sm text-gray-500">
              Connectez-vous pour gérer vos zones desservies, vos tarifs et vos points de collecte.
            </div>
          ) : (
            <>
              <DeliveryZonesEditor
                zones={zones}
                cities={cities}
                countryCode={countryCode}
                disabled={locked}
                onChanged={load}
              />
              <DeliveryRatesEditor
                rates={rates}
                zones={zones}
                disabled={locked}
                onChanged={load}
              />
              <PickupPointsEditor
                pickupPoints={pickupPoints}
                countryCode={countryCode}
                disabled={locked}
                onChanged={load}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}

