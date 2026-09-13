"use client";

/**
 * IBXpress – « Mes adresses de livraison ».
 *
 * AVANT : les adresses vivaient dans le `localStorage` du navigateur — elles
 * disparaissaient au vidage du cache et ne pouvaient PAS être utilisées par une
 * livraison (aucune ligne en base, donc rien à transmettre au livreur).
 *
 * MAINTENANT : lecture et écriture dans `public.addresses` (RLS `addresses_own`),
 * exactement comme l'application mobile, avec la **position GPS exacte** et le
 * contact du destinataire (migrations 33 et 34). La commande peut donc être
 * rattachée à une adresse réelle.
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import MainLayout from "../components/layout/MainLayout";
import AddressForm from "../components/marketplace/AddressForm";
import { useAuth } from "../lib/AuthContext";
import { supabase } from "../lib/supabaseClient";

const COLUMNS =
  "id, label, street, city, state, country, postal_code, is_default, lat, lng, accuracy_m, formatted_address, contact_name, contact_phone";

/** Ligne de base → objet du formulaire. */
function toForm(row) {
  return {
    id: row.id,
    label: row.label || "",
    fullName: row.contact_name || "",
    phone: row.contact_phone || "",
    address: row.street || "",
    city: row.city || "",
    state: row.state || "",
    country: row.country || "TG",
    postalCode: row.postal_code || "",
    lat: row.lat === null || row.lat === undefined ? "" : String(row.lat),
    lng: row.lng === null || row.lng === undefined ? "" : String(row.lng),
    accuracy: row.accuracy_m === null || row.accuracy_m === undefined ? "" : String(row.accuracy_m),
    formattedAddress: row.formatted_address || "",
    isDefault: row.is_default === true,
  };
}

/** Objet du formulaire → ligne de base (aucune valeur inventée). */
function toRow(form) {
  return {
    label: form.label?.trim() || "Adresse",
    street: form.address?.trim() || "",
    city: form.city?.trim() || "",
    state: form.state?.trim() || null,
    country: (form.country?.trim() || "TG").toUpperCase(),
    postal_code: form.postalCode?.trim() || null,
    contact_name: form.fullName?.trim() || null,
    contact_phone: form.phone?.trim() || null,
    is_default: form.isDefault === true,
    lat: form.lat === "" || form.lat === undefined ? null : Number(form.lat),
    lng: form.lng === "" || form.lng === undefined ? null : Number(form.lng),
    accuracy_m: form.accuracy === "" || form.accuracy === undefined ? null : Number(form.accuracy),
    formatted_address: form.formattedAddress?.trim() || null,
    location_updated_at: new Date().toISOString(),
  };
}

