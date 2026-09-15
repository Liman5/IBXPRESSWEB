"use client";

/**
 * AddressForm – formulaire d'ajout / modification d'une adresse de livraison.
 *
 * Le formulaire écrit dans `public.addresses` (via la page) : il transmet
 * désormais la **position GPS exacte** mesurée par le navigateur, la précision,
 * l'adresse reconnue par le géocodage inverse et le contact du destinataire.
 * La clé cartographique reste côté serveur (`/api/maps/reverse-geocode`).
 */

import { useState } from "react";

import { getAccessToken } from "../../lib/delivery/clientApi";

const EMPTY_FORM = {
  label: "Domicile",
  fullName: "",
  phone: "",
  address: "",
  city: "",
  state: "",
  country: "TG",
  postalCode: "",
  lat: "",
  lng: "",
  accuracy: "",
  formattedAddress: "",
  isDefault: false,
};

export default function AddressForm({ onSave, onCancel, initial = null }) {
  const [form, setForm] = useState(initial ? { ...EMPTY_FORM, ...initial } : { ...EMPTY_FORM });
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsMessage, setGpsMessage] = useState("");
  const [errors, setErrors] = useState({});

  const set = (key, value) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const validate = () => {
    const e = {};
    if (!form.fullName.trim()) e.fullName = "Nom requis";
    if (!form.phone.trim()) e.phone = "Téléphone requis";
    if (!form.address.trim()) e.address = "Adresse requise";
    if (!form.city.trim()) e.city = "Ville requise";
    return e;
  };

  const handleSubmit = (ev) => {
    ev.preventDefault();
    const e = validate();
    if (Object.keys(e).length) {
      setErrors(e);
      return;
    }
    onSave({ ...form });
  };

  /** Mesure la position puis demande l'adresse correspondante au serveur. */
  const getGPS = async () => {
    setGpsMessage("");

    if (!navigator.geolocation) {
      setGpsMessage("La géolocalisation n'est pas disponible dans ce navigateur.");
      return;
    }

    setGpsLoading(true);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;

        setForm((f) => ({
          ...f,
          lat: lat.toFixed(7),
          lng: lng.toFixed(7),
          accuracy: pos.coords.accuracy === null ? "" : String(Math.round(pos.coords.accuracy)),
        }));

        setGpsMessage(
          pos.coords.accuracy
            ? `Position mesurée à ±${Math.round(pos.coords.accuracy)} m.`
            : "Position mesurée.",
        );

        try {
          // La route exige un utilisateur connecté : on transmet le jeton de
          // session, sinon l'adresse n'était jamais résolue (401 silencieux).
          const token = await getAccessToken();
          const response = await fetch(`/api/maps/reverse-geocode?lat=${lat}&lng=${lng}`, {
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          });
          const payload = await response.json().catch(() => null);

          if (payload?.ok && payload.data?.formattedAddress) {
            setForm((f) => ({ ...f, formattedAddress: payload.data.formattedAddress }));
            setGpsMessage(`Position confirmée (${payload.data.provider}).`);
          } else if (payload?.ok && payload.data?.message) {
            setGpsMessage(payload.data.message);
          } else if (response.status === 401) {
            setGpsMessage(
              "Position enregistrée. Connectez-vous pour obtenir l'adresse correspondante.",
            );
          }
        } catch {
          setGpsMessage("Position enregistrée. Adresse non résolue (serveur injoignable).");
        } finally {
          setGpsLoading(false);
        }
      },
      () => {
        setGpsLoading(false);
        setGpsMessage("Position refusée par le navigateur. Saisissez les coordonnées ou laissez vide.");
      },
      { timeout: 10000, enableHighAccuracy: true },
    );
  };

  const Field = ({ label, name, type = "text", placeholder, required }) => (
    <div>
      <label className="block text-sm font-semibold text-gray-700 mb-1">
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}
      </label>
      <input
        type={type}
        value={form[name]}
        onChange={(e) => set(name, e.target.value)}
        placeholder={placeholder}
        className={`w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 transition-colors ${
          errors[name] ? "border-red-400 bg-red-50" : "border-gray-200"
        }`}
      />
      {errors[name] && <p className="text-xs text-red-500 mt-1">{errors[name]}</p>}
    </div>
  );

  return (
    <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-gray-100 p-5 space-y-4">
      <h3 className="font-extrabold text-gray-900 flex items-center gap-2">
        <span className="material-icons text-orange-500" aria-hidden="true">location_on</span>
        {initial ? "Modifier l'adresse" : "Nouvelle adresse"}
      </h3>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Libellé" name="label" placeholder="Domicile, Bureau…" />
        <Field label="Nom complet" name="fullName" placeholder="Ex : Awa Kossi" required />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Téléphone" name="phone" type="tel" placeholder="+228 90 00 00 00" required />
        <Field label="Ville" name="city" placeholder="Ex : Lomé" required />
      </div>

      <Field label="Adresse" name="address" placeholder="Rue, numéro, quartier" required />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Field label="Région (optionnel)" name="state" placeholder="Maritime" />
        <Field label="Pays (2 lettres)" name="country" placeholder="TG" />
        <Field label="Code postal (optionnel)" name="postalCode" placeholder="—" />
      </div>

      {/* GPS section */}
      <div className="rounded-xl bg-orange-50 border border-orange-100 p-4 space-y-3">
        <div>
          <p className="text-sm font-bold text-orange-700 flex items-center gap-2">
            <span className="material-icons text-base" aria-hidden="true">my_location</span>
            Position exacte (GPS)
          </p>
          <p className="text-xs text-orange-700/80 mt-1">
            Elle permet au livreur de trouver le lieu précis. Mesurez-la ici, saisissez les
            coordonnées à la main, ou laissez vide.
          </p>
        </div>

        <div className="flex gap-2 flex-wrap">
          <input
            type="number"
            step="any"
            value={form.lat}
            onChange={(e) => set("lat", e.target.value)}
            placeholder="Latitude"
            className="flex-1 min-w-0 border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
          <input
            type="number"
            step="any"
            value={form.lng}
            onChange={(e) => set("lng", e.target.value)}
            placeholder="Longitude"
            className="flex-1 min-w-0 border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
          <button
            type="button"
            onClick={getGPS}
            disabled={gpsLoading}
            className="flex items-center gap-1.5 px-4 py-2.5 bg-orange-500 text-white font-bold text-sm rounded-xl hover:bg-orange-600 transition-colors disabled:opacity-60"
          >
            <span className="material-icons text-base" aria-hidden="true">
              {gpsLoading ? "hourglass_empty" : "gps_fixed"}
            </span>
            {gpsLoading ? "Mesure…" : "Ma position exacte"}
          </button>
        </div>

        {form.lat && form.lng && (
          <div className="flex items-center gap-3 flex-wrap">
            <p className="text-xs font-bold text-gray-800">
              GPS : {form.lat}, {form.lng}
              {form.accuracy ? ` · ±${form.accuracy} m` : ""}
            </p>
            <a
              href={`https://www.google.com/maps?q=${form.lat},${form.lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600 hover:underline"
            >
              <span className="material-icons text-xs" aria-hidden="true">map</span>
              Voir sur la carte
            </a>
            <button
              type="button"
              onClick={() => { set("lat", ""); set("lng", ""); set("accuracy", ""); }}
              className="text-xs text-gray-500 hover:text-gray-700 underline"
            >
              Effacer
            </button>
          </div>
        )}

        {form.formattedAddress && (
          <p className="text-xs text-green-700 bg-green-50 border border-green-100 rounded-lg p-2">
            Adresse reconnue : {form.formattedAddress}
          </p>
        )}

        {gpsMessage && <p className="text-xs text-gray-600">{gpsMessage}</p>}
      </div>

      {/* Default checkbox */}
      <label className="flex items-center gap-2 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={form.isDefault}
          onChange={(e) => set("isDefault", e.target.checked)}
          className="w-4 h-4 accent-orange-500 rounded"
        />
        <span className="text-sm text-gray-700">Définir comme adresse par défaut</span>
      </label>

      {/* Actions */}
      <div className="flex gap-3 pt-1">
        <button
          type="submit"
          className="flex-1 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition-colors text-sm"
        >
          {initial ? "Mettre à jour" : "Ajouter l'adresse"}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-5 py-2.5 border border-gray-200 text-gray-600 font-semibold rounded-xl hover:bg-gray-50 transition-colors text-sm"
          >
            Annuler
          </button>
        )}
      </div>
    </form>
  );
}
