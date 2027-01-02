"use client";
import { useEffect, useState } from "react";
import { useAuth } from "../lib/AuthContext";
import MainLayout from "../components/layout/MainLayout";
import Link from "next/link";
import {Settings as DeliverySettings} from "../components/delivery/DeliveryHub";
import AdminDriversPanel from "../components/delivery/AdminDriversPanel";
import AdminPayoutsPanel from "../components/delivery/AdminPayoutsPanel";
import dynamic from "next/dynamic";
import { Coins, Share2, Ticket } from "lucide-react";
const SmartCenter=dynamic(()=>import("../components/SmartCenter"),{ssr:false});
const AffiliateAdmin = dynamic(()=>import("../components/affiliate/Board"),{ssr:false});
const BenefitsManagement=dynamic(()=>import("../components/benefits/Management").then(m=>m.Management),{ssr:false});
const CouponAdmin = dynamic(()=>import("../components/benefits/SellerBenefits").then(m=>m.SellerBenefits),{ssr:false});
const CampaignStudio = dynamic(()=>import("../components/admin/appearance/Studio"),{ssr:false});
import AdminBannersPanel from "../components/admin/AdminBannersPanel";
import AdminPromotionPanel from "../components/admin/AdminPromotionPanel";
import AdminPagesPanel from "../components/admin/AdminPagesPanel";
import AdminOrdersPanel from "../components/admin/AdminOrdersPanel";
import AdminSalesCommissionPanel from "../components/admin/AdminSalesCommissionPanel";
import AdminCurrencyPanel from "../components/admin/AdminCurrencyPanel";
import AdminWalletPanel from "../components/admin/AdminWalletPanel";
import AdminAiPanel from "../components/admin/AdminAiPanel";
import AdminIbxAiPlansPanel from "../components/admin/AdminIbxAiPlansPanel";
import AdminIbxAiEnginePanel from "../components/admin/AdminIbxAiEnginePanel";
import AdminIbxAiStatusPanel from "../components/admin/AdminIbxAiStatusPanel";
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
import AdminNotificationActivityPanel from "../components/admin/AdminNotificationActivityPanel";
import AdminNotificationCategoryPanel from "../components/admin/AdminNotificationCategoryPanel";
import AdminBlogPanel from "../components/admin/AdminBlogPanel";
import AdminCategoriesPanel from "../components/admin/AdminCategoriesPanel";
import AdminInternationalPanel from "../components/admin/AdminInternationalPanel";
import AdminOrderHealthPanel from "../components/admin/AdminOrderHealthPanel";
import AdminOverviewStats from "../components/admin/AdminOverviewStats";
import AdminUsersPanel from "../components/admin/AdminUsersPanel";
import AdminSellerApplicationsPanel from "../components/admin/AdminSellerApplicationsPanel";
import { loadAdminLives } from "../lib/live/client";
import { useLiveEnabled } from "../lib/live/featureFlag";