export default function AddressesPage() {
  const { user } = useAuth() || {};
  const [addresses, setAddresses] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!supabase || !user?.uid) {
      setLoading(false);
      return;
    }

    const { data, error: readError } = await supabase
      .from("addresses")
      .select(COLUMNS)
      .eq("user_id", user.uid)
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: false });

    if (readError) setError(`Lecture impossible : ${readError.message}`);
    else setError("");

    setAddresses((data || []).map(toForm));
    setLoading(false);
  }, [user?.uid]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Une seule adresse par défaut : les autres sont désactivées en même temps. */
  const clearOtherDefaults = async (keepId) => {
    let query = supabase.from("addresses").update({ is_default: false }).eq("user_id", user.uid);
    if (keepId) query = query.neq("id", keepId);
    await query;
  };

  const handleSave = async (form) => {
    if (!supabase || !user?.uid) {
      setError("Connectez-vous pour enregistrer vos adresses de livraison.");
      return;
    }

    const row = toRow(form);
    setError("");

    if (form.id) {
      const { error: updateError } = await supabase
        .from("addresses")
        .update(row)
        .eq("id", form.id)
        .eq("user_id", user.uid);

      if (updateError) {
        setError(`Mise à jour impossible : ${updateError.message}`);
        return;
      }
      if (row.is_default) await clearOtherDefaults(form.id);
    } else {
      const { error: insertError } = await supabase
        .from("addresses")
        .insert({ user_id: user.uid, ...row });

      if (insertError) {
        setError(`Enregistrement impossible : ${insertError.message}`);
        return;
      }
      if (row.is_default) await clearOtherDefaults();
    }

    await load();
    setShowForm(false);
    setEditTarget(null);
  };

  const handleDelete = async (id) => {
    if (!supabase || !user?.uid) return;
    const { error: deleteError } = await supabase
      .from("addresses")
      .delete()
      .eq("id", id)
      .eq("user_id", user.uid);

    if (deleteError) setError(`Suppression impossible : ${deleteError.message}`);
    await load();
  };

  const handleSetDefault = async (id) => {
    if (!supabase || !user?.uid) return;
    const { error: updateError } = await supabase
      .from("addresses")
      .update({ is_default: true })
      .eq("id", id)
      .eq("user_id", user.uid);

    if (updateError) {
      setError(`Mise à jour impossible : ${updateError.message}`);
      return;
    }
    await clearOtherDefaults(id);
    await load();
  };

  return (
    <MainLayout>
      <div className="max-w-2xl mx-auto px-4 py-8">
        {/* Breadcrumb */}
        <nav className="flex items-center gap-2 text-sm text-gray-500 mb-6 flex-wrap">
          <Link href="/profile" className="hover:text-orange-500">Profil</Link>
          <span className="material-icons text-base" aria-hidden="true">chevron_right</span>
          <span className="text-gray-800 font-medium">Mes adresses</span>
        </nav>

        <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
          <h1 className="text-2xl font-extrabold text-gray-900 flex items-center gap-2">
            <span className="material-icons text-orange-500" aria-hidden="true">location_on</span>
            Mes adresses de livraison
          </h1>
          {!showForm && (
            <button
              onClick={() => { setEditTarget(null); setShowForm(true); }}
              className="flex items-center gap-2 px-4 py-2 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition-colors text-sm"
            >
              <span className="material-icons text-base" aria-hidden="true">add</span>
              Ajouter
            </button>
          )}
        </div>

        {!user && (
          <div className="flex items-center gap-2 bg-orange-50 border border-orange-200 text-orange-700 rounded-xl p-3 text-sm mb-6">
            <span className="material-icons text-base" aria-hidden="true">info</span>
            <span className="flex-1">Connectez-vous pour gérer vos adresses de livraison.</span>
            <Link href="/login" className="shrink-0 bg-orange-500 text-white text-sm font-bold px-4 py-2 rounded-xl hover:bg-orange-600 transition-colors">
              Se connecter
            </Link>
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 rounded-xl p-3 text-sm mb-6">
            <span className="material-icons text-base" aria-hidden="true">error</span>
            {error}
          </div>
        )}

        {loading && (
          <div className="bg-white rounded-2xl border border-gray-100 p-8 text-center text-gray-500 mb-6">
            Chargement de vos adresses…
          </div>
        )}

        {/* Add / Edit form */}
        {showForm && (
          <div className="mb-6">
            <AddressForm
              initial={editTarget}
              onSave={handleSave}
              onCancel={() => { setShowForm(false); setEditTarget(null); }}
            />
          </div>
        )}

        {/* Address list */}
        {addresses.length === 0 && !showForm ? (
          <div className="flex flex-col items-center justify-center py-20 gap-4">
            <div className="w-20 h-20 bg-orange-50 rounded-full flex items-center justify-center">
              <span className="material-icons text-orange-300 text-4xl" aria-hidden="true">location_off</span>
            </div>
            <h2 className="text-lg font-bold text-gray-700">Aucune adresse enregistrée</h2>
            <p className="text-gray-400 text-sm text-center">
              Ajoutez une adresse pour faciliter vos commandes.
            </p>
            <button
              onClick={() => setShowForm(true)}
              className="px-6 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition-colors text-sm"
            >
              Ajouter une adresse
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {addresses.map((addr) => (
              <div
                key={addr.id}
                className={`bg-white rounded-2xl border p-5 transition-all ${
                  addr.isDefault
                    ? "border-orange-400 shadow-md shadow-orange-50"
                    : "border-gray-100 hover:border-gray-200"
                }`}
              >
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <p className="font-bold text-gray-900">{addr.fullName || addr.label}</p>
                      {addr.label && addr.fullName && (
                        <span className="text-[10px] font-bold bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full">
                          {addr.label}
                        </span>
                      )}
                      {addr.isDefault && (
                        <span className="text-[10px] font-bold bg-orange-500 text-white px-2 py-0.5 rounded-full">
                          Par défaut
                        </span>
                      )}
                    </div>
                    {addr.phone && <p className="text-sm text-gray-600">{addr.phone}</p>}
                    <p className="text-sm text-gray-600">{addr.address}</p>
                    <p className="text-sm text-gray-600">
                      {addr.city}
                      {addr.state ? `, ${addr.state}` : ""} · {addr.country}
                      {addr.postalCode ? ` · ${addr.postalCode}` : ""}
                    </p>

                    {addr.lat && addr.lng ? (
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <span className="text-xs text-gray-500">
                          GPS : {addr.lat}, {addr.lng}
                          {addr.accuracy ? ` · ±${Math.round(Number(addr.accuracy))} m` : ""}
                        </span>
                        <a
                          href={`https://www.google.com/maps?q=${addr.lat},${addr.lng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-blue-500 hover:underline"
                        >
                          <span className="material-icons text-xs" aria-hidden="true">map</span>
                          Voir sur la carte
                        </a>
                      </div>
                    ) : (
                      <p className="text-xs text-gray-400 mt-1">
                        Position exacte non renseignée — modifiez l&apos;adresse pour la mesurer.
                      </p>
                    )}

                    {addr.formattedAddress && (
                      <p className="text-xs text-green-700 mt-1">
                        Adresse reconnue : {addr.formattedAddress}
                      </p>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex gap-2 shrink-0">
                    {!addr.isDefault && (
                      <button
                        onClick={() => handleSetDefault(addr.id)}
                        title="Définir par défaut"
                        className="p-2 rounded-xl border border-gray-200 text-gray-500 hover:border-orange-400 hover:text-orange-500 transition-colors"
                      >
                        <span className="material-icons text-base" aria-hidden="true">check_circle</span>
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setEditTarget(addr);
                        setShowForm(true);
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                      title="Modifier"
                      className="p-2 rounded-xl border border-gray-200 text-gray-500 hover:border-blue-400 hover:text-blue-500 transition-colors"
                    >
                      <span className="material-icons text-base" aria-hidden="true">edit</span>
                    </button>
                    <button
                      onClick={() => handleDelete(addr.id)}
                      title="Supprimer"
                      className="p-2 rounded-xl border border-gray-200 text-gray-500 hover:border-red-400 hover:text-red-500 transition-colors"
                    >
                      <span className="material-icons text-base" aria-hidden="true">delete</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </MainLayout>
  );
}
