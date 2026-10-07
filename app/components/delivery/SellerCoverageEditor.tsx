"use client";

/**
 * IBXpress – Livraison : zones de couverture et tarifs du vendeur (§2, §3, §6).
 *
 * ÉTAPE 1 — « Ma zone » : le vendeur déclare la zone OÙ IL SE TROUVE (pays +
 * ville du catalogue IBXpress). C'est cette zone qui nomme tout le reste.
 *
 * ÉTAPE 2 — il coche les zones qu'il dessert, avec son tarif :
 * * local → les zones du catalogue IBXpress de son pays ;
 * * national → les régions de son pays ;
 * * international → les pays qu'il dessert (presque tous les pays du monde).
 *
 * Chaque ligne enregistrée s'appelle « <zone du vendeur> - <zone choisie> » :
 * * le NOM vit dans `delivery_zones` (migration 60) ;
 * * le PRIX vit dans `delivery_rates` (forfait par zone, ou base + prix/km).
 *
 * Le vendeur reste la seule source du prix : rien n'est calculé ni inventé ici,
 * et un tarif manquant laisse la zone hors des propositions faites au client.
 */

import { useMemo, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import {
  COVERAGE_LEVELS,
  COVERAGE_LEVEL_LABELS,
  DELIVERY_MODES,
  DELIVERY_MODE_LABELS,
  DELIVERY_RATE_MODELS,
  DELIVERY_RATE_MODEL_LABELS,
  MISSION_MODES,
} from "../../lib/delivery/constants";
import type { CoverageLevel, DeliveryMode, DeliveryRateModel } from "../../lib/delivery/constants";
import type {
  CatalogCity,
  CatalogCountry,
  RateMutationResponse,
  ZoneMutationResponse,
} from "../../lib/delivery/apiTypes";
import type { DeliveryRate, DeliveryZone, SellerDeliverySettings } from "../../lib/delivery/types";

import SearchSelect, { normalizeSearch } from "./SearchSelect";

interface Props {
  settings: SellerDeliverySettings;
  zones: DeliveryZone[];
  rates: DeliveryRate[];
  countries: CatalogCountry[];
  cities: CatalogCity[];
  disabled: boolean;
  /** Met à jour les réglages en mémoire (zone de base, délais, conditions). */
  onSettingsChange: (patch: Partial<SellerDeliverySettings>) => void;
  /** Enregistre les réglages en base (zone de base, délais, conditions). */
  onSaveSettings: () => void | Promise<void>;
  /** Recharge zones et tarifs après une écriture. */
  onChanged: () => void | Promise<void>;
}

/** Une destination proposée au vendeur, quel que soit le niveau. */
interface CoverageTarget {
  key: string;
  name: string;
  cityId: string | null;
  zoneCode: string | null;
  countryCode: string;
}

interface LevelConfig {
  model: DeliveryRateModel;
  mode: DeliveryMode;
  base: string;
  perKm: string;
  perKg: string;
}

const LEVELS: readonly CoverageLevel[] = [
  COVERAGE_LEVELS.LOCAL,
  COVERAGE_LEVELS.NATIONAL,
  COVERAGE_LEVELS.INTERNATIONAL,
];

/** Clé d'une case cochée : le même identifiant peut exister à deux niveaux. */
function checkKey(level: CoverageLevel, id: string): string {
  return `${level}:${id}`;
}

function isPositive(value: string): boolean {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0;
}

function toAmount(value: string): number {
  return Math.round(Number(value) * 100) / 100;
}

function formatMoney(amount: number, currency: string): string {
  return `${amount.toLocaleString("fr-FR")} ${currency}`;
}

/** Résumé lisible du tarif d'une zone (jamais un montant inventé). */
function describeRate(rate: DeliveryRate | null, currency: string): string {
  if (!rate) return "Tarif manquant : la zone n'est pas proposée au client";
  if (rate.rateModel === DELIVERY_RATE_MODELS.DISTANCE) {
    const parts: string[] = [];
    if (rate.baseAmount !== null) parts.push(`base ${formatMoney(rate.baseAmount, currency)}`);
    if (rate.pricePerKm !== null) parts.push(`${rate.pricePerKm.toLocaleString("fr-FR")}/km`);
    if (rate.pricePerKg !== null) parts.push(`${rate.pricePerKg.toLocaleString("fr-FR")}/kg`);
    return parts.length > 0 ? parts.join(" · ") : DELIVERY_RATE_MODEL_LABELS.distance;
  }
  if (rate.flatAmount !== null) {
    return `${DELIVERY_RATE_MODEL_LABELS[rate.rateModel]} · ${formatMoney(rate.flatAmount, currency)}`;
  }
  return DELIVERY_RATE_MODEL_LABELS[rate.rateModel];
}

export default function SellerCoverageEditor({
  settings,
  zones,
  rates,
  countries,
  cities,
  disabled,
  onSettingsChange,
  onSaveSettings,
  onChanged,
}: Props) {
  const [level, setLevel] = useState<CoverageLevel>(COVERAGE_LEVELS.LOCAL);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [configs, setConfigs] = useState<Partial<Record<CoverageLevel, LevelConfig>>>({});
  const [edited, setEdited] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const currency = settings.currency || "XOF";
  const baseCountry = settings.countryCode || "TG";
  const baseCity = cities.find((city) => city.id === settings.baseCityId) ?? null;
  const baseZoneCode = (baseCity?.zoneCode ?? settings.baseZoneCode ?? "").trim();
  const baseLabel =
    baseCity?.name ??
    countries.find((country) => country.countryCode === baseCountry)?.name ??
    baseCountry;
  const countryName = (code: string) =>
    countries.find((country) => country.countryCode === code)?.name ?? code;

  const countryCities = useMemo(
    () => cities.filter((city) => city.countryCode === baseCountry),
    [cities, baseCountry],
  );

  const modeOptions = MISSION_MODES.filter((mode) => settings.enabledModes.includes(mode));
  const config: LevelConfig = configs[level] ?? {
    model: DELIVERY_RATE_MODELS.ZONE,
    mode: modeOptions.includes(settings.defaultMode)
      ? settings.defaultMode
      : (modeOptions[0] ?? DELIVERY_MODES.IBXPRESS_DRIVER),
    base: "",
    perKm: "",
    perKg: "",
  };
  const effectiveMode = modeOptions.includes(config.mode)
    ? config.mode
    : (modeOptions[0] ?? DELIVERY_MODES.IBXPRESS_DRIVER);

  const targets = useMemo<Record<CoverageLevel, CoverageTarget[]>>(() => {
    const local: CoverageTarget[] = countryCities
      .filter((city) => city.id !== settings.baseCityId)
      .map((city) => ({
        key: city.id,
        name: city.name,
        cityId: city.id,
        zoneCode: city.zoneCode,
        countryCode: baseCountry,
      }));

    // Zones nationales : les regroupements (région / code de zone) du pays, en
    // dehors de la zone où se trouve le vendeur.
    const baseZone = (baseCity?.zoneCode ?? settings.baseZoneCode ?? "").trim().toUpperCase();
    const nationalByCode = new Map<string, CoverageTarget>();
    for (const city of countryCities) {
      const code = (city.zoneCode ?? city.region ?? "").trim().toUpperCase();
      if (code.length === 0 || code === baseZone || nationalByCode.has(code)) continue;
      nationalByCode.set(code, {
        key: code,
        name: city.region ?? city.zoneCode ?? city.name,
        cityId: null,
        zoneCode: city.zoneCode ?? null,
        countryCode: baseCountry,
      });
    }

    const international: CoverageTarget[] = countries
      .filter((country) => country.countryCode !== baseCountry)
      .map((country) => ({
        key: country.countryCode,
        name: country.name,
        cityId: null,
        zoneCode: null,
        countryCode: country.countryCode,
      }));

    return { local, national: [...nationalByCode.values()], international };
  }, [countryCities, countries, baseCountry, baseCity, settings.baseCityId, settings.baseZoneCode]);

  /**
   * Sans ville de référence, aucune zone ne peut être nommée… sauf si le pays
   * n'a pas encore de villes au catalogue : le pays fait alors office de zone.
   */
  const baseReady = Boolean(baseCity) || countryCities.length === 0;
  const baseHint = baseReady
    ? countryCities.length === 0
      ? `${countryName(baseCountry)} n'a pas encore de villes au catalogue IBXpress : vos zones seront nommées « ${baseLabel} - <zone choisie> ».`
      : ""
    : "Choisissez votre ville de référence : c'est elle qui nomme vos zones (« Lomé - Agoè »).";

  /** Options du sélecteur de pays : le code et la devise sont cherchables aussi. */
  const countryOptions = useMemo(
    () =>
      countries.map((country) => ({
        value: country.countryCode,
        label: country.name,
        hint: country.countryCode,
        keywords: country.currency,
      })),
    [countries],
  );

  /** Villes du pays de base, classées par nom (recherche aussi sur la région). */
  const cityOptions = useMemo(
    () =>
      [...countryCities]
        .sort((a, b) => a.name.localeCompare(b.name, "fr"))
        .map((city) => ({
          value: city.id,
          label: city.name,
          hint: city.region ?? city.zoneCode,
          keywords: city.zoneCode,
        })),
    [countryCities],
  );

  function setConfig(patch: Partial<LevelConfig>) {
    setConfigs((current) => ({ ...current, [level]: { ...config, ...patch } }));
    setNotice("");
  }

  function patchCheck(id: string, value: boolean) {
    setChecked((current) => ({ ...current, [checkKey(level, id)]: value }));
  }

  function patchPrice(id: string, value: string) {
    setPrices((current) => ({ ...current, [checkKey(level, id)]: value }));
  }

  const rateForZone = (zoneId: string) =>
    rates.find((rate) => rate.zoneId === zoneId && rate.isActive) ?? null;

  /**
   * Recherche dans la liste des destinations.
   *
   * Sans elle, cocher une zone locale, une région ou un pays parmi des centaines
   * de lignes revenait à faire défiler une liste aveugle : c'est exactement le
   * défaut signalé sur les sélecteurs.
   */
  const [targetQuery, setTargetQuery] = useState("");
  const filteredTargets = useMemo(() => {
    const all = targets[level];
    const needle = normalizeSearch(targetQuery);
    if (needle.length === 0) return all;
    return all.filter((target) =>
      normalizeSearch(`${target.name} ${target.zoneCode ?? ""} ${target.countryCode}`).includes(
        needle,
      ),
    );
  }, [targets, level, targetQuery]);

  const selectedCount = targets[level].filter(
    (target) => checked[checkKey(level, target.key)] === true,
  ).length;

  /** Coche / décoche en une fois tout ce qui est AFFICHÉ (résultat de recherche). */
  function toggleAllVisible(value: boolean) {
    setChecked((current) => {
      const next = { ...current };
      for (const target of filteredTargets) next[checkKey(level, target.key)] = value;
      return next;
    });
  }

  /**
   * Ajoute les zones cochées, une par une, avec leur tarif.
   *
   * Règle produit : la zone s'appelle « <zone du vendeur> - <zone choisie> ».
   * Le tarif est obligatoire — une zone sans prix ne serait jamais proposée au
   * client ; si le tarif échoue, la zone est supprimée pour ne rien laisser
   * d'incohérent.
   */
  async function addSelected() {
    if (disabled || !baseReady) return;
    setError("");
    setNotice("");

    const chosen = targets[level].filter((target) => checked[checkKey(level, target.key)] === true);
    if (chosen.length === 0) {
      setError("Cochez au moins une zone à desservir.");
      return;
    }

    if (config.model === DELIVERY_RATE_MODELS.DISTANCE) {
      if (!isPositive(config.base) || !isPositive(config.perKm)) {
        setError("Renseignez le prix de base et le prix au kilomètre.");
        return;
      }
    } else {
      const withoutPrice = chosen.find(
        (target) => !isPositive(prices[checkKey(level, target.key)] ?? ""),
      );
      if (withoutPrice) {
        setError(`Indiquez un tarif (supérieur à 0) pour « ${withoutPrice.name} ».`);
        return;
      }
    }

    setBusy(true);
    const created: string[] = [];
    const skipped: string[] = [];
    let failure = "";

    for (const target of chosen) {
      const name = `${baseLabel} - ${target.name}`;
      if (zones.some((zone) => zone.name.trim().toLowerCase() === name.toLowerCase())) {
        skipped.push(name);
        continue;
      }

      const zoneResult = await deliveryApiFetch<ZoneMutationResponse>("/api/delivery/zones", {
        method: "POST",
        body: JSON.stringify({
          name,
          coverageLevel: level,
          // Local / national : on reste dans le pays du vendeur.
          // International : le pays DESSERVI (c'est lui qui filtre les options).
          countryCode: level === COVERAGE_LEVELS.INTERNATIONAL ? target.countryCode : baseCountry,
          zoneCode: target.zoneCode,
          cityId: target.cityId,
          minDays: settings.minDays,
          maxDays: settings.maxDays,
        }),
      });

      if (!zoneResult.ok) {
        failure = `${name} : ${zoneResult.error} ${formatApiDetails(zoneResult.details)}`.trim();
        break;
      }

      const zoneId = zoneResult.data?.zone?.id ?? "";
      const priceKey = checkKey(level, target.key);
      const rateResult = await deliveryApiFetch<RateMutationResponse>("/api/delivery/rates", {
        method: "POST",
        body: JSON.stringify({
          zoneId,
          mode: effectiveMode,
          rateModel: config.model,
          flatAmount:
            config.model === DELIVERY_RATE_MODELS.DISTANCE
              ? null
              : toAmount(prices[priceKey] ?? "0"),
          baseAmount: config.model === DELIVERY_RATE_MODELS.DISTANCE ? toAmount(config.base) : null,
          pricePerKm:
            config.model === DELIVERY_RATE_MODELS.DISTANCE ? toAmount(config.perKm) : null,
          pricePerKg:
            config.model === DELIVERY_RATE_MODELS.DISTANCE && isPositive(config.perKg)
              ? toAmount(config.perKg)
              : null,
        }),
      });

      if (!rateResult.ok) {
        // Zone sans tarif = zone jamais proposée : on annule pour rester cohérent.
        await deliveryApiFetch(`/api/delivery/zones?id=${encodeURIComponent(zoneId)}`, {
          method: "DELETE",
        });
        failure = `${name} : ${rateResult.error} ${formatApiDetails(rateResult.details)}`.trim();
        break;
      }

      created.push(name);
    }

    await onChanged();
    setBusy(false);

    setChecked((current) => {
      const next = { ...current };
      for (const target of chosen) delete next[checkKey(level, target.key)];
      return next;
    });

    if (failure) setError(failure);
    const summary = [
      created.length > 0 ? `${created.length} zone(s) ajoutée(s)` : "",
      skipped.length > 0 ? `${skipped.length} déjà présente(s)` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    if (summary.length > 0) setNotice(summary);
  }

  /** Crée ou corrige le tarif d'une zone déjà enregistrée. */
  async function saveRate(zone: DeliveryZone) {
    if (disabled) return;
    const value = edited[zone.id] ?? "";
    if (!isPositive(value)) {
      setError(`Indiquez un tarif (supérieur à 0) pour « ${zone.name} ».`);
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");

    const existing = rateForZone(zone.id);
    const payload = {
      zoneId: zone.id,
      mode: existing?.mode ?? effectiveMode,
      rateModel: DELIVERY_RATE_MODELS.ZONE,
      flatAmount: toAmount(value),
    };

    const result = existing?.id
      ? await deliveryApiFetch<RateMutationResponse>(
          `/api/delivery/rates?id=${encodeURIComponent(existing.id)}`,
          { method: "PATCH", body: JSON.stringify(payload) },
        )
      : await deliveryApiFetch<RateMutationResponse>("/api/delivery/rates", {
          method: "POST",
          body: JSON.stringify(payload),
        });

    await onChanged();
    setBusy(false);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }
    setEdited((current) => {
      const next = { ...current };
      delete next[zone.id];
      return next;
    });
    setNotice(`Tarif enregistré pour « ${zone.name} ».`);
  }

  /** Supprime une zone desservie : son tarif est supprimé avec elle. */
  async function removeZone(zone: DeliveryZone) {
    if (disabled) return;
    setBusy(true);
    setError("");
    setNotice("");
    const result = await deliveryApiFetch<{ deleted: boolean }>(
      `/api/delivery/zones?id=${encodeURIComponent(zone.id)}`,
      { method: "DELETE" },
    );
    await onChanged();
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice(`Zone « ${zone.name} » supprimée.`);
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-6">
      <h2 className="font-bold text-gray-900 mb-1 flex items-center gap-2">
        <span className="material-icons text-orange-500 text-xl" aria-hidden="true">
          public
        </span>
        Zones de couverture et tarifs
      </h2>
      <p className="text-xs text-gray-400 mb-5">
        Définissez d&apos;abord la zone où vous vous trouvez : elle nomme toutes les autres (« Lomé
        - Agoè »). Cochez ensuite les zones que vous desservez et fixez leur tarif : c&apos;est ce
        prix que verra le client.
      </p>

      {error && (
        <div className="mb-4 text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-4 text-sm text-green-700 bg-green-50 border border-green-100 rounded-xl px-4 py-2.5">
          {notice}
        </div>
      )}

      {/* ── 1. Ma zone : la zone où se trouve le vendeur ─────────────────── */}
      <div className="border border-gray-100 rounded-xl p-4">
        <p className="text-sm font-bold text-gray-800 mb-1 flex items-center gap-2">
          <span className="material-icons text-orange-500 text-base" aria-hidden="true">
            my_location
          </span>
          1. Ma zone (d&apos;où je livre)
        </p>
        <p className="text-[11px] text-gray-500 mb-3">
          La zone où se trouve votre activité. Elle préfixe le nom de chaque zone desservie.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <SearchSelect
            label="Pays de base"
            value={baseCountry}
            disabled={disabled}
            placeholder="Choisir un pays"
            searchPlaceholder="Rechercher un pays (nom ou code)…"
            options={countryOptions}
            onChange={(code) =>
              onSettingsChange({ countryCode: code, baseCityId: null, baseZoneCode: null })
            }
          />

          <SearchSelect
            label="Ma ville"
            value={settings.baseCityId ?? ""}
            disabled={disabled || countryCities.length === 0}
            placeholder={
              countryCities.length === 0 ? "Aucune ville au catalogue" : "Choisir ma ville"
            }
            searchPlaceholder="Rechercher ma ville…"
            emptyOptionLabel="Aucune ville (garder le pays)"
            options={cityOptions}
            onChange={(cityId) => {
              const city = countryCities.find((item) => item.id === cityId) ?? null;
              onSettingsChange({
                baseCityId: city?.id ?? null,
                baseZoneCode: city?.zoneCode ?? null,
              });
            }}
          />

          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Zone détectée</label>
            <p className="w-full border border-gray-100 bg-gray-50 rounded-xl px-3 py-2.5 text-sm text-gray-600">
              {baseZoneCode.length > 0 ? baseZoneCode : "Non précisée"}
            </p>
          </div>
        </div>

        {baseHint && (
          <p className="mt-3 text-[11px] text-amber-700 bg-amber-50 rounded-lg px-3 py-2">
            {baseHint}
          </p>
        )}

        <button
          type="button"
          onClick={() => void onSaveSettings}
          disabled={disabled}
          className="mt-3 px-4 py-2 bg-gray-900 hover:bg-black text-white text-xs font-bold rounded-xl transition-colors disabled:opacity-50"
        >
          Enregistrer ma zone
        </button>
      </div>

      {/* ── 2. Délais et conditions ──────────────────────────────────────── */}
      <div className="border border-gray-100 rounded-xl p-4 mt-4">
        <p className="text-sm font-bold text-gray-800 mb-3 flex items-center gap-2">
          <span className="material-icons text-orange-500 text-base" aria-hidden="true">
            schedule
          </span>
          2. Délais et conditions
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">
              Délai minimum (jours)
            </label>
            <input
              value={String(settings.minDays)}
              disabled={disabled}
              inputMode="numeric"
              onChange={(event) => onSettingsChange({ minDays: Number(event.target.value) || 0 })}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">
              Délai maximum (jours)
            </label>
            <input
              value={String(settings.maxDays)}
              disabled={disabled}
              inputMode="numeric"
              onChange={(event) => onSettingsChange({ maxDays: Number(event.target.value) || 0 })}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">
              Livraison offerte au-delà de ({currency})
            </label>
            <input
              value={settings.freeDeliveryAbove === null ? "" : String(settings.freeDeliveryAbove)}
              disabled={disabled}
              inputMode="numeric"
              placeholder="Laisser vide pour désactiver"
              onChange={(event) =>
                onSettingsChange({
                  freeDeliveryAbove:
                    event.target.value.trim() === "" ? null : Number(event.target.value),
                })
              }
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Devise</label>
            <input
              value={currency}
              disabled
              className="w-full border border-gray-100 bg-gray-50 rounded-xl px-3 py-2.5 text-sm text-gray-500"
            />
          </div>
        </div>
      </div>

      {/* ── 3. Zones desservies et tarifs ─────────────────────────────────── */}
      <div className="border border-gray-100 rounded-xl p-4 mt-4">
        <p className="text-sm font-bold text-gray-800 mb-1 flex items-center gap-2">
          <span className="material-icons text-orange-500 text-base" aria-hidden="true">
            map
          </span>
          3. Zones desservies et tarifs
        </p>
        <p className="text-[11px] text-gray-500 mb-3">
          Chaque zone enregistrée s&apos;appellera « {baseLabel} - &lt;zone choisie&gt; » et portera
          votre prix. Sans tarif, elle n&apos;est jamais proposée au client.
        </p>

        <div className="flex flex-wrap gap-2 mb-4">
          {LEVELS.map((entry) => (
            <button
              key={entry}
              type="button"
              onClick={() => {
                setLevel(entry);
                setNotice("");
                setTargetQuery("");
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
                level === entry
                  ? "bg-orange-500 text-white border-orange-500"
                  : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"
              }`}
            >
              {COVERAGE_LEVEL_LABELS[entry]}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">
              Modèle de tarif
            </label>
            <select
              value={config.model}
              disabled={disabled}
              onChange={(event) => setConfig({ model: event.target.value as DeliveryRateModel })}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            >
              <option value={DELIVERY_RATE_MODELS.ZONE}>Forfait par zone (montant fixe)</option>
              <option value={DELIVERY_RATE_MODELS.DISTANCE}>Au kilomètre (base + distance)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">
              Mode d&apos;exécution
            </label>
            <select
              value={effectiveMode}
              disabled={disabled || modeOptions.length === 0}
              onChange={(event) => setConfig({ mode: event.target.value as DeliveryMode })}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 disabled:bg-gray-50"
            >
              {modeOptions.length === 0 && (
                <option value={DELIVERY_MODES.IBXPRESS_DRIVER}>Activez un mode ci-dessus</option>
              )}
              {modeOptions.map((mode) => (
                <option key={mode} value={mode}>
                  {DELIVERY_MODE_LABELS[mode]}
                </option>
              ))}
            </select>
          </div>
          {config.model === DELIVERY_RATE_MODELS.DISTANCE && (
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Base</label>
                <input
                  value={config.base}
                  disabled={disabled}
                  inputMode="numeric"
                  onChange={(event) => setConfig({ base: event.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-2 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Par km</label>
                <input
                  value={config.perKm}
                  disabled={disabled}
                  inputMode="numeric"
                  onChange={(event) => setConfig({ perKm: event.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-2 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Par kg</label>
                <input
                  value={config.perKg}
                  disabled={disabled}
                  inputMode="numeric"
                  placeholder="Option"
                  onChange={(event) => setConfig({ perKg: event.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-2 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                />
              </div>
            </div>
          )}
        </div>

        {/* Destinations proposées pour le niveau choisi */}
        <div className="border border-gray-100 rounded-xl">
          <div className="px-3 py-2 border-b border-gray-100 bg-gray-50/60">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-semibold text-gray-600">
                {level === COVERAGE_LEVELS.INTERNATIONAL
                  ? "Pays que je dessers"
                  : level === COVERAGE_LEVELS.NATIONAL
                    ? "Régions de mon pays"
                    : "Zones de mon pays (catalogue IBXpress)"}
                {` · ${filteredTargets.length} / ${targets[level].length}`}
              </p>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleAllVisible(true)}
                  disabled={disabled || filteredTargets.length === 0}
                  className="text-[11px] font-bold text-orange-600 hover:underline disabled:opacity-50"
                >
                  Tout cocher
                </button>
                <button
                  type="button"
                  onClick={() => toggleAllVisible(false)}
                  disabled={disabled || filteredTargets.length === 0}
                  className="text-[11px] font-bold text-gray-500 hover:underline disabled:opacity-50"
                >
                  Tout décocher
                </button>
              </div>
            </div>

            {/* Recherche : le catalogue est trop long pour être parcouru à l'œil. */}
            <div className="relative mt-2">
              <span
                className="material-icons absolute left-2.5 top-1/2 -translate-y-1/2 text-base text-gray-400"
                aria-hidden="true"
              >
                search
              </span>
              <input
                value={targetQuery}
                onChange={(event) => setTargetQuery(event.target.value)}
                placeholder="Rechercher une zone, une région, un pays…"
                className="w-full border border-gray-200 rounded-lg pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
            </div>
          </div>

          {targets[level].length === 0 ? (
            <p className="text-xs text-gray-500 px-3 py-3">
              {level === COVERAGE_LEVELS.INTERNATIONAL
                ? "Aucun pays au catalogue."
                : "Le catalogue IBXpress n'a pas encore de zones pour ce pays : elles seront ajoutées étape par étape."}
            </p>
          ) : filteredTargets.length === 0 ? (
            <p className="text-xs text-gray-500 px-3 py-3">
              {`Aucune destination ne correspond à « ${targetQuery.trim()} ».`}
            </p>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-gray-50">
              {filteredTargets.map((target) => {
                const rowKey = checkKey(level, target.key);
                const on = checked[rowKey] === true;
                const zoneName = `${baseLabel} - ${target.name}`;
                const already = zones.some(
                  (zone) => zone.name.trim().toLowerCase() === zoneName.toLowerCase(),
                );

                return (
                  <div key={rowKey} className="flex items-center gap-3 px-3 py-2">
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={disabled || !baseReady}
                      onChange={(event) => patchCheck(target.key, event.target.checked)}
                      className="w-4 h-4 accent-orange-500"
                    />
                    <span className="flex-1 min-w-0 text-xs text-gray-700 truncate">
                      {zoneName}
                      {level !== COVERAGE_LEVELS.INTERNATIONAL && target.zoneCode ? (
                        <span className="text-gray-400">{` · ${target.zoneCode}`}</span>
                      ) : null}
                      {already && (
                        <span className="ml-2 text-[10px] font-bold text-green-600">
                          déjà enregistrée
                        </span>
                      )}
                    </span>
                    {config.model === DELIVERY_RATE_MODELS.ZONE ? (
                      <input
                        value={prices[rowKey] ?? ""}
                        disabled={disabled || !on}
                        inputMode="numeric"
                        placeholder={`Prix (${currency})`}
                        onChange={(event) => patchPrice(target.key, event.target.value)}
                        className="w-32 border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400 disabled:bg-gray-50"
                      />
                    ) : (
                      <span className="w-32 text-right text-[11px] text-gray-400">base + /km</span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={addSelected}
          disabled={disabled || busy || !baseReady || selectedCount === 0}
          className="mt-4 px-5 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition-colors text-sm disabled:opacity-50"
        >
          {busy ? "Enregistrement…" : `Ajouter les zones cochées (${selectedCount})`}
        </button>

        {/* Zones déjà enregistrées : tarif modifiable, suppression possible */}
        <div className="mt-5">
          <p className="text-xs font-bold text-gray-700 mb-2">
            {`Mes zones desservies (${zones.length})`}
          </p>
          {zones.length === 0 ? (
            <p className="text-xs text-gray-500">
              Aucune zone enregistrée : cochez des zones ci-dessus et fixez leur tarif.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {zones.map((zone) => {
                const rate = rateForZone(zone.id);
                const shown =
                  edited[zone.id] ??
                  (rate && rate.flatAmount !== null ? String(rate.flatAmount) : "");

                return (
                  <div
                    key={zone.id}
                    className="flex flex-col sm:flex-row sm:items-center gap-2 border border-gray-100 rounded-xl px-3 py-2"
                  >
                    <span className="flex-1 min-w-0">
                      <span className="block text-xs font-semibold text-gray-800 truncate">
                        {zone.name}
                      </span>
                      <span className="block text-[11px] text-gray-500">
                        {COVERAGE_LEVEL_LABELS[zone.coverageLevel]} · {describeRate(rate, currency)}
                      </span>
                    </span>
                    <input
                      value={shown}
                      disabled={disabled || busy}
                      inputMode="numeric"
                      placeholder={`Tarif (${currency})`}
                      onChange={(event) =>
                        setEdited((current) => ({ ...current, [zone.id]: event.target.value }))
                      }
                      className="w-32 border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
                    />
                    <button
                      type="button"
                      onClick={() => saveRate(zone)}
                      disabled={disabled || busy}
                      className="px-3 py-1.5 bg-gray-900 hover:bg-black text-white text-[11px] font-bold rounded-lg transition-colors disabled:opacity-50"
                    >
                      Enregistrer le tarif
                    </button>
                    <button
                      type="button"
                      onClick={() => removeZone(zone)}
                      disabled={disabled || busy}
                      className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-600 text-[11px] font-bold rounded-lg transition-colors disabled:opacity-50"
                    >
                      Supprimer
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
