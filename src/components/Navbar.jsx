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
            <Link to="/register" className="flex flex-col items-center group" title={t('Create Account')}>
              <span className="bg-gradient-to-r from-orange-400 to-pink-500 text-white font-bold w-8 h-8 flex items-center justify-center rounded-full shadow group-hover:scale-105 group-hover:from-orange-500 group-hover:to-pink-600 transition-all duration-200 border-2 border-white">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4">
                  <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
                </svg>
              </span>
              <span className="text-xs sm:text-sm text-pink-700 font-bold mt-1 leading-tight group-hover:text-orange-600 transition-all duration-200 drop-shadow">{t('Create Account')}</span>
            </Link>
          ) : (
            <button onClick={() => setShowLogoutConfirm(true)} className="bg-green-500 text-white font-bold w-8 h-8 flex items-center justify-center rounded-full shadow hover:bg-green-600 transition" title={t('Logout')}>
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M18 12H9m0 0l3-3m-3 3l3 3" />
              </svg>
            </button>
          )}
        </div>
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
