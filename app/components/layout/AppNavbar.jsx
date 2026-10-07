"use client";
import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "../../lib/AuthContext";
import { useChatUnread } from "../../lib/chat/useChat";
import { AiStatusDot, useAiStatus } from "../ai/AiStatusPill";
import AiPhotoSearchButton from "../ai/AiPhotoSearchDialog";
import AiSearchOverlay from "../ai/AiSearchOverlay";
import Sidebar from "../marketplace/Sidebar";
import {
  useRotatingSearchIdea,
  useCompactScreen,
  searchIdeaPlaceholder,
} from "../ai/useRotatingSearchIdea";

export default function AppNavbar() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, logout } = useAuth() || {};
  // Pastille « Messages » : compteur réel, acheteur comme vendeur.
  const unreadMessages = useChatUnread(Boolean(user));
  // État RÉEL de l'IA (prête / coupée / sans clé) : le badge de recherche l'affiche.
  const { status: aiStatus } = useAiStatus();
  const [cartCount, setCartCount] = useState(0);
  /** L'idée qui défile dans la barre de recherche : elle change une par une. */
  const idea = useRotatingSearchIdea();
  /** Écran étroit : le texte indicatif doit être court, sinon il est coupé. */
  const compact = useCompactScreen();
  /** Fenêtre de recherche : elle s'ouvre au clic sur la barre. */
  const [searchOpen, setSearchOpen] = useState(false);
  /** Demande transmise à la fenêtre : vide = la personne écrit la sienne. */
  const [searchSeed, setSearchSeed] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const refreshCart = useCallback(() => {
    try {
      const items = JSON.parse(localStorage.getItem("ibx_cart") || "[]");
      setCartCount(items.reduce((s, i) => s + (i.qty || 1), 0));
    } catch {}
  }, []);

  useEffect(() => {
    refreshCart();
    window.addEventListener("cart-updated", refreshCart);
    const onScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener("scroll", onScroll);
    return () => {
      window.removeEventListener("cart-updated", refreshCart);
      window.removeEventListener("scroll", onScroll);
    };
  }, [refreshCart]);

  /**
   * La fenêtre IBX AI s'ouvre sur la demande et MONTRE la recherche : étapes, puis
   * produits RÉELS du catalogue. Une phrase passe par l'IA ; des mots-clés restent
   * une recherche de catalogue (gratuite). Si rien ne correspond, on le dit — et on
   * propose d'autres produits au lieu d'une page vide.
   */
  /** Le bouton « Rechercher » lance l'idée affichée dans la barre. */
  function searchCurrentIdea(event) {
    event.preventDefault();
    setSearchSeed(idea);
    setSearchOpen(true);
  }

  /** Un clic sur la barre ouvre la fenêtre vierge : la personne écrit sa demande. */
  function openForTyping() {
    setSearchSeed("");
    setSearchOpen(true);
  }

  // Plus de liste `navLinks` : « Blog » est rendu directement dans le groupe des
  // actions (plus bas), pour que la barre ne contienne qu'UNE zone de liens.

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-200 ${
        scrolled ? "bg-white shadow-md" : "bg-white/95 backdrop-blur-sm border-b border-gray-100"
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 h-16 flex items-center gap-4">
        {/* Logo */}
        <Link href="/" className="flex items-center gap-1 shrink-0 font-extrabold text-xl text-orange-500">
          <span className="material-icons text-orange-500" aria-hidden="true">storefront</span>
          <span>IBX<span className="text-gray-900">press</span></span>
        </Link>

        {/* Search bar (desktop) : les idées défilent ICI, une par une. Un clic ouvre
            la fenêtre de recherche, où la personne écrit sa propre demande. */}
        {/* Pas de plafond de largeur (`max-w-*`) : la recherche occupe TOUT
            l'espace libre de la barre, ce qui supprime le vide au milieu. */}
        <form onSubmit={searchCurrentIdea} className="flex-1 min-w-0 hidden md:flex items-center">
          <div className="relative w-full">
            <span
              className="ai-star material-icons absolute left-3 top-2.5 text-orange-500 text-lg"
              aria-hidden="true"
            >
              auto_awesome
            </span>
            <input
              readOnly
              inputMode="none"
              onClick={openForTyping}
              placeholder={searchIdeaPlaceholder(idea, compact)}
              aria-label="Ouvrir la recherche"
              className="w-full pl-10 pr-4 py-2 rounded-full border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm bg-gray-50 placeholder:truncate cursor-pointer"
            />
          </div>
          {/* Recherche par PHOTO (IA) : l'objet est reconnu sur la photo, puis les
              produits sortent du CATALOGUE RÉEL. */}
          <AiPhotoSearchButton className="ml-1 shrink-0 p-2 rounded-full text-gray-500 hover:text-orange-500 hover:bg-orange-50 transition-colors" />
          {/* État de l'IA : un point minuscule (vert = prêt), détail dans l'infobulle. */}
          <span className="ml-2 shrink-0 flex items-center gap-1">
            <AiStatusDot status={aiStatus} task="search" />
          </span>
        </form>

        {/* Actions : « Blog » est le SEUL lien de section conservé dans la barre.
            Tout le reste (boutique, catégories, compte, portefeuille) vit dans la
            navigation de gauche, et « À propos » / « Contact » dans le pied de
            page de l'accueil : la barre ne répète plus rien. */}
        <div className="flex items-center gap-2 ml-auto">
          <Link
            href="/blog"
            className={`hidden sm:inline-flex px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              pathname === "/blog"
                ? "text-orange-500 bg-orange-50"
                : "text-gray-600 hover:text-orange-500 hover:bg-orange-50"
            }`}
          >
            Blog
          </Link>
          {/* Cart */}
          <Link href="/cart" className="relative p-2 rounded-xl hover:bg-orange-50 transition-colors">
            <span className="material-icons text-gray-700" aria-hidden="true">shopping_cart</span>
            {cartCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 w-5 h-5 bg-orange-500 text-white text-xs font-bold rounded-full flex items-center justify-center">
                {cartCount > 9 ? "9+" : cartCount}
              </span>
            )}
          </Link>

          {/* Auth */}
          {user ? (
            <div className="hidden md:flex items-center gap-2">
              <Link
                href="/messages"
                title="Messages"
                className="relative p-2 rounded-xl hover:bg-orange-50 transition-colors"
              >
                <span className="material-icons text-gray-600 text-base" aria-hidden="true">forum</span>
                {unreadMessages > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-orange-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                    {unreadMessages > 9 ? "9+" : unreadMessages}
                  </span>
                )}
              </Link>
              {/* « Mes adresses » et « Mon portefeuille » ont quitté l'en-tête :
                  ils vivent dans la colonne de gauche (et dans le tiroir sur
                  téléphone), comme le reste de la navigation. */}
              <Link
                href="/profile"
                className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-gray-100 hover:bg-orange-50 transition-colors text-sm font-medium text-gray-700"
              >
                <span className="material-icons text-base" aria-hidden="true">person</span>
                <span className="max-w-[80px] truncate">{user.displayName || user.email?.split("@")[0]}</span>
              </Link>
              <button
                onClick={() => logout?.()}
                className="px-3 py-1.5 rounded-xl text-sm font-medium text-red-500 hover:bg-red-50 transition-colors"
              >
                <span className="material-icons text-base align-middle" aria-hidden="true">logout</span>
              </button>
            </div>
          ) : (
            <div className="hidden md:flex items-center gap-2">
              <Link
                href="/login"
                className="px-4 py-1.5 rounded-full text-sm font-semibold text-orange-500 border border-orange-300 hover:bg-orange-50 transition-colors"
              >
                Connexion
              </Link>
              <Link
                href="/register"
                className="px-4 py-1.5 rounded-full text-sm font-semibold text-white bg-orange-500 hover:bg-orange-600 transition-colors"
              >
                Inscription
              </Link>
            </div>
          )}

          {/* Burger (mobile) */}
          <button
            className="lg:hidden p-2 rounded-xl hover:bg-gray-100 transition-colors"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Menu"
          >
            <span className="material-icons text-gray-700" aria-hidden="true">{menuOpen ? "close" : "menu"}</span>
          </button>
        </div>
      </div>

      {/* Menu mobile = TIROIR À GAUCHE, avec la MÊME navigation que le bureau.
          Une seule liste de liens pour tout le site : elles ne peuvent pas
          diverger, et l'acheteur retrouve toujours les mêmes repères. */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setMenuOpen(false)}
          />
          <aside className="absolute left-0 top-0 bottom-0 w-72 bg-white shadow-2xl flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 shrink-0">
              <span className="text-xl font-extrabold">
                <span className="text-orange-500">IB</span>
                <span className="text-gray-900">press</span>
              </span>
              <button
                onClick={() => setMenuOpen(false)}
                className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 transition-colors"
                aria-label="Fermer le menu"
              >
                <span className="material-icons">close</span>
              </button>
            </div>

            {/* Recherche : les idées défilent, un appui ouvre la fenêtre IBX AI. */}
            <form onSubmit={searchCurrentIdea} className="px-4 pt-4 pb-2 shrink-0">
              <div className="relative">
                <span
                  className="ai-star material-icons absolute left-3 top-2.5 text-orange-500 text-lg"
                  aria-hidden="true"
                >
                  auto_awesome
                </span>
                <input
                  readOnly
                  inputMode="none"
                  onClick={() => {
                    setMenuOpen(false);
                    openForTyping();
                  }}
                  placeholder={searchIdeaPlaceholder(idea, compact)}
                  aria-label="Ouvrir la recherche"
                  className="w-full pl-10 pr-4 py-2 rounded-full border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm bg-gray-50 placeholder:truncate cursor-pointer"
                />
              </div>
              <span className="mt-1.5 flex items-center gap-2">
                <AiStatusDot status={aiStatus} task="search" />
                <AiPhotoSearchButton className="p-1.5 rounded-full text-gray-500 hover:text-orange-500 hover:bg-orange-50 transition-colors" />
              </span>
            </form>

            <Sidebar variant="drawer" onNavigate={() => setMenuOpen(false)} />
          </aside>
        </div>
      )}

      {/* Fenêtre de recherche : ouverte par la barre (vierge) ou par « Rechercher »
          (l'idée affichée devient la demande), ou par le bouton photo. */}
      <AiSearchOverlay
        open={searchOpen}
        initialQuery={searchSeed}
        onClose={() => setSearchOpen(false)}
      />
    </header>
  );
}
