"use client";
import { useState } from "react";

const EMPTY_FORM = {
  fullName: "",
  phone: "",
  address: "",
  city: "",
  lat: "",
  lng: "",
  isDefault: false,
};

/**
 * AddressForm – inline form to add/edit a delivery address.
 * Props:
 *   onSave  (address) => void
 *   onCancel () => void
 *   initial  address object to pre-fill when editing
 */
export default function AddressForm({ onSave, onCancel, initial = null }) {
  const [form, setForm] = useState(initial ? { ...initial } : { ...EMPTY_FORM });
  const [gpsLoading, setGpsLoading] = useState(false);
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
    if (Object.keys(e).length) { setErrors(e); return; }
    onSave({ ...form, id: initial?.id || `addr_${Date.now()}` });
  };

  const getGPS = () => {
    if (!navigator.geolocation) return;
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((f) => ({
          ...f,
          lat: pos.coords.latitude.toFixed(6),
          lng: pos.coords.longitude.toFixed(6),
        }));
        setGpsLoading(false);
      },
      () => setGpsLoading(false),
      { timeout: 8000 }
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
        <Field label="Nom complet" name="fullName" placeholder="Ex : Karim Benali" required />
        <Field label="Téléphone" name="phone" type="tel" placeholder="+213 6XX XXX XXX" required />
      </div>

      <Field label="Adresse" name="address" placeholder="Rue, numéro, quartier" required />

      <Field label="Ville" name="city" placeholder="Ex : Alger, Casablanca…" required />

      {/* GPS section */}
      <div>
        <label className="block text-sm font-semibold text-gray-700 mb-2">
          Localisation GPS <span className="text-gray-400 font-normal">(optionnel)</span>
        </label>
        <div className="flex gap-2 flex-wrap">
          <input
            type="number"
            value={form.lat}
            onChange={(e) => set("lat", e.target.value)}
            placeholder="Latitude"
            className="flex-1 min-w-0 border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
          <input
            type="number"
            value={form.lng}
            onChange={(e) => set("lng", e.target.value)}
            placeholder="Longitude"
            className="flex-1 min-w-0 border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
          <button
            type="button"
            onClick={getGPS}
            disabled={gpsLoading}
            className="flex items-center gap-1.5 px-3 py-2.5 bg-blue-50 text-blue-600 font-semibold text-sm rounded-xl hover:bg-blue-100 transition-colors disabled:opacity-60"
          >
            <span className="material-icons text-base" aria-hidden="true">
              {gpsLoading ? "hourglass_empty" : "my_location"}
            </span>
            {gpsLoading ? "…" : "Ma position"}
          </button>
        </div>
        {form.lat && form.lng && (
          <p className="text-xs text-gray-400 mt-1">
            GPS : {form.lat}, {form.lng}
          </p>
        )}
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
