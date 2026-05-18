"use client";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "../../lib/AuthContext";

const BOTTOM_NAV = [
  { href: "/dashboard", icon: "home", label: "Accueil" },
  { href: "/my-orders", icon: "local_shipping", label: "Commandes" },
  { href: "/cart", icon: "shopping_cart", label: "Panier", isCart: true },
  { href: "/seller-space", icon: "sell", label: "Vendre" },
  { href: "/profile", icon: "person", label: "Profil" },
];

const DRAWER_NAV = [
  { href: "/dashboard", icon: "home", label: "Accueil" },
  { href: "/my-orders", icon: "local_shipping", label: "Mes commandes" },
  { href: "/dashboard/vendors", icon: "storefront", label: "Vendeurs" },
  { href: "/seller-space", icon: "sell", label: "Vendre sur IBX" },
  { href: "/recommended", icon: "thumb_up", label: "Recommandés" },
];

const PROFILE_LINKS = [
  { href: "/profile", icon: "manage_accounts", label: "Mon profil" },
  { href: "/my-orders", icon: "local_shipping", label: "Mes commandes" },
  { href: "/addresses", icon: "location_on", label: "Mes adresses" },
  { href: "/my-shop", icon: "storefront", label: "Ma boutique" },
];

export default function TopNavbar() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, logout } = useAuth() || {};

  const [query, setQuery] = useState("");
  const [cartCount, setCartCount] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const profileRef = useRef(null);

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

  const handleSearch = (e) => {
    e.preventDefault();
    if (query.trim()) router.push(`/dashboard?q=${encodeURIComponent(query.trim())}`);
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

              {/* Panier */}
              <Link href="/cart" className="relative p-2 rounded-xl hover:bg-gray-100 transition-colors group" aria-label={`Panier, ${cartCount} articles`}>
                <span className="material-icons text-2xl text-gray-600 group-hover:text-orange-500 transition-colors">shopping_cart</span>
                {cartCount > 0 && (
                  <span className="absolute top-0.5 right-0.5 bg-red-500 text-white text-[10px] font-bold rounded-full min-w-[18px] h-[18px] flex items-center justify-center px-0.5 leading-none">
                    {cartCount > 99 ? "99+" : cartCount}
                  </span>
                )}
              </Link>

              {/* Notifications */}
              <button className="relative p-2 rounded-xl hover:bg-gray-100 transition-colors group" aria-label="Notifications">
                <span className="material-icons text-2xl text-gray-600 group-hover:text-orange-500 transition-colors">notifications</span>
                <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-red-500 rounded-full border-2 border-white" />
              </button>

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
                        {PROFILE_LINKS.map((l) => (
                          <Link
                            key={l.href}
                            href={l.href}
                            onClick={() => setProfileOpen(false)}
                            className="flex items-center gap-3 px-4 py-2.5 text-sm text-gray-700 hover:bg-orange-50 hover:text-orange-600 transition-colors"
                          >
                            <span className="material-icons text-[18px] text-gray-400">{l.icon}</span>
                            {l.label}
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

        {/* Barre de recherche */}
        <div className="border-t border-gray-100 px-3 sm:px-4 lg:px-6 py-2 bg-white">
          <div className="max-w-screen-2xl mx-auto">
            <form onSubmit={handleSearch}>
              <div className="flex items-center bg-gray-50 border-2 border-gray-200 rounded-xl focus-within:border-orange-400 transition-colors overflow-hidden">
                <span className="material-icons text-gray-400 ml-3 text-xl flex-shrink-0">search</span>
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Rechercher des produits, marques, vendeurs…"
                  className="flex-1 bg-transparent px-3 py-2.5 text-sm text-gray-800 placeholder-gray-400 outline-none min-w-0"
                />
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

            <nav className="px-3 py-2 flex-1">
              <p className="px-3 mb-2 text-[10px] font-bold text-gray-400 uppercase tracking-widest">Navigation</p>
              <ul className="space-y-0.5">
                {DRAWER_NAV.map((l) => {
                  const active = isActive(l.href);
                  return (
                    <li key={l.href}>
                      <Link href={l.href} onClick={() => setDrawerOpen(false)}
                        className={`flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-colors ${active ? "bg-orange-500 text-white" : "text-gray-700 hover:bg-orange-50 hover:text-orange-600"}`}>
                        <span className={`material-icons text-xl ${active ? "text-white" : "text-gray-400"}`}>{l.icon}</span>
                        {l.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>

              {user && (
                <>
                  <p className="px-3 mt-5 mb-2 text-[10px] font-bold text-gray-400 uppercase tracking-widest">Mon compte</p>
                  <ul className="space-y-0.5">
                    {PROFILE_LINKS.map((l) => {
                      const active = isActive(l.href);
                      return (
                        <li key={l.href}>
                          <Link href={l.href} onClick={() => setDrawerOpen(false)}
                            className={`flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-colors ${active ? "bg-orange-500 text-white" : "text-gray-700 hover:bg-orange-50 hover:text-orange-600"}`}>
                            <span className={`material-icons text-xl ${active ? "text-white" : "text-gray-400"}`}>{l.icon}</span>
                            {l.label}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </nav>

            {user && (
              <div className="px-4 py-3 border-t border-gray-100">
                <button onClick={handleLogout} className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium text-red-500 hover:bg-red-50 transition-colors">
                  <span className="material-icons text-xl">logout</span>
                  Déconnexion
                </button>
              </div>
            )}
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
    </>
  );
}
            <Link href="/dashboard" className="flex-shrink-0 flex items-center gap-1 select-none">
              <span className="text-xl sm:text-2xl font-extrabold tracking-tight leading-none">
                <span className="text-orange-500">IB</span><span className="text-gray-800">Xpress</span>
              </span>
            </Link>
            <div className="flex items-center gap-0.5 flex-shrink-0 ml-auto">
              <Link href="/cart" className="relative p-2 rounded-xl hover:bg-gray-100 transition-colors group" aria-label={`Panier, ${cartCount} articles`}>
                <span aria-hidden="true" className="material-icons text-2xl text-gray-600 group-hover:text-orange-500 transition-colors">shopping_cart</span>
                {cartCount > 0 && (
                  <span className="absolute top-0.5 right-0.5 bg-red-500 text-white text-[10px] font-bold rounded-full min-w-[18px] h-[18px] flex items-center justify-center px-0.5 leading-none">
                    {cartCount > 99 ? "99+" : cartCount}
                  </span>
                )}
              </Link>
              <button className="relative p-2 rounded-xl hover:bg-gray-100 transition-colors group" aria-label="Notifications">
                <span aria-hidden="true" className="material-icons text-2xl text-gray-600 group-hover:text-orange-500 transition-colors">notifications</span>
                <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-red-500 rounded-full border-2 border-white" />
              </button>

              {/* Auth zone */}
              {user ? (
                <div className="hidden sm:flex items-center gap-1">
                  <Link href="/profile" className="p-1.5 rounded-xl hover:bg-gray-100 transition-colors" aria-label="Mon profil">
                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-orange-400 to-orange-600 flex items-center justify-center text-white text-sm font-bold shadow-sm">
                      {initials}
                    </div>
                  </Link>
                  <button
                    onClick={() => logout?.()}
                    className="p-2 rounded-xl hover:bg-red-50 transition-colors group"
                    aria-label="Déconnexion"
                    title="Déconnexion"
                  >
                    <span aria-hidden="true" className="material-icons text-xl text-gray-400 group-hover:text-red-500 transition-colors">logout</span>
                  </button>
                </div>
              ) : (
                <div className="hidden sm:flex items-center gap-1.5">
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

        {/* ── Search row – always visible on all screens ── */}
        <div className="border-t border-gray-100 px-3 sm:px-4 lg:px-6 py-2 bg-white">
          <div className="max-w-screen-2xl mx-auto">
            <form onSubmit={handleSearch}>
              <div className="flex items-center bg-gray-50 border-2 border-gray-200 rounded-xl focus-within:border-orange-400 transition-colors overflow-hidden">
                <span aria-hidden="true" className="material-icons text-gray-400 ml-3 text-xl flex-shrink-0">search</span>
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Rechercher des produits, marques, vendeurs…"
                  className="flex-1 bg-transparent px-3 py-2.5 text-sm text-gray-800 placeholder-gray-400 outline-none min-w-0"
                />
                <button type="submit" className="bg-orange-500 hover:bg-orange-600 text-white px-4 sm:px-5 py-2.5 text-sm font-semibold transition-colors flex-shrink-0 flex items-center gap-1">
                  <span aria-hidden="true" className="material-icons text-base sm:hidden">search</span>
                  <span className="hidden sm:inline">Rechercher</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      </header>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" aria-modal="true" role="dialog">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="absolute left-0 top-0 bottom-0 w-72 bg-white shadow-2xl overflow-y-auto flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <span className="text-xl font-extrabold"><span className="text-orange-500">IB</span><span className="text-gray-800">Xpress</span></span>
              <button onClick={() => setMobileOpen(false)} className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 transition-colors">
                <span aria-hidden="true" className="material-icons">close</span>
              </button>
            </div>

            {/* User info strip */}
            {user ? (
              <div className="px-5 py-3 bg-orange-50 border-b border-orange-100 flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-gradient-to-br from-orange-400 to-orange-600 flex items-center justify-center text-white text-sm font-bold shadow-sm flex-shrink-0">
                  {initials}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-gray-800 truncate">{user.displayName || user.full_name || "Utilisateur"}</p>
                  <p className="text-xs text-gray-500 truncate">{user.email}</p>
                </div>
              </div>
            ) : (
              <div className="px-4 py-3 border-b border-gray-100 flex gap-2">
                <Link href="/login" onClick={() => setMobileOpen(false)} className="flex-1 px-3 py-2 rounded-full text-center text-sm font-semibold text-orange-500 border border-orange-300 hover:bg-orange-50 transition-colors">
                  Connexion
                </Link>
                <Link href="/register" onClick={() => setMobileOpen(false)} className="flex-1 px-3 py-2 rounded-full text-center text-sm font-semibold text-white bg-orange-500 hover:bg-orange-600 transition-colors">
                  Inscription
                </Link>
              </div>
            )}

            <nav className="px-3 py-4 flex-1">
              <ul className="space-y-1">
                {NAV_LINKS.map((l) => {
                  const active = l.href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(l.href);
                  return (
                    <li key={l.href}>
                      <Link href={l.href} onClick={() => setMobileOpen(false)}
                        className={`flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-colors ${active ? "bg-orange-500 text-white" : "text-gray-700 hover:bg-orange-50 hover:text-orange-600"}`}>
                        <span aria-hidden="true" className={`material-icons text-xl ${active ? "text-white" : "text-gray-400"}`}>{l.icon}</span>
                        {l.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>

            {user && (
              <div className="px-4 py-3 border-t border-gray-100">
                <button
                  onClick={() => { logout?.(); setMobileOpen(false); }}
                  className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium text-red-500 hover:bg-red-50 transition-colors"
                >
                  <span aria-hidden="true" className="material-icons text-xl">logout</span>
                  Déconnexion
                </button>
              </div>
            )}
          </aside>
        </div>
      )}
    </>
  );
}
