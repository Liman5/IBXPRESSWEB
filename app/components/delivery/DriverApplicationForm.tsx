"use client";

/**
 * IBXpress – Livraison : formulaire de candidature livreur (§8 étapes 1 à 6).
 *
 * Le formulaire ne décide de rien : il envoie les informations à l'API, qui
 * applique le workflow (`pending` → examen par IBXpress). L'acceptation des
 * conditions est obligatoire et horodatée côté serveur.
 */

import { useMemo, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import { DRIVER_ONBOARDING_STEPS } from "../../lib/delivery/driverWorkflow";
import type { CatalogCountry } from "../../lib/delivery/apiTypes";
import type { DriverProfile } from "../../lib/delivery/types";

import SearchSelect from "./SearchSelect";

interface Props {
  initialDriver?: DriverProfile | null;
  countries?: CatalogCountry[];
  disabled?: boolean;
  onSubmitted: () => void | Promise<void>;
}

const VEHICLE_OPTIONS = [
  { value: "moto", label: "Moto" },
  { value: "velo", label: "Vélo" },
  { value: "tricycle", label: "Tricycle" },
  { value: "voiture", label: "Voiture" },
  { value: "camionnette", label: "Camionnette" },
  { value: "camion", label: "Camion" },
  { value: "pieton", label: "À pied" },
  { value: "autre", label: "Autre" },
];

export default function DriverApplicationForm({
  initialDriver = null,
  countries = [],
  disabled = false,
  onSubmitted,
}: Props) {
  const [fullName, setFullName] = useState(initialDriver?.fullName ?? "");
  const [phone, setPhone] = useState(initialDriver?.phone ?? "");
  const [city, setCity] = useState(initialDriver?.city ?? "");
  const [countryCode, setCountryCode] = useState(initialDriver?.countryCode ?? "TG");
  const [vehicleType, setVehicleType] = useState("moto");
  const [plateNumber, setPlateNumber] = useState("");
  const [brand, setBrand] = useState("");
  const [capacityWeightKg, setCapacityWeightKg] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  /**
   * Options du sélecteur de pays.
   *
   * La liste du catalogue compte des centaines de pays : on ne l'affiche jamais
   * dans un `<select>` natif (aucune recherche, affichage tronqué). Si le
   * catalogue n'est pas disponible, on garde le repli « Togo » — jamais une
   * liste vide, jamais un pays inventé.
   */
  const countryOptions = useMemo(
    () =>
      countries.length === 0
        ? [{ value: "TG", label: "Togo", hint: "TG" }]
        : countries.map((country) => ({
            value: country.countryCode,
            label: country.name,
            hint: country.isActive ? country.countryCode : `${country.countryCode} · non activé`,
            keywords: country.currency,
          })),
    [countries],
  );

  async function submit() {
    setBusy(true);
    setError("");
    setMessage("");

    const result = await deliveryApiFetch<{ message?: string; missingDocuments?: string[] }>(
      "/api/delivery/drivers/apply",
      {
        method: "PUT",
        body: JSON.stringify({
          fullName,
          phone,
          city: city.trim().length > 0 ? city : null,
          countryCode,
          acceptedTerms,
          vehicle: {
            vehicleType,
            plateNumber: plateNumber.trim().length > 0 ? plateNumber : null,
            brand: brand.trim().length > 0 ? brand : null,
            capacityWeightKg: capacityWeightKg.trim().length > 0 ? Number(capacityWeightKg) : null,
          },
        }),
      },
    );

    setBusy(false);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }

    setMessage(result.data.message ?? "Candidature enregistrée.");
    await onSubmitted();
  }

  return (
    <div className="bg-white rounded-3xl border border-gray-100 shadow-sm p-8">
      <h2 className="text-2xl font-extrabold text-gray-900 mb-1">Devenir livreur IBXpress</h2>
      <a href="/trust?context=kyc" className="text-sm font-semibold text-orange-700 hover:underline">Conditions de vérification et de confidentialité</a>
      <p className="text-gray-500 text-sm mb-6">
        Renseignez vos informations, puis déposez vos documents. Votre dossier est examiné par
        IBXpress : aucune mission ne peut être attribuée avant approbation.
      </p>

      <ol className="flex flex-wrap gap-2 mb-6 text-[11px] text-gray-500">
        {DRIVER_ONBOARDING_STEPS.map((step, index) => (
          <li key={step.id} className="bg-gray-50 border border-gray-100 rounded-full px-3 py-1">
            {index + 1}. {step.label}
          </li>
        ))}
      </ol>

      {error && (
        <div className="mb-5 text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">
          {error}
        </div>
      )}
      {message && (
        <div className="mb-5 text-sm text-green-700 bg-green-50 border border-green-100 rounded-xl px-4 py-2.5">
          {message}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-1.5">
            Nom complet <span className="text-red-500">*</span>
          </label>
          <input
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            disabled={disabled}
            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-1.5">
            Téléphone <span className="text-red-500">*</span>
          </label>
          <input
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="+228 90 00 00 00"
            disabled={disabled}
            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-1.5">Ville</label>
          <input
            value={city}
            onChange={(event) => setCity(event.target.value)}
            placeholder="Ex : Lomé"
            disabled={disabled}
            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm"
          />
        </div>
        <SearchSelect
          label="Pays"
          value={countryCode}
          disabled={disabled}
          placeholder="Choisir un pays"
          searchPlaceholder="Rechercher un pays…"
          options={countryOptions}
          onChange={setCountryCode}
        />
      </div>

      <h3 className="font-bold text-gray-900 mt-8 mb-3">Mon véhicule</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-1.5">
            Type de véhicule <span className="text-red-500">*</span>
          </label>
          <select
            value={vehicleType}
            onChange={(event) => setVehicleType(event.target.value)}
            disabled={disabled}
            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm"
          >
            {VEHICLE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-1.5">
            Immatriculation
          </label>
          <input
            value={plateNumber}
            onChange={(event) => setPlateNumber(event.target.value)}
            placeholder="Ex : AB 1234 TG"
            disabled={disabled}
            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-1.5">Marque</label>
          <input
            value={brand}
            onChange={(event) => setBrand(event.target.value)}
            disabled={disabled}
            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-1.5">
            Capacité de charge (kg)
          </label>
          <input
            value={capacityWeightKg}
            onChange={(event) => setCapacityWeightKg(event.target.value)}
            inputMode="numeric"
            disabled={disabled}
            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm"
          />
        </div>
      </div>

      <label className="flex items-start gap-3 mt-8 p-4 bg-gray-50 rounded-2xl border border-gray-100 cursor-pointer">
        <input
          type="checkbox"
          checked={acceptedTerms}
          onChange={(event) => setAcceptedTerms(event.target.checked)}
          disabled={disabled}
          className="w-4 h-4 mt-0.5 accent-orange-500"
        />
        <span className="text-sm text-gray-700">
          J&apos;accepte les conditions de service IBXpress applicables aux livreurs, notamment
          l&apos;usage de ma localisation pendant une mission active, et je certifie
          l&apos;exactitude des informations fournies.
        </span>
      </label>

      <button
        type="button"
        onClick={submit}
        disabled={disabled || busy || !acceptedTerms}
        className="w-full mt-6 py-3 bg-orange-500 hover:bg-orange-600 text-white font-bold rounded-xl transition-colors disabled:opacity-50"
      >
        {busy ? "Envoi…" : "Soumettre ma candidature"}
      </button>
    </div>
  );
}
