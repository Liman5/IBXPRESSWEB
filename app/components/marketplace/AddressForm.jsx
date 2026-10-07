"use client";

/**
 * AddressForm – formulaire d'ajout / modification d'une adresse de livraison.
 *
 * Le formulaire écrit dans `public.addresses` (via la page) : il transmet
 * la **position GPS exacte** mesurée par le navigateur, la précision,
 * l'adresse reconnue par le géocodage inverse et le contact du destinataire.
 * La clé cartographique reste côté serveur (`/api/maps/reverse-geocode`).
 *
 * Suggestions d'adresse : pendant la saisie du champ « Adresse », le serveur
 * (`/api/maps/places`, `client=web`) propose des lieux — Places API côté
 * serveur, et à défaut les villes desservies par IBXpress ainsi que les
 * adresses déjà enregistrées par le compte. Aucune clé n'est exposée.
 */

import { useEffect, useRef, useState } from "react";

import { getAccessToken } from "../../lib/delivery/clientApi";
import {
  fetchPlaceDetails,
  fetchPlaceSuggestions,
  PLACES_MIN_QUERY_LENGTH,
} from "../../lib/delivery/placesClient";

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

/**
 * Champ texte du formulaire.
 *
 * Défini **au niveau du module** (et non dans le corps de `AddressForm`) : un
 * composant recréé à chaque rendu change d'identité, React le démonte et le
 * remonte, et la saisie perdait le focus après le premier caractère.
 */
