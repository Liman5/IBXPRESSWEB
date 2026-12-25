"use client";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "../../lib/AuthContext";
import { useChatUnread } from "../../lib/chat/useChat";
import NotificationsBell from "../delivery/NotificationsBell";
import { AiStatusDot, useAiStatus } from "../ai/AiStatusPill";
import AiPhotoSearchButton from "../ai/AiPhotoSearchDialog";
import AiSearchOverlay from "../ai/AiSearchOverlay";
import Sidebar from "./Sidebar";
import LiveButton from "../live/LiveButton";
import {
  useRotatingSearchIdea,
  useCompactScreen,
  searchIdeaPlaceholder,
} from "../ai/useRotatingSearchIdea";

const BOTTOM_NAV = [
  { href: "/dashboard", icon: "home", label: "Accueil" },
  { href: "/my-orders", icon: "local_shipping", label: "Commandes" },
  { href: "/cart", icon: "shopping_cart", label: "Panier", isCart: true },
  { href: "/seller-space", icon: "sell", label: "Vendre" },
  { href: "/profile", icon: "person", label: "Profil" },
];

/**
 * La liste du TIROIR mobile (`DRAWER_NAV`) a été supprimée : le tiroir affiche
 * `Sidebar` en variante « drawer », c'est-à-dire exactement la même navigation
 * que la colonne de gauche du bureau. Deux listes séparées finissaient toujours
 * par diverger.
 *
 * `PROFILE_LINKS` reste en revanche nécessaire : c'est le menu du COMPTE (bouton
 * rond en haut à droite), qui est un raccourci court et non la navigation
 * complète. Les libellés et les icônes sont ceux de `Sidebar` pour que les deux
 * restent cohérents.
 */
const PROFILE_LINKS = [
  { href: "/profile", icon: "manage_accounts", label: "Mon profil" },
  { href: "/my-orders", icon: "receipt_long", label: "Mes commandes" },
  // Seul lien portant la pastille de messages non lus (voir plus bas).
  { href: "/messages", icon: "forum", label: "Messages", unread: true },
  { href: "/affiliation", icon: "share", label: "Affiliation IBXpress" },
  { href: "/wallet", icon: "account_balance_wallet", label: "Mon portefeuille" },
  { href: "/addresses", icon: "location_on", label: "Mes adresses" },
  // Réservés aux comptes vendeurs : filtrés à l'affichage.
  { href: "/my-shop", icon: "storefront", label: "Ma boutique", seller: true },
  { href: "/promotion", icon: "campaign", label: "Promouvoir", seller: true },
];

