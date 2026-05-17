"use client";
import { useState } from "react";
import { useAuth } from "../lib/AuthContext";
import MainLayout from "../components/layout/MainLayout";
import Link from "next/link";

const ADMIN_EMAILS = ["admin@ibxpress.com"];

const MOCK_STATS = [
  { icon: "people", label: "Utilisateurs", value: "12 430", change: "+120 ce mois" },
  { icon: "store", label: "Vendeurs", value: "2 140", change: "+35 ce mois" },
  { icon: "inventory_2", label: "Produits", value: "98 500", change: "+1 200" },
  { icon: "shopping_bag", label: "Commandes", value: "34 892", change: "+890" },
  { icon: "payments", label: "Revenu total", value: "1.2M $", change: "+18%" },
  { icon: "rate_review", label: "Avis", value: "67 400", change: "+450" },
];

const ADMIN_SECTIONS = [
  { id: "overview", icon: "dashboard", label: "Vue d'ensemble" },
  { id: "users", icon: "people", label: "Utilisateurs" },
  { id: "products", icon: "inventory_2", label: "Produits" },
  { id: "orders", icon: "receipt_long", label: "Commandes" },
  { id: "payments", icon: "payments", label: "Paiements" },
  { id: "sellers", icon: "store", label: "Vendeurs" },
  { id: "logs", icon: "history", label: "Logs d'audit" },
];

const MOCK_USERS = [
  { id: "u1", name: "Ahmed Benali", email: "ahmed@example.com", role: "buyer", status: "active", joined: "2025-01-15" },
  { id: "u2", name: "TechHub Store", email: "techhub@example.com", role: "seller", status: "active", joined: "2024-12-01" },
  { id: "u3", name: "Fatima Alouane", email: "fatima@example.com", role: "buyer", status: "active", joined: "2025-03-20" },
  { id: "u4", name: "Spam User", email: "spam@example.com", role: "buyer", status: "banned", joined: "2025-02-10" },
];

