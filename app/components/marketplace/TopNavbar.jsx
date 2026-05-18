"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "../../lib/AuthContext";

const NAV_LINKS = [
  { href: "/dashboard", icon: "home", label: "Accueil" },
  { href: "/my-orders", icon: "local_shipping", label: "Mes commandes" },
  { href: "/dashboard/vendors", icon: "storefront", label: "Vendeurs" },
  { href: "/seller-space", icon: "sell", label: "Vendre" },
  { href: "/profile", icon: "manage_accounts", label: "Mon compte" },
];

export default function TopNavbar() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, logout } = useAuth() || {};
  const [query, setQuery] = useState("");
  const [cartCount, setCartCount] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);

  const initials = user
    ? (user.displayName || user.full_name || user.email || "U")
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0].toUpperCase())
        .join("")
    : null;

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

  const handleSearch = (e) => {
    e.preventDefault();
    if (query.trim()) router.push(`/dashboard?q=${encodeURIComponent(query.trim())}`);
  };

  return (
    <>
      <header className="bg-white fixed top-0 left-0 right-0 z-40 shadow-sm">
        {/* ── Main row ── */}
        <div className="max-w-screen-2xl mx-auto px-3 sm:px-4 lg:px-6">
          <div className="flex items-center gap-3 h-16">
            <button onClick={() => setMobileOpen(true)} className="lg:hidden p-2 rounded-xl text-gray-500 hover:bg-gray-100 flex-shrink-0 transition-colors" aria-label="Open navigation">
              <span aria-hidden="true" className="material-icons text-2xl">menu</span>
            </button>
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