function Field({
  label,
  name,
  type = "text",
  placeholder,
  required,
  value,
  error,
  onFieldChange,
  onKeyDown,
  autoComplete,
  ariaExpanded,
  ariaControls,
  activeDescendant,
}) {
  return (
    <div>
      <label className="block text-sm font-semibold text-gray-700 mb-1">
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}
      </label>
      <input
        type={type}
        name={name}
        value={value}
        onChange={(e) => onFieldChange(name, e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        autoComplete={autoComplete}
        aria-expanded={ariaExpanded}
        aria-controls={ariaControls}
        aria-autocomplete={ariaControls ? "list" : undefined}
        aria-activedescendant={activeDescendant}
        className={`w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 transition-colors ${
          error ? "border-red-400 bg-red-50" : "border-gray-200"
        }`}
      />
      {error && <p className="text-xs text-red-500 mt-1">{error}</p>}
    </div>
  );
}

/** Libellé court de la provenance d'une suggestion. */
const SOURCE_LABELS = {
  places_new: "Google",
  places: "Google",
  saved_address: "Mes adresses",
  catalog_city: "IBXpress",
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

  /* ── Suggestions d'adresse (Places côté serveur, repli IBXpress) ── */

  const [suggestions, setSuggestions] = useState([]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestIndex, setSuggestIndex] = useState(-1);
  const [suggestNotice, setSuggestNotice] = useState("");
  const [suggestLoading, setSuggestLoading] = useState(false);

  /** Empêche de relancer une recherche juste après un choix. */
  const skipLookupRef = useRef(false);
  /** Pas de recherche au premier rendu (formulaire ouvert en modification). */
  const didMountRef = useRef(false);
  /** Identifiant de la dernière requête : ignore les réponses périmées. */
  const requestIdRef = useRef(0);

  /** Ferme la liste et invalide toute réponse encore en vol. */
  const closeSuggestions = () => {
    requestIdRef.current += 1;
    setSuggestions([]);
    setSuggestOpen(false);
    setSuggestIndex(-1);
    setSuggestNotice("");
  };

  /** Saisie de l'adresse : en dessous du seuil, plus rien à proposer. */
  const handleAddressChange = (key, value) => {
    set(key, value);
    if (value.trim().length < PLACES_MIN_QUERY_LENGTH) closeSuggestions();
  };

  useEffect(() => {
    const query = form.address.trim();

    if (skipLookupRef.current) {
      skipLookupRef.current = false;
      return undefined;
    }
    if (!didMountRef.current) {
      didMountRef.current = true;
      return undefined;
    }
    if (query.length < PLACES_MIN_QUERY_LENGTH) return undefined;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      setSuggestLoading(true);

      const result = await fetchPlaceSuggestions({
        query,
        country: form.country,
        platform: "web",
        signal: controller.signal,
      });

      // Une réponse tardive ne doit jamais écraser une saisie plus récente.
      if (requestId !== requestIdRef.current) return;

      setSuggestLoading(false);
      setSuggestions(result.suggestions);
      setSuggestIndex(-1);
      setSuggestOpen(result.suggestions.length > 0);
      setSuggestNotice(result.error ?? (result.suggestions.length === 0 ? (result.reason ?? "") : ""));
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [form.address, form.country]);

  /**
   * Remplit le formulaire avec la suggestion choisie.
   *
   * La position exacte n'est écrite que si le serveur en renvoie une : pour une
   * ville du catalogue IBXpress (pas de coordonnées), seuls les champs texte
   * sont remplis et le message du serveur est affiché tel quel.
   */
  const applySuggestion = async (suggestion) => {
    skipLookupRef.current = true;
    closeSuggestions();
    setSuggestLoading(true);

    const result = await fetchPlaceDetails({ placeId: suggestion.id, platform: "web" });
    setSuggestLoading(false);

    const parts = result.parts;
    setForm((f) => {
      const next = { ...f };

      if (parts) {
        next.address = parts.street || suggestion.primary;
        if (parts.city) next.city = parts.city;
        if (parts.state) next.state = parts.state;
        // Le pays est un code à 2 lettres : on n'écrit que s'il en est un.
        const countryCode = (parts.country ?? "").trim().toUpperCase();
        if (/^[A-Z]{2}$/.test(countryCode)) next.country = countryCode;
        if (parts.postalCode) next.postalCode = parts.postalCode;
      } else if (suggestion.primary) {
        next.address = suggestion.primary;
      }

      if (result.place) {
        next.lat = result.place.lat.toFixed(7);
        next.lng = result.place.lng.toFixed(7);
        next.accuracy = "";
        next.formattedAddress = result.place.formattedAddress;
      }

      return next;
    });

    setErrors((e) => ({ ...e, address: undefined, city: undefined }));

    if (result.reason) setSuggestNotice(result.reason);
    else if (result.error) setSuggestNotice(result.error);
  };

  /** Clavier : ↑/↓ pour parcourir, Entrée pour choisir, Échap pour fermer. */
  const handleAddressKeyDown = (event) => {
    if (!suggestOpen || suggestions.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSuggestIndex((index) => (index + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSuggestIndex((index) => (index <= 0 ? suggestions.length - 1 : index - 1));
    } else if (event.key === "Enter" && suggestIndex >= 0) {
      event.preventDefault();
      void applySuggestion(suggestions[suggestIndex]);
    } else if (event.key === "Escape") {
      setSuggestOpen(false);
      setSuggestIndex(-1);
    }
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

  return (
    <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-gray-100 p-5 space-y-4">
      <h3 className="font-extrabold text-gray-900 flex items-center gap-2">
        <span className="material-icons text-orange-500" aria-hidden="true">location_on</span>
        {initial ? "Modifier l'adresse" : "Nouvelle adresse"}
      </h3>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field
          label="Libellé"
          name="label"
          placeholder="Domicile, Bureau…"
          value={form.label}
          error={errors.label}
          onFieldChange={set}
        />
        <Field
          label="Nom complet"
          name="fullName"
          placeholder="Ex : Awa Kossi"
          required
          value={form.fullName}
          error={errors.fullName}
          onFieldChange={set}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field
          label="Téléphone"
          name="phone"
          type="tel"
          placeholder="+228 90 00 00 00"
          required
          value={form.phone}
          error={errors.phone}
          onFieldChange={set}
        />
        <Field
          label="Ville"
          name="city"
          placeholder="Ex : Lomé"
          required
          value={form.city}
          error={errors.city}
          onFieldChange={set}
        />
      </div>

      {/* Suggestions pendant la saisie : la liste est un simple frère du
          champ (aucun composant recréé), donc le focus reste dans la saisie. */}
      <div
        className="relative"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setSuggestOpen(false);
        }}
      >
        <Field
          label="Adresse"
          name="address"
          placeholder="Rue, numéro, quartier"
          required
          value={form.address}
          error={errors.address}
          onFieldChange={handleAddressChange}
          onKeyDown={handleAddressKeyDown}
          autoComplete="off"
          ariaExpanded={suggestOpen}
          ariaControls="address-suggestions"
          activeDescendant={
            suggestIndex >= 0 ? `address-suggestion-${suggestIndex}` : undefined
          }
        />

        {suggestOpen && suggestions.length > 0 && (
          <ul
            id="address-suggestions"
            role="listbox"
            aria-label="Suggestions d'adresse"
            className="absolute left-0 right-0 top-full mt-1 z-20 bg-white border border-gray-200 rounded-xl shadow-lg overflow-hidden max-h-72 overflow-y-auto"
          >
            {suggestions.map((suggestion, index) => (
              <li key={suggestion.id} role="presentation">
                <button
                  type="button"
                  id={`address-suggestion-${index}`}
                  role="option"
                  aria-selected={index === suggestIndex}
                  // `preventDefault` garde le focus dans le champ : le clic
                  // remplit le formulaire sans interrompre la saisie.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => void applySuggestion(suggestion)}
                  onMouseEnter={() => setSuggestIndex(index)}
                  className={`w-full text-left px-3 py-2.5 flex items-start gap-2 transition-colors ${
                    index === suggestIndex ? "bg-orange-50" : "hover:bg-gray-50"
                  }`}
                >
                  <span className="material-icons text-base text-gray-400 mt-0.5" aria-hidden="true">
                    {suggestion.source === "saved_address" ? "bookmark" : "place"}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold text-gray-800 truncate">
                      {suggestion.primary}
                    </span>
                    {suggestion.secondary && (
                      <span className="block text-xs text-gray-500 truncate">
                        {suggestion.secondary}
                      </span>
                    )}
                  </span>
                  <span className="text-[10px] font-bold text-gray-400 shrink-0 mt-0.5">
                    {SOURCE_LABELS[suggestion.source] ?? ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {suggestLoading && (
          <p className="text-xs text-gray-400 mt-1">Recherche d&apos;adresses…</p>
        )}

        {!suggestLoading && suggestNotice && (
          <p className="text-xs text-gray-500 mt-1">{suggestNotice}</p>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Field
          label="Région (optionnel)"
          name="state"
          placeholder="Maritime"
          value={form.state}
          error={errors.state}
          onFieldChange={set}
        />
        <Field
          label="Pays (2 lettres)"
          name="country"
          placeholder="TG"
          value={form.country}
          error={errors.country}
          onFieldChange={set}
        />
        <Field
          label="Code postal (optionnel)"
          name="postalCode"
          placeholder="—"
          value={form.postalCode}
          error={errors.postalCode}
          onFieldChange={set}
        />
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
