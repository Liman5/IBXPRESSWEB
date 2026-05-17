"use client";
import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "../../lib/AuthContext";

export default function AppNavbar() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, logout } = useAuth() || {};
  const [cartCount, setCartCount] = useState(0);
  const [search, setSearch] = useState("");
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

  function handleSearch(e) {
    e.preventDefault();
    if (search.trim()) router.push(`/dashboard?q=${encodeURIComponent(search.trim())}`);
  }

  const navLinks = [
    { href: "/dashboard", label: "Marketplace" },
    { href: "/blog", label: "Blog" },
    { href: "/about", label: "À propos" },
    { href: "/contact", label: "Contact" },
  ];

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

        {/* Search bar (desktop) */}
        <form onSubmit={handleSearch} className="flex-1 max-w-xl hidden md:flex items-center">
          <div className="relative w-full">
            <span className="material-icons absolute left-3 top-2.5 text-gray-400 text-lg" aria-hidden="true">search</span>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher des produits, vendeurs..."
              className="w-full pl-10 pr-4 py-2 rounded-full border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm bg-gray-50"
            />
          </div>
        </form>

        {/* Nav links (desktop) */}
        <nav className="hidden lg:flex items-center gap-1">
          {navLinks.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                pathname === l.href ? "text-orange-500 bg-orange-50" : "text-gray-600 hover:text-orange-500 hover:bg-orange-50"
              }`}
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2 ml-auto">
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
                href="/addresses"
                title="Mes adresses"
                className="p-2 rounded-xl hover:bg-orange-50 transition-colors"
              >
                <span className="material-icons text-gray-600 text-base" aria-hidden="true">location_on</span>
              </Link>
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

      {/* Mobile menu */}
      {menuOpen && (
        <div className="lg:hidden bg-white border-t border-gray-100 px-4 py-4 flex flex-col gap-2 shadow-md">
          <form onSubmit={handleSearch} className="mb-2">
            <div className="relative">
              <span className="material-icons absolute left-3 top-2.5 text-gray-400 text-lg" aria-hidden="true">search</span>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher..."
                className="w-full pl-10 pr-4 py-2 rounded-full border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm bg-gray-50"
              />
            </div>
          </form>
          {navLinks.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              onClick={() => setMenuOpen(false)}
              className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
                pathname === l.href ? "text-orange-500 bg-orange-50" : "text-gray-700 hover:bg-gray-50"
              }`}
            >
              {l.label}
            </Link>
          ))}
          <div className="border-t border-gray-100 pt-3 flex flex-col gap-2">
            {user ? (
              <>
                <Link href="/profile" onClick={() => setMenuOpen(false)} className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-50">
                  <span className="material-icons text-base" aria-hidden="true">person</span>
                  Mon profil
                </Link>
                <button onClick={() => { logout?.(); setMenuOpen(false); }} className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium text-red-500 hover:bg-red-50">
                  <span className="material-icons text-base" aria-hidden="true">logout</span>
                  Déconnexion
                </button>
              </>
            ) : (
              <>
                <Link href="/login" onClick={() => setMenuOpen(false)} className="px-4 py-2 rounded-full text-center text-sm font-semibold text-orange-500 border border-orange-300">
                  Connexion
                </Link>
                <Link href="/register" onClick={() => setMenuOpen(false)} className="px-4 py-2 rounded-full text-center text-sm font-semibold text-white bg-orange-500">
                  Inscription
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