const ADMIN_SECTIONS = [
  { id: "overview", icon: "dashboard", label: "Vue d'ensemble" },
  { id: "users", icon: "people", label: "Utilisateurs" },
  { id: "products", icon: "inventory_2", label: "Produits" },
  { id: "categories", icon: "category", label: "Catégories" },
  { id: "international", icon: "travel_explore", label: "Page internationale" },
  { id: "orders", icon: "receipt_long", label: "Commandes" },
  { id: "order-health", icon: "report_problem", label: "Commandes à vérifier" },
  { id: "payments", icon: "payments", label: "Paiements" },
  { id: "currency", icon: "currency_exchange", label: "Devises & taux" },
  { id: "wallet", icon: "account_balance_wallet", label: "Portefeuilles & registre" },
  { id: "ai", icon: "smart_toy", label: "IA – Centre de contrôle" },
  { id: "sellers", icon: "store", label: "Vendeurs" },
  { id: "drivers", icon: "delivery_dining", label: "Livreurs" },
  { id: "payouts", icon: "payments", label: "Rémunérations" },
  { id: "reglements", icon: "gavel", label: "Règlements et politiques", href: "/admin/trust" },
  { id: "cases", icon: "report", label: "Incidents & litiges" },
  { id:"smart",icon:"insights",label:"IBX Intelligence commerciale" },
  { id: "affiliation", icon: "share", label: "IBX Coins, Affiliation et Coupons" },
  { id: "appearance", icon: "auto_awesome", label: "Campagnes et apparence" },
  { id: "promotion", icon: "campaign", label: "Bannières & pub" },
  { id: "layout", icon: "view_quilt", label: "Organisation des pages" },
  { id: "blog", icon: "rss_feed", label: "Blog" },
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

export default function AdminPage() {
  const { user } = useAuth() || {};
  const [section, setSection] = useState("overview");
  const [benefitTab, setBenefitTab] = useState("coins");
  const [showProfileCards, setShowProfileCards] = useState(false);
  useEffect(()=>{if(new URLSearchParams(window.location.search).has("campaign"))setSection("appearance")},[]);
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

  /*
   * Les candidatures vendeurs ne sont PLUS lues ici : la lecture navigateur ne
   * voyait que les boutiques publiques (RLS) et l'écriture était refusée sans
   * erreur. `AdminSellerApplicationsPanel` passe par /api/admin/sellers.
   */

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
              <a href="/admin/trust/overview" className="text-sm font-semibold text-orange-700 hover:underline">Centre de confiance et de sécurité</a>
              <a href="/admin/trust" className="ml-3 text-sm font-semibold text-orange-700 hover:underline">Règlements</a>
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
              {sections.map((s) => s.href ? (
                <Link key={s.id} href={s.href} className="flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-semibold shrink-0 text-orange-800 bg-orange-50 hover:bg-orange-100">
                  <span className="material-icons text-base" aria-hidden="true">{s.icon}</span>
                  {s.label}
                </Link>
              ) : (
                <button
                  key={s.id}
                  onClick={() => {setShowProfileCards(false);setSection(s.id);}}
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
                {/* KPI RÉELS (remplace MOCK_STATS) */}
                <AdminOverviewStats />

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

            {section === "users" && <AdminUsersPanel />}

            {section === "sellers" && <AdminSellerApplicationsPanel />}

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
                <DeliverySettings/><AdminDriversPanel />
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
            {/* NOTIFICATIONS : règles du moteur + ACTIVITÉ RÉELLE des envois.
                L'activité est ce qui manquait : sans elle, impossible de savoir
                si une push est partie, acceptée ou refusée par Google/Apple. */}
            {section === "notifications" && (
              <div className="flex flex-col gap-6">
                {/* E11 — réglage GLOBAL par catégorie × canal (distinct des préférences
                    personnelles) : l'administration ne peut que restreindre. */}
                <AdminNotificationCategoryPanel />
                <AdminNotificationActivityPanel />
                <AdminNotificationRulesPanel />
              </div>
            )}

            {/* INCIDENTS & LITIGES – §23 à §26 */}
            {section === "cases" && <AdminCasesPanel />}

            {/* COMMANDES À VÉRIFIER (E8) : réception absente, total incohérent,
                expédition manquante/bloquée, impayée ancienne. Suppression
                manuelle uniquement, et jamais si de l'argent ou une mission existe. */}
            {section === "order-health" && <AdminOrderHealthPanel />}

            {/* BLOG – articles en base (migration 105) + visuel R2 (dossier `blog/`). */}
            {section === "blog" && <AdminBlogPanel />}
            {section === "categories" && <AdminCategoriesPanel />}
            {section === "international" && <AdminInternationalPanel />}

            {/* BANNIÈRES & PUBLICITÉ DU MARKETPLACE – migration 42 */}
            {section==="smart" && <SmartCenter/>}
            {section === "affiliation" && (
              <section className="space-y-5">
                <header className="rounded-2xl border border-orange-100 bg-white p-4 sm:p-6">
                  <h2 className="text-2xl font-bold text-gray-900">IBX Coins, Affiliation et Coupons</h2>
                  <p className="mt-1 text-sm text-gray-600">Gérez séparément chaque programme et retrouvez ses paramètres directement.</p>
                  <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Programmes commerciaux">
                    {[["coins", "IBX Coins", "Récompenses et financement", Coins], ["affiliation", "Affiliation", "Adhésions et commissions", Share2], ["coupons", "Coupons", "Codes et promotions", Ticket]].map(([id,label,description,Icon]) => (
                      <button type="button" key={id} aria-pressed={benefitTab===id} onClick={()=>setBenefitTab(id)}
                        className={"flex flex-col items-start gap-1 rounded-xl border p-4 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 "+(benefitTab===id?"border-orange-500 bg-orange-50 text-orange-900":"border-gray-200 bg-white text-gray-800 hover:border-orange-300")}>
                        <Icon size={24} strokeWidth={1.8} aria-hidden="true" />
                        <span className="font-bold">{label}</span>
                        <span className="text-xs">{description}</span>
                      </button>
                    ))}
                  </div>
                  <button type="button" className="mt-4 rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50" onClick={()=>{setShowProfileCards(true);setSection("appearance");}}>
                    Personnaliser les trois boutons du profil →
                  </button>
                </header>
                {benefitTab==="coins" && <BenefitsManagement standalone />}
                {benefitTab==="affiliation" && <AffiliateAdmin admin />}
                {benefitTab==="coupons" && <CouponAdmin admin />}
              </section>
            )}
            {section === "appearance" && <CampaignStudio showProfileCards={showProfileCards} />}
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
                <AdminSalesCommissionPanel />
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
                {/* IBX AI : plans et abonnements (phase 1 — catalogue et droits). */}
                <AdminIbxAiPlansPanel />
                {/* IBX AI : état, coupure d'urgence et consommation. */}
                <AdminIbxAiStatusPanel />
                {/* IBX AI : crédits et coûts des outils. */}
                <AdminIbxAiEnginePanel />
              </div>
            )}

            {!['smart','overview', 'users', 'sellers', 'drivers', 'payouts', 'cases', 'partners', 'relay', 'team', 'promotion', 'appearance', 'affiliation', 'orders', 'order-health', 'currency', 'wallet', 'ai', 'lives', 'live-clusters', 'notifications', 'layout', 'products', 'blog'].includes(section) && (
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
