"use client";
import { useEffect, useState } from "react";
import { useAuth } from "../lib/AuthContext";
import MainLayout from "../components/layout/MainLayout";
import Link from "next/link";
import { supabase } from "../lib/supabaseClient";
import AdminDriversPanel from "../components/delivery/AdminDriversPanel";
import AdminPayoutsPanel from "../components/delivery/AdminPayoutsPanel";
import AdminBannersPanel from "../components/admin/AdminBannersPanel";
import AdminPromotionPanel from "../components/admin/AdminPromotionPanel";
import AdminPagesPanel from "../components/admin/AdminPagesPanel";
import AdminOrdersPanel from "../components/admin/AdminOrdersPanel";
import AdminCurrencyPanel from "../components/admin/AdminCurrencyPanel";
import AdminWalletPanel from "../components/admin/AdminWalletPanel";
import AdminAiPanel from "../components/admin/AdminAiPanel";
import AdminCasesPanel from "../components/delivery/AdminCasesPanel";
import AdminPartnersPanel from "../components/delivery/AdminPartnersPanel";
import AdminPickupPointsPanel from "../components/delivery/AdminPickupPointsPanel";
import AdminTeamPanel from "../components/delivery/AdminTeamPanel";
import AdminLivesPanel from "../components/admin/AdminLivesPanel";
import AdminLiveAudienceChart from "../components/admin/AdminLiveAudienceChart";
import AdminProductsPanel from "../components/admin/AdminProductsPanel";
import AdminLiveClustersPanel from "../components/admin/AdminLiveClustersPanel";
import AdminLiveClustersSummary from "../components/admin/AdminLiveClustersSummary";
import AdminNotificationRulesPanel from "../components/admin/AdminNotificationRulesPanel";
import { loadAdminLives } from "../lib/live/client";
import { useLiveEnabled } from "../lib/live/featureFlag";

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
  { id: "currency", icon: "currency_exchange", label: "Devises & taux" },
  { id: "wallet", icon: "account_balance_wallet", label: "Portefeuilles & registre" },
  { id: "ai", icon: "smart_toy", label: "IA – Centre de contrôle" },
  { id: "sellers", icon: "store", label: "Vendeurs" },
  { id: "drivers", icon: "delivery_dining", label: "Livreurs" },
  { id: "payouts", icon: "payments", label: "Rémunérations" },
  { id: "cases", icon: "report", label: "Incidents & litiges" },
  { id: "promotion", icon: "campaign", label: "Bannières & pub" },
  { id: "layout", icon: "view_quilt", label: "Organisation des pages" },
  { id: "partners", icon: "local_shipping", label: "Transporteurs" },
  { id: "relay", icon: "store", label: "Points relais" },
  { id: "team", icon: "admin_panel_settings", label: "Administrateurs" },
  { id: "logs", icon: "history", label: "Logs d'audit" },
];

/**
 * Section LIVE : ajoutée au menu UNIQUEMENT si `LIVE_ENABLED` est actif.
 * Elle réutilise le même panneau que la page dédiée `/admin/lives`.
 */
const LIVE_SECTION = { id: "lives", icon: "sensors", label: "Lives en direct" };

/**
 * Section CLUSTERS : gestion des infrastructures média (multi-clusters).
 * Affichée uniquement quand le live est actif.
 */
const LIVE_CLUSTERS_SECTION = { id: "live-clusters", icon: "dns", label: "Clusters live" };

/**
 * Section NOTIFICATIONS : règles du moteur (P5).
 * Toujours proposée : elle existe même quand le live est désactivé.
 */
const NOTIFICATIONS_SECTION = {
  id: "notifications",
  icon: "notifications",
  label: "Notifications",
};

const MOCK_USERS = [
  { id: "u1", name: "Ahmed Benali", email: "ahmed@example.com", role: "buyer", status: "active", joined: "2025-01-15" },
  { id: "u2", name: "TechHub Store", email: "techhub@example.com", role: "seller", status: "active", joined: "2024-12-01" },
  { id: "u3", name: "Fatima Alouane", email: "fatima@example.com", role: "buyer", status: "active", joined: "2025-03-20" },
  { id: "u4", name: "Spam User", email: "spam@example.com", role: "buyer", status: "banned", joined: "2025-02-10" },
];

