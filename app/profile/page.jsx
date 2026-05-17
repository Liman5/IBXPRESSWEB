"use client";
import { useState } from "react";
import Link from "next/link";
import { useAuth } from "../lib/AuthContext";
import MainLayout from "../components/layout/MainLayout";

const TABS = ["profil", "commandes", "paramètres"];

export default function ProfilePage() {
  const { user, logout } = useAuth() || {};
  const [tab, setTab] = useState("profil");
  const [displayName, setDisplayName] = useState(user?.displayName || "");
  const [saved, setSaved] = useState(false);

  const initials = user ? (user.displayName || user.email || "U").slice(0, 2).toUpperCase() : "?";

  return (
    <MainLayout>
      <div className="max-w-4xl mx-auto px-4 py-8">
        {!user && (
          <div className="bg-orange-50 border border-orange-200 rounded-2xl p-4 mb-4 flex items-center gap-3">
            <span className="material-icons text-orange-400" aria-hidden="true">info</span>
            <p className="text-sm text-orange-700 flex-1">Connectez-vous pour accéder à votre profil complet.</p>
            <Link href="/login" className="shrink-0 bg-orange-500 text-white text-sm font-bold px-4 py-2 rounded-xl hover:bg-orange-600 transition-colors">Se connecter</Link>
          </div>
        )}
        {/* Header card */}
        <div className="bg-gradient-to-r from-orange-500 to-amber-500 rounded-3xl p-8 text-white mb-6 flex flex-col sm:flex-row items-center gap-6">
          <div className="w-20 h-20 rounded-2xl bg-white/20 flex items-center justify-center text-3xl font-extrabold shrink-0">
            {user?.photoURL ? (
              <img src={user.photoURL} alt={user.displayName} className="w-full h-full object-cover rounded-2xl" />
            ) : (
              initials
            )}
          </div>
          <div className="text-center sm:text-left flex-1">
            <h1 className="text-2xl font-extrabold">{user?.displayName || (user ? "Utilisateur" : "Visiteur")}</h1>
            <p className="text-orange-100">{user?.email || "Non connecté"}</p>
            <div className="flex flex-wrap gap-2 mt-3 justify-center sm:justify-start">
              <span className="bg-white/20 text-xs font-semibold px-3 py-1 rounded-full flex items-center gap-1">
                <span className="material-icons text-sm" aria-hidden="true">verified</span>
                Compte vérifié
              </span>
              <span className="bg-white/20 text-xs font-semibold px-3 py-1 rounded-full flex items-center gap-1">
                <span className="material-icons text-sm" aria-hidden="true">star</span>
                Membre Premium
              </span>
            </div>
          </div>
          <button
            onClick={() => logout?.()}
            className="shrink-0 px-5 py-2.5 bg-white/20 hover:bg-white/30 rounded-full text-sm font-bold transition-colors flex items-center gap-2"
          >
            <span className="material-icons text-base" aria-hidden="true">logout</span>
            Déconnexion
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 bg-gray-100 rounded-2xl p-1 mb-6">
          {TABS.map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex-1 py-2.5 rounded-xl text-sm font-bold transition-colors capitalize ${
                tab === t ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700"
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {/* Tab content */}
        {tab === "profil" && (
          <div className="bg-white rounded-2xl border border-gray-100 p-6">
            <h2 className="font-bold text-gray-900 mb-6">Informations personnelles</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-gray-600 mb-1.5">Nom affiché</label>
                <input
                  value={displayName}
                  onChange={(e) => { setDisplayName(e.target.value); setSaved(false); }}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-600 mb-1.5">Email</label>
                <input
                  value={user?.email || ""}
                  readOnly
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-100 bg-gray-50 text-gray-500 text-sm cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-600 mb-1.5">UID</label>
                <input
                  value={user?.uid || "—"}
                  readOnly
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-100 bg-gray-50 text-gray-400 text-xs font-mono cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-600 mb-1.5">Inscrit via</label>
                <div className="px-4 py-2.5 rounded-xl border border-gray-100 bg-gray-50 text-sm text-gray-500">
                  {user ? (user.providerData?.[0]?.providerId === "google.com" ? "Google" : "Email/Mot de passe") : "—"}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3 mt-6">
              <button
                onClick={() => setSaved(true)}
                className="px-6 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition-colors"
              >
                Sauvegarder
              </button>
              {saved && (
                <span className="flex items-center gap-1 text-green-600 text-sm font-medium">
                  <span className="material-icons text-base" aria-hidden="true">check_circle</span>
                  Sauvegardé
                </span>
              )}
            </div>
          </div>
        )}

        {tab === "commandes" && (
          <div className="bg-white rounded-2xl border border-gray-100 p-6 text-center py-16">
            <span className="material-icons text-4xl text-gray-300 mb-3 block" aria-hidden="true">receipt_long</span>
            <h3 className="font-bold text-gray-700 mb-2">Voir vos commandes</h3>
            <p className="text-gray-400 text-sm mb-6">Retrouvez toutes vos commandes passées dans la page dédiée.</p>
            <Link href="/my-orders" className="inline-block bg-orange-500 text-white font-bold px-6 py-2.5 rounded-xl hover:bg-orange-600 transition-colors">
              Mes commandes
            </Link>
          </div>
        )}

        {tab === "paramètres" && (
          <div className="bg-white rounded-2xl border border-gray-100 p-6">
            <h2 className="font-bold text-gray-900 mb-6">Paramètres du compte</h2>
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between p-4 rounded-xl bg-gray-50">
                <div className="flex items-center gap-3">
                  <span className="material-icons text-gray-500" aria-hidden="true">notifications</span>
                  <div>
                    <div className="font-semibold text-sm text-gray-800">Notifications email</div>
                    <div className="text-xs text-gray-500">Recevez des alertes sur vos commandes</div>
                  </div>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input type="checkbox" defaultChecked className="sr-only peer" />
                  <div className="w-11 h-6 bg-gray-200 peer-checked:bg-orange-500 rounded-full transition-colors peer-checked:after:translate-x-5 after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:w-5 after:h-5 after:transition-transform" />
                </label>
              </div>
              <div className="flex items-center justify-between p-4 rounded-xl bg-gray-50">
                <div className="flex items-center gap-3">
                  <span className="material-icons text-gray-500" aria-hidden="true">language</span>
                  <div>
                    <div className="font-semibold text-sm text-gray-800">Langue</div>
                    <div className="text-xs text-gray-500">Français par défaut</div>
                  </div>
                </div>
                <select className="text-sm border border-gray-200 rounded-xl px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-orange-400 bg-white">
                  <option value="fr">Français</option>
                  <option value="en">English</option>
                </select>
              </div>
              <button className="flex items-center gap-3 p-4 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 transition-colors text-left">
                <span className="material-icons" aria-hidden="true">delete_forever</span>
                <div>
                  <div className="font-semibold text-sm">Supprimer mon compte</div>
                  <div className="text-xs text-red-400">Action irréversible</div>
                </div>
              </button>
            </div>
          </div>
        )}

        {/* Quick links */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6">
          {[
            { href: "/my-orders", icon: "receipt_long", label: "Commandes" },
            { href: "/seller-space", icon: "storefront", label: "Espace vendeur" },
            { href: "/cart", icon: "shopping_cart", label: "Panier" },
            { href: "/blog", icon: "article", label: "Blog" },
          ].map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="flex flex-col items-center gap-2 p-4 bg-white rounded-2xl border border-gray-100 hover:border-orange-200 hover:shadow-md transition-all group"
            >
              <span className="material-icons text-2xl text-gray-400 group-hover:text-orange-500 transition-colors" aria-hidden="true">{link.icon}</span>
              <span className="text-xs font-semibold text-gray-600">{link.label}</span>
            </Link>
          ))}
        </div>
      </div>
    </MainLayout>
  );
}