export default function TopNavbar() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, logout } = useAuth() || {};
  // Pastille « Messages » : compteur réel (acheteur comme vendeur).
  const unreadMessages = useChatUnread(Boolean(user));
  // État RÉEL de l'IA (prête / coupée / sans clé), lu une fois au montage : le
  // badge de la barre de recherche doit afficher CET état — sinon il reste bloqué
  // sur « vérification » et la personne croit que l'IA ne fonctionne pas.
  const { status: aiStatus } = useAiStatus();

  /** L'idée qui défile dans la barre : elle change une par une. */
  const idea = useRotatingSearchIdea();
  /** Écran étroit : le texte indicatif doit être court, sinon il est coupé. */
  const compact = useCompactScreen();
  /** Fenêtre de recherche : elle s'ouvre au clic sur la barre. */
  const [searchOpen, setSearchOpen] = useState(false);
  /** Demande transmise à la fenêtre : vide = la personne écrit la sienne. */
  const [searchSeed, setSearchSeed] = useState("");
  const [cartCount, setCartCount] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const profileRef = useRef(null);

  /* ── Menu du compte (bouton rond) : court, et vendeur uniquement si vendeur ── */
  const isSeller = user?.role === "seller";
  const profileLinks = PROFILE_LINKS.filter((link) => !link.seller || isSeller);

  /* ── Initiales avatar ── */
  const displayName = user?.displayName || user?.full_name || "";
  const initials = displayName.trim()
    ? displayName.trim().split(/\s+/).slice(0, 2).map((w) => w[0].toUpperCase()).join("")
    : user?.email?.[0]?.toUpperCase() || "?";

  /* ── Panier ── */
  useEffect(() => {
    const update = () => {
      try {
        const cart = JSON.parse(localStorage.getItem("ibx_cart") || "[]");
        setCartCount(cart.reduce((s, i) => s + (i.qty || 1), 0));
      } catch { setCartCount(0); }
    };
    update();
    window.addEventListener("storage", update);
    window.addEventListener("cart-updated", update);
    return () => { window.removeEventListener("storage", update); window.removeEventListener("cart-updated", update); };
  }, []);

  /* ── Fermer dropdown profil au clic extérieur ── */
  useEffect(() => {
    const handler = (e) => {
      if (profileRef.current && !profileRef.current.contains(e.target)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  /**
   * Recherche : la fenêtre IBX AI s'ouvre sur la demande et MONTRE le travail
   * (étapes, puis produits réels du catalogue).
   *
   * Une phrase passe par l'IA ; des mots-clés (« iphone 13 ») restent une recherche
   * de catalogue, donc GRATUITE. Et si l'IA est indisponible, on l'écrit.
   */
  /**
   * Le bouton « Rechercher » lance l'IDÉE AFFICHÉE : la proposition qui défile dans
   * la barre devient la demande envoyée.
   */
  const searchCurrentIdea = (e) => {
    e.preventDefault();
    setSearchSeed(idea);
    setSearchOpen(true);
  };

  /**
   * Un clic sur la barre ouvre la fenêtre VIDE : c'est là que la personne écrit sa
   * propre demande (et qu'elle voit les étapes de la recherche).
   */
  const openForTyping = () => {
    setSearchSeed("");
    setSearchOpen(true);
  };

  const handleLogout = async () => {
    setProfileOpen(false);
    setDrawerOpen(false);
    await logout?.();
    router.push("/");
  };

  const isActive = (href) =>
    href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(href);

  return (
    <>
      {/* ══ HEADER FIXE ══ */}
      <header className="bg-white fixed top-0 left-0 right-0 z-40 shadow-sm">

        {/* Ligne principale */}
        <div className="max-w-screen-2xl mx-auto px-3 sm:px-4 lg:px-6">
          <div className="flex items-center gap-3 h-16">

            {/* Hamburger (mobile) */}
            <button
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden p-2 rounded-xl text-gray-500 hover:bg-gray-100 flex-shrink-0 transition-colors"
              aria-label="Menu"
            >
              <span className="material-icons text-2xl">menu</span>
            </button>

            {/* Logo */}
            <Link href="/dashboard" className="flex-shrink-0 flex items-center gap-1 select-none">
              <span className="text-xl sm:text-2xl font-extrabold tracking-tight leading-none">
                <span className="text-orange-500">IB</span>
                <span className="text-gray-800">Xpress</span>
              </span>
            </Link>

            {/* Actions droite */}
            <div className="flex items-center gap-0.5 flex-shrink-0 ml-auto">

              {/*
                Bouton LIVE : visible seulement si LIVE_ENABLED est actif.
                Vendeur → démarre un live ; acheteur → ouvre la liste des lives.
              */}
              <LiveButton variant="watch" compact />

              {/* Panier */}
              <Link href="/cart" className="relative p-2 rounded-xl hover:bg-gray-100 transition-colors group" aria-label={`Panier, ${cartCount} articles`}>
                <span className="material-icons text-2xl text-gray-600 group-hover:text-orange-500 transition-colors">shopping_cart</span>
                {cartCount > 0 && (
                  <span className="absolute top-0.5 right-0.5 bg-red-500 text-white text-[10px] font-bold rounded-full min-w-[18px] h-[18px] flex items-center justify-center px-0.5 leading-none">
                    {cartCount > 99 ? "99+" : cartCount}
                  </span>
                )}
              </Link>

              {/* Notifications – compteur réel (§35) */}
              <NotificationsBell />

              {/* Zone Auth */}
              {user ? (
                /* Avatar + dropdown profil */
                <div className="relative hidden sm:block" ref={profileRef}>
                  <button
                    onClick={() => setProfileOpen((v) => !v)}
                    className="flex items-center gap-2 ml-1 px-2 py-1.5 rounded-xl hover:bg-gray-100 transition-colors"
                    aria-expanded={profileOpen}
                    aria-label="Mon profil"
                  >
                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-orange-400 to-orange-600 flex items-center justify-center text-white text-sm font-bold shadow-sm flex-shrink-0">
                      {initials}
                    </div>
                    <div className="hidden md:block text-left min-w-0 max-w-[120px]">
                      <p className="text-sm font-semibold text-gray-800 leading-tight truncate">
                        {displayName || "Mon compte"}
                      </p>
                      <p className="text-[11px] text-gray-400 leading-tight truncate">{user.email}</p>
                    </div>
                    <span className="material-icons text-sm text-gray-400 hidden md:block">
                      {profileOpen ? "expand_less" : "expand_more"}
                    </span>
                  </button>

                  {/* Dropdown profil */}
                  {profileOpen && (
                    <div className="absolute right-0 top-full mt-2 w-64 bg-white rounded-2xl shadow-xl border border-gray-100 overflow-hidden z-50">
                      {/* En-tête */}
                      <div className="px-4 py-4 bg-gradient-to-br from-orange-50 to-orange-100 flex items-center gap-3">
                        <div className="w-12 h-12 rounded-full bg-gradient-to-br from-orange-400 to-orange-600 flex items-center justify-center text-white text-lg font-bold shadow-md flex-shrink-0">
                          {initials}
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-gray-900 truncate">{displayName || "Utilisateur"}</p>
                          <p className="text-xs text-gray-500 truncate mt-0.5">{user.email}</p>
                          <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-orange-200 text-orange-800">
                            {user.role === "seller" ? "Vendeur" : user.role === "admin" ? "Admin" : "Acheteur"}
                          </span>
                        </div>
                      </div>
                      {/* Liens */}
                      <div className="py-2">
                        {profileLinks.map((l) => (
                          <Link
                            key={l.href}
                            href={l.href}
                            onClick={() => setProfileOpen(false)}
                            /*
                             * Sans préchargement : le menu est re-rendu à chaque
                             * changement de l'idée de recherche, et chaque rendu
                             * relançait un préchargement (le journal du serveur
                             * affichait des centaines de rendus de page).
                             */
                            prefetch={false}
                            className="flex items-center gap-3 px-4 py-2.5 text-sm text-gray-700 hover:bg-orange-50 hover:text-orange-600 transition-colors"
                          >
                            <span className="material-icons text-[18px] text-gray-400">{l.icon}</span>
                            {l.label}
                            {l.unread && unreadMessages > 0 && (
                              <span className="ml-auto min-w-5 h-5 px-1.5 bg-orange-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                                {unreadMessages > 9 ? "9+" : unreadMessages}
                              </span>
                            )}
                          </Link>
                        ))}
                      </div>
                      {/* Déconnexion */}
                      <div className="border-t border-gray-100 py-2">
                        <button
                          onClick={handleLogout}
                          className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-red-500 hover:bg-red-50 transition-colors"
                        >
                          <span className="material-icons text-[18px]">logout</span>
                          Déconnexion
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="hidden sm:flex items-center gap-1.5 ml-1">
                  <Link href="/login" className="px-3 py-1.5 rounded-full text-sm font-semibold text-orange-500 border border-orange-300 hover:bg-orange-50 transition-colors">
                    Connexion
                  </Link>
                  <Link href="/register" className="px-3 py-1.5 rounded-full text-sm font-semibold text-white bg-orange-500 hover:bg-orange-600 transition-colors">
                    Inscription
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Barre de recherche : les propositions DÉFILENT ICI, une par une. Un clic
            (ou Entrée) ouvre la fenêtre de recherche, où la personne écrit la sienne. */}
        <div className="border-t border-gray-100 px-3 sm:px-4 lg:px-6 py-2 bg-white">
          <div className="max-w-screen-2xl mx-auto">
            <form onSubmit={searchCurrentIdea}>
              <div className="flex items-center bg-gray-50 border-2 border-gray-200 rounded-xl focus-within:border-orange-400 transition-colors overflow-hidden">
                <span className="ai-star material-icons text-orange-500 ml-2 sm:ml-3 text-lg sm:text-xl flex-shrink-0" aria-hidden="true">
                  auto_awesome
                </span>
                <input
                  type="text"
                  readOnly
                  inputMode="none"
                  onClick={openForTyping}
                  placeholder={searchIdeaPlaceholder(idea, compact)}
                  aria-label="Ouvrir la recherche"
                  className="flex-1 bg-transparent px-2 sm:px-3 py-2.5 text-xs sm:text-sm text-gray-800 placeholder-gray-500 placeholder:truncate outline-none min-w-0 cursor-pointer"
                />
                {/* Recherche par PHOTO : l'IA reconnaît l'objet sur la photo, puis
                    cherche des produits RÉELS du catalogue. */}
                <AiPhotoSearchButton className="p-2 flex-shrink-0 rounded-lg text-gray-500 hover:text-orange-500 hover:bg-white transition-colors" />
                {/* État de l'IA : un point MINUSCULE (vert = prêt). Le détail est
                    dans l'infobulle — la barre n'a pas besoin d'un texte. */}
                <span className="flex items-center px-1.5 sm:px-2 flex-shrink-0">
                  <AiStatusDot status={aiStatus} task="search" />
                </span>
                <button type="submit" className="bg-orange-500 hover:bg-orange-600 text-white px-4 sm:px-5 py-2.5 text-sm font-semibold transition-colors flex-shrink-0 flex items-center gap-1">
                  <span className="material-icons text-base sm:hidden">search</span>
                  <span className="hidden sm:inline">Rechercher</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      </header>

      {/* ══ DRAWER MOBILE ══ */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" aria-modal="true" role="dialog">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setDrawerOpen(false)} />
          <aside className="absolute left-0 top-0 bottom-0 w-72 bg-white shadow-2xl overflow-y-auto flex flex-col">

            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <span className="text-xl font-extrabold">
                <span className="text-orange-500">IB</span><span className="text-gray-800">Xpress</span>
              </span>
              <button onClick={() => setDrawerOpen(false)} className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 transition-colors">
                <span className="material-icons">close</span>
              </button>
            </div>

            {user ? (
              <div className="mx-4 my-3 rounded-2xl bg-gradient-to-br from-orange-50 to-orange-100 p-4 flex items-center gap-3">
                <div className="w-12 h-12 rounded-full bg-gradient-to-br from-orange-400 to-orange-600 flex items-center justify-center text-white text-lg font-bold shadow-md flex-shrink-0">
                  {initials}
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-gray-900 truncate">{displayName || "Utilisateur"}</p>
                  <p className="text-xs text-gray-500 truncate mt-0.5">{user.email}</p>
                  <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-orange-200 text-orange-800">
                    {user.role === "seller" ? "Vendeur" : user.role === "admin" ? "Admin" : "Acheteur"}
                  </span>
                </div>
              </div>
            ) : (
              <div className="px-4 py-3 border-b border-gray-100 flex gap-2">
                <Link href="/login" onClick={() => setDrawerOpen(false)} className="flex-1 px-3 py-2 rounded-full text-center text-sm font-semibold text-orange-500 border border-orange-300 hover:bg-orange-50 transition-colors">
                  Connexion
                </Link>
                <Link href="/register" onClick={() => setDrawerOpen(false)} className="flex-1 px-3 py-2 rounded-full text-center text-sm font-semibold text-white bg-orange-500 hover:bg-orange-600 transition-colors">
                  Inscription
                </Link>
              </div>
            )}

            {/* MÊME navigation que la colonne de gauche du bureau : une seule
                liste de liens pour tout le site (tiroir = variante « drawer »). */}
            <Sidebar variant="drawer" onNavigate={() => setDrawerOpen(false)} />
          </aside>
        </div>
      )}

      {/* ══ BOTTOM NAVIGATION MOBILE ══ */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 lg:hidden bg-white border-t border-gray-200 shadow-[0_-4px_20px_rgba(0,0,0,0.08)]">
        <div className="flex items-stretch" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
          {BOTTOM_NAV.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                /* Pas de préchargement : la barre se re-rend en continu (idée de
                   recherche), ce qui relançait des rendus de page inutiles. */
                prefetch={false}
                className={`flex-1 flex flex-col items-center justify-center py-2.5 gap-0.5 relative transition-colors ${active ? "text-orange-500" : "text-gray-500"}`}
              >
                {active && <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 bg-orange-500 rounded-b-full" />}
                <span className="relative">
                  <span className={`material-icons text-[22px] ${active ? "text-orange-500" : "text-gray-500"}`}>{item.icon}</span>
                  {item.isCart && cartCount > 0 && (
                    <span className="absolute -top-1 -right-2 bg-red-500 text-white text-[9px] font-bold rounded-full min-w-[15px] h-[15px] flex items-center justify-center px-0.5 leading-none">
                      {cartCount > 99 ? "99+" : cartCount}
                    </span>
                  )}
                </span>
                <span className={`text-[10px] font-medium leading-tight ${active ? "text-orange-500" : "text-gray-500"}`}>
                  {item.label}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Fenêtre de recherche : ouverte par la barre (vierge) ou par « Rechercher »
          (l'idée affichée devient la demande), ou par le bouton photo. */}
      <AiSearchOverlay
        open={searchOpen}
        initialQuery={searchSeed}
        onClose={() => setSearchOpen(false)}
      />
    </>
  );
}