export default function AdminPage() {
  const { user } = useAuth() || {};
  const [section, setSection] = useState("overview");
  /**
   * Le drapeau vient du serveur (app/layout.jsx) : la section Lives n'est
   * proposée que si la fonctionnalité est réellement ouverte.
   */
  const liveEnabled = useLiveEnabled();
  const sellerSectionIndex = ADMIN_SECTIONS.findIndex((item) => item.id === "sellers");
  const sections = liveEnabled
    ? [
        ...ADMIN_SECTIONS.slice(0, sellerSectionIndex + 1),
        LIVE_SECTION,
        LIVE_CLUSTERS_SECTION,
        ...ADMIN_SECTIONS.slice(sellerSectionIndex + 1),
        NOTIFICATIONS_SECTION,
      ]
    : [...ADMIN_SECTIONS, NOTIFICATIONS_SECTION];
  const [applications, setApplications] = useState([]);
  const [applicationsLoading, setApplicationsLoading] = useState(false);
  const [applicationsError, setApplicationsError] = useState("");
  /** Audience des derniers lives, pour le graphique de la vue d'ensemble. */
  const [audience, setAudience] = useState([]);

  /*
   * Vue d'ensemble : le graphique d'audience utilise les VRAIES données du
   * serveur (`/api/admin/live`). Un échec laisse simplement le cadre vide.
   */
  useEffect(() => {
    if (section !== "overview" || !liveEnabled) return;

    let active = true;

    void (async () => {
      const result = await loadAdminLives();
      if (!active || !result.ok) return;
      const ended = result.data?.recent ?? [];
      const running = result.data?.live ?? [];
      setAudience(ended.length > 0 ? ended : running);
    })();

    return () => {
      active = false;
    };
  }, [section, liveEnabled]);

  // TODO: re-enable admin guard before production
  // const isAdmin = user && (ADMIN_EMAILS.includes(user.email) || user.email?.endsWith("@ibxpress.com"));

  useEffect(() => {
    if (section !== "sellers") return;
    let active = true;
    setApplicationsLoading(true);
    setApplicationsError("");
    async function loadApplications() {
      if (supabase) {
        const { data, error } = await supabase
          .from("seller_profiles")
          .select("id, user_id, shop_name, description, contact_phone, application_country, application_status, is_verified, is_banned, created_at")
          .order("created_at", { ascending: false });
        if (!active) return;
        if (!error) {
          let localApplications = [];
          try {
            localApplications = JSON.parse(localStorage.getItem("ibx_seller_applications") || "[]");
          } catch {}
          setApplications(data?.length ? data : localApplications);
          setApplicationsLoading(false);
          return;
        }
        setApplicationsError(error.message);
      }
      try {
        setApplications(JSON.parse(localStorage.getItem("ibx_seller_applications") || "[]"));
      } catch {
        setApplicationsError("Impossible de charger les candidatures.");
      }
      setApplicationsLoading(false);
    }
    loadApplications();
    return () => { active = false; };
  }, [section]);

  async function reviewApplication(id, action) {
    const approved = action === "approved";
    const banned = action === "banned";
    const updated = applications.map((application) => application.id === id
      ? { ...application, application_status: approved ? "approved" : "rejected", is_verified: approved, is_banned: banned }
      : application);
    setApplications(updated);
    localStorage.setItem("ibx_seller_applications", JSON.stringify(updated));
    if (supabase) {
      const { error } = await supabase
        .from("seller_profiles")
        .update({ application_status: approved ? "approved" : "rejected", is_verified: approved, is_banned: banned })
        .eq("id", id);
      if (error) setApplicationsError(error.message);

      const application = applications.find((item) => item.id === id);
      if (application?.user_id) {
        const { error: profileError } = await supabase
          .from("profiles")
          .update({ role: approved ? "seller" : "buyer" })
          .eq("id", application.user_id);
        if (profileError) setApplicationsError(profileError.message);
      }
    }
  }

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
              {sections.map((s) => (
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

                {/* Graphique : audience réelle des derniers lives (si le live est actif). */}
                {liveEnabled && (
                  <AdminLiveAudienceChart items={audience} />
                )}

                {/* INFRASTRUCTURES LIVE : visibles immédiatement, même inactives. */}
                <AdminLiveClustersSummary />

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
              <>{section === "sellers" && (
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-5">Candidatures vendeurs</h2>
                  {applicationsLoading && <p className="text-sm text-gray-500">Chargement des candidatures...</p>}
                  {applicationsError && <p className="text-sm text-red-600 mb-4">{applicationsError}</p>}
                  {!applicationsLoading && !applications.length && <p className="text-sm text-gray-500">Aucune candidature trouvée.</p>}
                  {applications.map((application) => (
                    <div key={application.id} className="border border-gray-100 rounded-xl p-4 mb-3 flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div>
                        <h3 className="font-bold text-gray-900">{application.shop_name}</h3>
                        <p className="text-sm text-gray-500">{application.description || "Sans description"}</p>
                        <p className="text-xs text-gray-400 mt-1">{application.application_country || "Pays non précisé"} · {application.contact_phone || "Téléphone non précisé"}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${application.is_banned ? "bg-red-100 text-red-700" : application.application_status === "approved" ? "bg-green-100 text-green-700" : "bg-orange-100 text-orange-700"}`}>
                          {application.is_banned ? "Banni" : application.application_status}
                        </span>
                        {application.application_status === "pending" && <>
                          <button onClick={() => reviewApplication(application.id, "approved")} className="px-3 py-2 rounded-lg bg-green-500 text-white text-xs font-bold">Approuver</button>
                          <button onClick={() => reviewApplication(application.id, "rejected")} className="px-3 py-2 rounded-lg bg-red-50 text-red-600 text-xs font-bold">Refuser</button>
                        </>}
                        {application.application_status === "approved" && !application.is_banned && <>
                          <button onClick={() => reviewApplication(application.id, "rejected")} className="px-3 py-2 rounded-lg bg-orange-50 text-orange-700 text-xs font-bold">Révoquer</button>
                          <button onClick={() => reviewApplication(application.id, "banned")} className="px-3 py-2 rounded-lg bg-red-500 text-white text-xs font-bold">Bannir</button>
                        </>}
                      </div>
                    </div>
                  ))}
                </div>
            )}</>)}

            {/* PRODUITS – catalogue de tous les vendeurs, rangé PAR CATÉGORIE. */}
            {section === "products" && <AdminProductsPanel />}

            {/* LIVREURS IBXpress – vérification des dossiers (§8, §30) */}
            {section === "drivers" && (
              <div className="flex flex-col gap-5">
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-1">Dossiers livreurs</h2>
                  <p className="text-xs text-gray-400">
                    Examiner, approuver, demander une correction, refuser ou suspendre un livreur.
                    Un livreur non approuvé ne peut recevoir aucune mission.
                  </p>
                </div>
                <AdminDriversPanel />
              </div>
            )}

            {/* RÉMUNÉRATIONS DES LIVREURS – §21, §30 */}
            {section === "payouts" && (
              <div className="flex flex-col gap-5">
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-1">Rémunérations des livreurs</h2>
                  <p className="text-xs text-gray-400">
                    Mettre à disposition selon le délai de sécurité, enregistrer un versement réel
                    (référence obligatoire) ou retenir avec un motif. Aucun paiement n&apos;est
                    simulé par la plateforme.
                  </p>
                </div>
                <AdminPayoutsPanel />
              </div>
            )}

            {/* LIVES EN DIRECT – surveillance, spectateurs et coupure d'urgence.
                La section n'apparaît dans le menu que si LIVE_ENABLED est actif ;
                le panneau est le même que la page dédiée /admin/lives. */}
            {section === "lives" && <AdminLivesPanel />}

            {/* INFRASTRUCTURES MÉDIA : état, activation, priorité, poids. */}
            {section === "live-clusters" && <AdminLiveClustersPanel />}
            {section === "notifications" && <AdminNotificationRulesPanel />}

            {/* INCIDENTS & LITIGES – §23 à §26 */}
            {section === "cases" && <AdminCasesPanel />}

            {/* BANNIÈRES & PUBLICITÉ DU MARKETPLACE – migration 42 */}
            {section === "promotion" && (
          <div className="grid grid-cols-1 gap-8">
            {/* Régie complète : campagnes payées, emplacements, réglages, file
                d'attente, rotation et statistiques réelles. */}
            <AdminPromotionPanel />

            {/* Les bannières « simples » (migration 42) restent disponibles :
                elles couvrent les emplacements historiques du marketplace. */}
            <div>
              <h2 className="text-lg font-extrabold text-gray-900 mb-3">Bannières historiques</h2>
              <AdminBannersPanel />
            </div>
          </div>
        )}

            {/* ORGANISATION DES PAGES – migration 84.
                Ordre, noms, activation et emplacement publicitaire de chaque
                section : ce que l'administration enregistre ici est exactement
                ce que la page d'accueil affiche. */}
            {section === "layout" && (
              <div className="flex flex-col gap-5">
                <AdminPagesPanel />
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-1">Bannières et campagnes</h2>
                  <p className="text-xs text-gray-400">
                    Les bannières payées par les vendeurs et celles créées par l&apos;administration
                    se placent dans les emplacements choisis dans l&apos;onglet « Bannières &amp; pub » ;
                    l&apos;organisation ci-dessus décide OÙ chaque emplacement apparaît sur la page.
                  </p>
                </div>
              </div>
            )}

            {/* ADMINISTRATEURS – §30 */}
            {section === "team" && <AdminTeamPanel />}

            {/* TRANSPORTEURS & PARTENAIRES – §31 */}
            {section === "partners" && <AdminPartnersPanel />}

            {/* POINTS RELAIS – §32 */}
            {section === "relay" && <AdminPickupPointsPanel />}

            {/* COMMANDES DE LA PLATEFORME – §20, §30 (lecture serveur, sans RLS) */}
            {section === "orders" && (
              <div className="flex flex-col gap-5">
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-1">Commandes de la plateforme</h2>
                  <p className="text-xs text-gray-400">
                    Toutes les commandes : acheteur, adresse de livraison, lignes par vendeur,
                    expéditions et montants réels. Aucun chiffre n&apos;est simulé.
                  </p>
                </div>
                <AdminOrdersPanel />
              </div>
            )}

            {/* DEVISES & TAUX DE CONVERSION – migration 64 */}
            {section === "currency" && (
              <div className="flex flex-col gap-5">
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-1">Devises & taux de conversion</h2>
                  <p className="text-xs text-gray-400">
                    Le FCFA est la devise de référence : les montants enregistrés n&apos;en
                    changent pas. Les taux réglés ici servent à l&apos;affichage, pour tout le
                    monde (site web et application mobile).
                  </p>
                </div>
                <AdminCurrencyPanel />
              </div>
            )}

            {/* PORTEFEUILLES & REGISTRE – migration 65 (IBX Wallet & Ledger) */}
            {section === "wallet" && (
              <div className="flex flex-col gap-5">
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-1">Portefeuilles & registre</h2>
                  <p className="text-xs text-gray-400">
                    Registre en double-entrée : chaque mouvement est équilibré et ne se modifie
                    jamais. Les soldes en découlent. Traiter un retrait, approuver un ajustement,
                    vérifier un litige — sans jamais écrire un solde à la main.
                  </p>
                </div>
                <AdminWalletPanel />
              </div>
            )}

            {/* CENTRE DE CONTRÔLE IA – migration 77 (IBX AI Core) */}
            {section === "ai" && (
              <div className="flex flex-col gap-5">
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-1">Centre de contrôle IA</h2>
                  <p className="text-xs text-gray-400">
                    Interrupteur de l&apos;IA, fonctions actives, plafonds de dépense, routage par
                    fonction, prix des modèles et consommation réelle. Les coûts affichés sont des
                    ESTIMATIONS, jamais des montants facturés — et un coût inconnu reste inconnu.
                  </p>
                </div>
                <AdminAiPanel />
              </div>
            )}

            {!['overview', 'users', 'sellers', 'drivers', 'payouts', 'cases', 'partners', 'relay', 'team', 'promotion', 'orders', 'currency', 'wallet', 'ai', 'lives'].includes(section) && (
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
