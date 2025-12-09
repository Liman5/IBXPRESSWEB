import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { auth } from "../firebase";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { useTranslation } from 'react-i18next';

export default function Navbar({ title = 'IBXpress', icon, variant = 'default', search, setSearch, showSearchBar, position }) {
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const { t } = useTranslation();
  const [user, setUser] = useState(null);
  const [products, setProducts] = useState([]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
    });
    return () => unsubscribe();
  }, []);

  // Fetch products for banner only on Home
  useEffect(() => {
    const path = window.location.pathname;
    if (path === "/") {
      fetch("https://fakestoreapi.com/products?limit=8")
        .then(res => res.json())
        .then(data => setProducts(data))
        .catch(() => setProducts([]));
    }
  }, []);

  const handleLogout = async () => {
    try {
      await signOut(auth);
      setUser(null);
    } catch (error) {
      console.error("Logout error:", error);
    }
    setShowLogoutConfirm(false);
  };

  // Choix du style selon la page
  let navClass = "bg-orange-500";
  if (variant === "about") navClass = "bg-blue-500";
  if (variant === "contact") navClass = "bg-green-500";
  if (variant === "cart") navClass = "bg-pink-500";

  const path = window.location.pathname;
  const isHome = path === "/";

  return (
    <>
      <nav className={`${navClass} shadow flex flex-col items-center justify-center px-4 text-xs sm:text-sm md:text-base py-4 fixed top-0 left-0 w-full z-20 min-h-[72px] bg-opacity-95 transition-all duration-300`}>
        <div className={`w-full flex items-center mb-2 gap-2 ${position === 'left' ? 'justify-start' : 'justify-center'}`}>
          <Link to="/" className="flex items-center gap-0">
            {icon && <span className="material-icons text-3xl text-orange-500 mr-2">{icon}</span>}
            <span className="text-3xl font-extrabold tracking-wide" style={{ letterSpacing: '2px' }}>
              <span className="text-white" style={{
                textShadow: '0 0 8px #fff, 0 0 16px #ffb700, 0 0 24px #fff'
              }}>IB</span>
              <span className="text-[#8B4513]" style={{
                textShadow: '0 0 2px #8B4513',
                filter: 'none'
              }}>Xpress</span>
            </span>
          </Link>
        </div>
        {showSearchBar && (
          <div className="w-full flex justify-center mb-2">
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={t('Search products...')}
              className="w-full max-w-md px-4 py-2 rounded-lg border border-orange-300 focus:outline-none focus:ring-2 focus:ring-orange-500 text-base shadow"
            />
          </div>
        )}
        <div className="flex flex-row items-center gap-2 absolute right-4 top-6">
          {!user ? (
            <Link to="/register" className="flex items-center group" title={t('Create Account')}>
              <span className="text-sm sm:text-base text-white font-bold px-3 py-1 rounded-md hover:bg-white hover:bg-opacity-10 transition-all duration-200">{t('Create Account')}</span>
            </Link>
          ) : (
            <button onClick={() => setShowLogoutConfirm(true)} className="bg-green-500 text-white font-bold w-8 h-8 flex items-center justify-center rounded-full shadow hover:bg-green-600 transition" title={t('Logout')}>
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M18 12H9m0 0l3-3m-3 3l3 3" />
              </svg>
            </button>
          )}
        </div>
        {/* Panel de liens horizontaux (visible sur la page d'accueil) */}
        {isHome && (
          <div className="w-full mt-1">
            <div className="max-w-7xl mx-auto px-2">
              <div className="w-full overflow-x-auto no-scrollbar py-1">
                <div className="flex items-center gap-2">
                  <Link to="/global-products" className="flex-shrink-0 px-3 py-1 text-sm bg-gradient-to-r from-yellow-400 to-pink-500 text-black font-bold rounded-full shadow-md hover:scale-102 transform transition" title="Produits Mondiaux">Produits Mondiaux</Link>
                  <Link to="/" className="hidden sm:inline-flex flex-shrink-0 px-2 py-1 text-sm bg-white/10 text-white rounded-md font-medium hover:bg-white/20 transition">Top Electronique</Link>
                  <Link to="/" className="hidden sm:inline-flex flex-shrink-0 px-2 py-1 text-sm bg-white/10 text-white rounded-md font-medium hover:bg-white/20 transition">Top Mode</Link>
                  <Link to="/" className="hidden sm:inline-flex flex-shrink-0 px-2 py-1 text-sm bg-white/10 text-white rounded-md font-medium hover:bg-white/20 transition">Top Maison</Link>
                </div>
              </div>
            </div>
          </div>
        )}
        {/* Personnalisation pour les autres pages */}
        {/* Texte 'Navigation personnalisée' retiré */}
      </nav>
      {/* Pop-up confirmation déconnexion */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-lg p-6 flex flex-col items-center gap-4 min-w-[300px]">
            <span className="material-icons text-red-500 text-4xl">logout</span>
            <div className="text-lg font-bold text-gray-800">Confirmer la déconnexion ?</div>
            <div className="flex gap-4 mt-2">
              <button onClick={handleLogout} className="bg-red-500 text-white px-4 py-2 rounded font-bold hover:bg-red-600 transition">Se déconnecter</button>
              <button onClick={() => setShowLogoutConfirm(false)} className="bg-gray-200 text-gray-700 px-4 py-2 rounded font-bold hover:bg-gray-300 transition">Annuler</button>
            </div>
          </div>
        </div>
      )}
      {/* Ajoute un espace sous la navbar fixe pour éviter que le contenu soit caché */}
      <div style={{ height: '80px' }}></div>
  </>
  );
}
