import { auth } from "../firebase";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useState, useEffect } from "react";
import { useTranslation } from 'react-i18next';

export default function BottomNavbar({ categories }) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [cartCount, setCartCount] = useState(0);

  useEffect(() => {
    const updateCart = () => {
      const cart = JSON.parse(localStorage.getItem('ibx_cart') || '[]');
      // Compte la quantité totale d’articles (somme des qty)
      setCartCount(cart.reduce((sum, it) => sum + (it.qty || 1), 0));
    };
    updateCart();
    window.addEventListener('storage', updateCart);
    window.addEventListener('cart-updated', updateCart);
    return () => {
      window.removeEventListener('storage', updateCart);
      window.removeEventListener('cart-updated', updateCart);
    };
  }, []);

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged(setUser);
    return () => unsubscribe();
  }, []);

  // Fermer le drawer lors d'un changement de route
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  return (
    <>
      {/* Drawer latéral gauche */}
      <div className={`fixed inset-0 z-50 transition-all duration-300 ${drawerOpen ? 'visible' : 'invisible pointer-events-none'}`} aria-hidden={!drawerOpen}>
        {/* Overlay */}
        <div className={`absolute inset-0 bg-black bg-opacity-30 transition-opacity duration-300 ${drawerOpen ? 'opacity-100' : 'opacity-0'}`} onClick={() => setDrawerOpen(false)}></div>
        {/* Drawer */}
        <aside className={`fixed top-0 left-0 h-full w-64 bg-white dark:bg-gray-900 shadow-lg transform transition-transform duration-300 ${drawerOpen ? 'translate-x-0' : '-translate-x-full'}`} style={{zIndex: 60}}>
          <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700">
            <span className="font-bold text-lg text-orange-600">{t('Categories')}</span>
            <button onClick={() => setDrawerOpen(false)} className="text-gray-500 hover:text-orange-600 text-2xl leading-none">&times;</button>
          </div>
          <nav className="flex flex-col gap-2 p-4">
            {categories && categories.map(cat => (
              <button
                key={cat}
                onClick={() => { setDrawerOpen(false); navigate(`/category/${cat}`); }}
                className="text-left px-3 py-2 rounded hover:bg-orange-100 dark:hover:bg-gray-800 text-gray-800 dark:text-gray-200 text-base"
              >
                {cat}
              </button>
            ))}
          </nav>
        </aside>
      </div>
      {/* Barre de navigation en bas */}
      <nav className="fixed bottom-0 left-0 right-0 bg-white dark:bg-gray-900 border-t border-gray-200 dark:border-gray-700 flex justify-around items-center py-2 z-50 shadow-lg">
        <Link to="/" className={`flex flex-col items-center text-xs ${location.pathname === "/" ? "text-blue-600" : "text-gray-600 dark:text-gray-300"}`}>
          <span className="material-icons">home</span>
          {t('Home')}
        </Link>
        <button
          className="flex flex-col items-center text-xs text-gray-600 dark:text-gray-300 focus:outline-none"
          onClick={() => setDrawerOpen(true)}
        >
          <span className="material-icons">category</span>
          {t('Categories')}
        </button>
        <Link to="/cart" className={`flex flex-col items-center text-xs ${location.pathname === "/cart" ? "text-blue-600" : "text-gray-600 dark:text-gray-300"} relative`}>
          <span className="material-icons">add_shopping_cart</span>
          {t('Add to cart')}
          {cartCount > 0 && (
            <span className="absolute -top-1 right-2 bg-red-500 text-white text-[10px] rounded-full px-1.5 py-0.5 font-bold">{cartCount}</span>
          )}
        </Link>
        <Link to="/profile" className={`flex flex-col items-center text-xs ${location.pathname === "/profile" ? "text-blue-600" : "text-gray-600 dark:text-gray-300"}`}>
          <span className="material-icons">person</span>
          {t('Profile')}
        </Link>
      </nav>
    </>
  );
}
