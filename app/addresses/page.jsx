"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import MainLayout from "../components/layout/MainLayout";
import AddressForm from "../components/marketplace/AddressForm";

const STORAGE_KEY = "ibx_addresses";

function loadAddresses() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  } catch {
    return [];
  }
}

function saveAddresses(list) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

export default function AddressesPage() {
  const [addresses, setAddresses] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [editTarget, setEditTarget] = useState(null);

  useEffect(() => {
    setAddresses(loadAddresses());
  }, []);

  const persist = (list) => {
    setAddresses(list);
    saveAddresses(list);
  };

  const handleSave = (addr) => {
    let updated;
    if (addresses.find((a) => a.id === addr.id)) {
      // Edit
      updated = addresses.map((a) => (a.id === addr.id ? addr : a));
    } else {
      // New
      updated = [...addresses, addr];
    }
    // Enforce single default
    if (addr.isDefault) {
      updated = updated.map((a) => ({ ...a, isDefault: a.id === addr.id }));
    }
    persist(updated);
    setShowForm(false);
    setEditTarget(null);
  };

  const handleDelete = (id) => {
    persist(addresses.filter((a) => a.id !== id));
  };

  const handleSetDefault = (id) => {
    persist(addresses.map((a) => ({ ...a, isDefault: a.id === id })));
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
                    <div className="flex items-center gap-2 mb-1">
                      <p className="font-bold text-gray-900">{addr.fullName}</p>
                      {addr.isDefault && (
                        <span className="text-[10px] font-bold bg-orange-500 text-white px-2 py-0.5 rounded-full">
                          Par défaut
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-gray-600">{addr.phone}</p>
                    <p className="text-sm text-gray-600">{addr.address}</p>
                    <p className="text-sm text-gray-600">{addr.city}</p>
                    {addr.lat && addr.lng && (
                      <a
                        href={`https://www.google.com/maps?q=${addr.lat},${addr.lng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-blue-500 hover:underline mt-1"
                      >
                        <span className="material-icons text-xs" aria-hidden="true">map</span>
                        Voir sur la carte
                      </a>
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