export default function AdminPage() {
  const { user } = useAuth() || {};
  const [section, setSection] = useState("overview");

  // TODO: re-enable admin guard before production
  // const isAdmin = user && (ADMIN_EMAILS.includes(user.email) || user.email?.endsWith("@ibxpress.com"));

  return (
    <MainLayout>
      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Header */}
        <div className="flex items-center justify-between mb-8 flex-wrap gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-red-500 rounded-xl flex items-center justify-center">
              <span className="material-icons text-white text-xl" aria-hidden="true">admin_panel_settings</span>
            </div>
            <div>
              <h1 className="text-2xl font-extrabold text-gray-900">Administration IBXpress</h1>
              <p className="text-gray-500 text-sm">Connecté en tant que {user?.email || "Visiteur"}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 text-xs font-bold px-4 py-2 rounded-full">
            <span className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
            Mode administrateur
          </div>
        </div>

        <div className="flex flex-col lg:flex-row gap-6">
          {/* Sidebar */}
          <aside className="lg:w-56 shrink-0">
            <nav className="bg-white rounded-2xl border border-gray-100 p-2 flex flex-row lg:flex-col gap-1 overflow-x-auto lg:overflow-visible">
              {ADMIN_SECTIONS.map((s) => (
                <button
                  key={s.id}
                  onClick={() => setSection(s.id)}
                  className={`flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-colors shrink-0 ${
                    section === s.id ? "bg-red-500 text-white" : "text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  <span className="material-icons text-base" aria-hidden="true">{s.icon}</span>
                  {s.label}
                </button>
              ))}
            </nav>
          </aside>

          {/* Main */}
          <div className="flex-1 min-w-0">
            {section === "overview" && (
              <div className="flex flex-col gap-6">
                {/* KPI grid */}
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
                  {MOCK_STATS.map((s) => (
                    <div key={s.label} className="bg-white rounded-2xl border border-gray-100 p-5">
                      <div className="flex items-center gap-3 mb-3">
                        <div className="w-10 h-10 bg-red-50 rounded-xl flex items-center justify-center">
                          <span className="material-icons text-red-500 text-xl" aria-hidden="true">{s.icon}</span>
                        </div>
                        <span className="text-sm text-gray-500">{s.label}</span>
                      </div>
                      <div className="text-2xl font-extrabold text-gray-900">{s.value}</div>
                      <div className="text-xs mt-1 text-green-600 font-medium">{s.change}</div>
                    </div>
                  ))}
                </div>

                {/* Quick actions */}
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-4">Actions rapides</h2>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      { icon: "person_add", label: "Ajouter admin", color: "bg-blue-50 text-blue-600" },
                      { icon: "block", label: "Bannir user", color: "bg-red-50 text-red-600" },
                      { icon: "add_shopping_cart", label: "Valider produit", color: "bg-green-50 text-green-600" },
                      { icon: "download", label: "Export CSV", color: "bg-orange-50 text-orange-600" },
                    ].map((a) => (
                      <button
                        key={a.label}
                        className={`flex flex-col items-center gap-2 p-4 rounded-xl border border-gray-100 hover:shadow-md transition-all ${a.color}`}
                      >
                        <span className="material-icons text-2xl" aria-hidden="true">{a.icon}</span>
                        <span className="text-xs font-semibold">{a.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {section === "users" && (
              <div className="bg-white rounded-2xl border border-gray-100 p-6">
                <div className="flex items-center justify-between mb-5">
                  <h2 className="font-bold text-gray-900">Utilisateurs ({MOCK_USERS.length})</h2>
                  <div className="relative">
                    <span className="material-icons absolute left-3 top-2 text-gray-400 text-base" aria-hidden="true">search</span>
                    <input
                      placeholder="Rechercher..."
                      className="pl-9 pr-4 py-2 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
                    />
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[600px]">
                    <thead>
                      <tr className="text-left text-xs font-semibold text-gray-500 border-b border-gray-100">
                        <th className="pb-3 pr-4">Nom</th>
                        <th className="pb-3 pr-4">Email</th>
                        <th className="pb-3 pr-4">Rôle</th>
                        <th className="pb-3 pr-4">Statut</th>
                        <th className="pb-3">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {MOCK_USERS.map((u) => (
                        <tr key={u.id} className="border-b border-gray-50 last:border-0">
                          <td className="py-3 pr-4 text-sm font-semibold text-gray-800">{u.name}</td>
                          <td className="py-3 pr-4 text-sm text-gray-500">{u.email}</td>
                          <td className="py-3 pr-4">
                            <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${u.role === "seller" ? "bg-blue-100 text-blue-700" : "bg-gray-100 text-gray-600"}`}>
                              {u.role === "seller" ? "Vendeur" : "Acheteur"}
                            </span>
                          </td>
                          <td className="py-3 pr-4">
                            <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${u.status === "active" ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`}>
                              {u.status === "active" ? "Actif" : "Banni"}
                            </span>
                          </td>
                          <td className="py-3">
                            <div className="flex gap-1">
                              <button className="p-1.5 hover:bg-blue-50 rounded-lg transition-colors">
                                <span className="material-icons text-blue-500 text-sm" aria-hidden="true">edit</span>
                              </button>
                              <button className="p-1.5 hover:bg-red-50 rounded-lg transition-colors">
                                <span className="material-icons text-red-400 text-sm" aria-hidden="true">block</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {!["overview", "users"].includes(section) && (
              <div className="flex flex-col items-center justify-center py-24 gap-4 bg-white rounded-2xl border border-gray-100">
                <span className="material-icons text-5xl text-gray-300" aria-hidden="true">
                  {ADMIN_SECTIONS.find((s) => s.id === section)?.icon || "settings"}
                </span>
                <h3 className="font-bold text-gray-700 text-xl">Section en développement</h3>
                <p className="text-gray-400 text-sm">Cette fonctionnalité sera bientôt disponible.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </MainLayout>
  );
}
