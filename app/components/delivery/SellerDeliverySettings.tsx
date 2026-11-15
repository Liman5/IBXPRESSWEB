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
  COVERAGE_LEVELS,
  DELIVERY_MODES,
  DELIVERY_MODE_LABELS,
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

import DeliveryEstimatorPanel from "./DeliveryEstimatorPanel";
import PickupPointsEditor from "./PickupPointsEditor";
import SellerCoverageEditor from "./SellerCoverageEditor";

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
  freeDeliveryAbove: null,
  acceptsCod: false,
  baseCityId: null,
  baseZoneCode: null,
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
    };
  } catch {
    return { ...EMPTY_SETTINGS };
  }
}

/**
 * Miroir localStorage : conserve la compatibilité avec l'onglet « Paramètres »
 * du tableau de bord, qui recopie ces valeurs dans `seller_shop_settings`.
 * `baseLabel` remplace l'ancien champ libre « zones » (zones de couverture).
 */
function writeLegacyMirror(settings: SellerDeliverySettings, baseLabel: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      LEGACY_STORAGE_KEY,
      JSON.stringify({
        minDays: settings.minDays,
        maxDays: settings.maxDays,
        zones: baseLabel || settings.countryCode,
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
  /** Nom de la zone du vendeur : miroir localStorage (onglet « Paramètres »). */
  const baseCityLabel =
    cities.find((city) => city.id === settings.baseCityId)?.name ?? countryCode;

  function update<K extends keyof SellerDeliverySettings>(
    key: K,
    value: SellerDeliverySettings[K],
  ) {
    setSettings((current) => ({ ...current, [key]: value }));
    setSaved(false);
  }

  /** Applique plusieurs champs d'un seul coup (zone de base, délais). */
  function patchSettings(patch: Partial<SellerDeliverySettings>) {
    setSettings((current) => ({ ...current, ...patch }));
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

    /**
     * La couverture n'est plus cochée à la main : elle se DÉDUIT des zones
     * réellement enregistrées et de la zone de base. Le client ne voit ainsi
     * jamais une couverture annoncée sans zone tarifée derrière.
     *
     * Local / national : zones du pays de base. International : zones dont le
     * pays est la DESTINATION (migration 60), donc d'un autre pays que le sien.
     */
    const liveZones = zones.filter((zone) => zone.isActive !== false);
    const baseCountryZones = liveZones.filter(
      (zone) => zone.countryCode === settings.countryCode,
    );
    const payload: SellerDeliverySettings = {
      ...settings,
      supportsLocal:
        Boolean(settings.baseCityId) ||
        baseCountryZones.some((zone) => zone.coverageLevel === COVERAGE_LEVELS.LOCAL),
      supportsNational: baseCountryZones.some(
        (zone) => zone.coverageLevel === COVERAGE_LEVELS.NATIONAL,
      ),
      supportsInternational: liveZones.some(
        (zone) => zone.coverageLevel === COVERAGE_LEVELS.INTERNATIONAL,
      ),
    };

    if (!connected) {
      // Mode local : on enregistre le miroir, sans annoncer une sauvegarde serveur.
      writeLegacyMirror(payload, baseCityLabel);
      setBusy(false);
      setSaved(true);
      return;
    }

    const result = await deliveryApiFetch<{ settings: SellerDeliverySettings }>(
      "/api/delivery/settings",
      { method: "PUT", body: JSON.stringify(payload) },
    );

    setBusy(false);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }

    setSettings(result.data.settings);
    writeLegacyMirror(result.data.settings, baseCityLabel);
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
                /*
                 * E5 — le transporteur externe n'est pas encore opérationnel :
                 * il reste VISIBLE (architecture future) mais ne peut pas être
                 * activé. Un mode activable sans exécution possible produisait des
                 * expéditions fantômes.
                 */
                const unavailable = deliveryMode === DELIVERY_MODES.EXTERNAL_CARRIER;
                return (
                  <label
                    key={deliveryMode}
                    className={`flex items-center gap-3 border rounded-xl px-4 py-3 transition-colors ${
                      unavailable
                        ? "border-dashed border-gray-200 bg-gray-50 opacity-70 cursor-not-allowed"
                        : checked
                          ? "border-orange-400 bg-orange-50 cursor-pointer"
                          : "border-gray-100 hover:bg-gray-50 cursor-pointer"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={busy || unavailable}
                      onChange={() => toggleMode(deliveryMode)}
                      className="w-4 h-4 accent-orange-500"
                    />
                    <span className="text-sm font-semibold text-gray-800">
                      {DELIVERY_MODE_LABELS[deliveryMode]}
                      {unavailable && (
                        <span className="ml-2 rounded-full bg-gray-200 px-2 py-0.5 text-[10px] font-bold text-gray-600">
                          Indisponible pour le moment
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}

              {/* Le paiement à la livraison est une option que vous proposez au
                  client : il se trouve donc dans la même liste que les modes. */}
              <label
                className={`flex items-start gap-3 border rounded-xl px-4 py-3 cursor-pointer transition-colors ${
                  settings.acceptsCod ? "border-orange-400 bg-orange-50" : "border-gray-100 hover:bg-gray-50"
                }`}
              >
                <input
                  type="checkbox"
                  checked={settings.acceptsCod}
                  disabled={busy}
                  onChange={(event) => update("acceptsCod", event.target.checked)}
                  className="w-4 h-4 accent-orange-500 mt-0.5"
                />
                <span className="text-sm font-semibold text-gray-800">
                  Paiement à la livraison
                  <span className="block text-[11px] font-normal text-gray-500">
                    Le client règle le livreur à la remise du colis. Le statut de paiement est suivi
                    séparément : la remise ne peut pas être validée sans encaissement déclaré (ou
                    incident motivé).
                  </span>
                </span>
              </label>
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

          {/* ── Zones de couverture, tarifs et conditions (§2, §3) ───────── */}
          <SellerCoverageEditor
            settings={settings}
            zones={zones}
            rates={rates}
            countries={countries}
            cities={cities}
            disabled={busy}
            onSettingsChange={patchSettings}
            onSaveSettings={save}
            onChanged={load}
          />

          {/* Les délais, la livraison offerte et le tarif vivent désormais dans le
              bloc « Zones de couverture et tarifs » ci-dessus (§2, §3). */}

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

          {/* ── Outils et collecte (nécessitent une connexion) ────────────── */}
          {!connected ? (
            <div className="bg-gray-50 border border-gray-200 rounded-2xl p-6 text-sm text-gray-500">
              Connectez-vous pour gérer vos zones desservies, vos tarifs et vos points de collecte.
            </div>
          ) : (
            <>
              {/* Outil de décision : IBXpress suggère, le vendeur décide. */}
              <DeliveryEstimatorPanel
                rates={rates}
                modes={settings.enabledModes}
                currency={settings.currency || "XOF"}
                countryCode={countryCode}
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

