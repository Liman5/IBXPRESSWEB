import React, { useState, useEffect } from "react";
import Navbar from "../components/Navbar";
import { useTranslation } from 'react-i18next';
import { Link } from "react-router-dom";
import { useCart } from "../context/CartContext";
import CategoryMenu from "../components/CategoryMenu";
import ProductList from "../components/ProductList";
import ProductBanner from "../components/ProductBanner";
import GoogleAdsBanner from "../components/GoogleAdsBanner";
import { getProducts } from "../services/fetchProducts";
// import ProductCompare from "../components/ProductCompare";



import { useEffect as useEffectReact, useState as useStateReact } from 'react';

export default function Home({ preferences }) {
  const [showComparePop, setShowComparePop] = useState(false);
  // Tous les hooks doivent être au top du composant !
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const [showNavSearch, setShowNavSearch] = useState(false);
  const [category, setCategory] = useState("Tous");
  const [compare, setCompare] = useState(() => {
    const stored = localStorage.getItem("compare_products");
    return stored ? JSON.parse(stored) : [];
  });
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const { items, addToCart, removeItem, updateQty } = useCart();

  // Affiche le bouton pop-up comparer si au moins 2 produits sont sélectionnés
  useEffect(() => {
    setShowComparePop(compare.length >= 2);
  }, [compare]);

  // Affiche la SearchBar dans la Navbar si on scrolle >120px
  useEffect(() => {
    const handleScroll = () => {
      setShowNavSearch(window.scrollY > 120);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Synchronise la recherche avec le paramètre d'URL ?q=...
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get('q') || "";
    setSearch(q);
  }, [window.location.search]);

  useEffect(() => {
    setLoading(true);
    getProducts().then(data => {
      setProducts(data);
      setLoading(false);
    });
  }, []);

  // Filtrage simple sur les produits formatés
  const filtered = products.filter(p => {
    if (!p || typeof p.title !== 'string') return false;
    return (category === "Tous" || p.category === category) && p.title.toLowerCase().includes(search.toLowerCase());
  });

  // Ajoute ou retire un produit de la liste de comparaison et synchronise avec localStorage
  const handleCompare = (product) => {
    setCompare((prev) => {
      let updated;
      if (prev.some(p => p.id === product.id)) {
        updated = prev.filter(p => p.id !== product.id);
      } else {
        updated = prev.length < 4 ? [...prev, product] : prev; // max 4 produits
      }
      localStorage.setItem("compare_products", JSON.stringify(updated.map(p => p.id ? p : product)));
      return updated;
    });
  };

  // Ajoute ou retire un produit du panier via le contexte
  const handleCart = (product) => {
    const exists = items.some(it => it.productId === product.id);
    if (exists) {
      removeItem(product.id);
    } else {
      addToCart(product);
    }
  };

  // Ajout d'un profil utilisateur fictif pour la démo
  const userProfile = {
    name: 'Mon Nom',
    avatar: 'https://ui-avatars.com/api/?name=Mon+Nom&background=orange&color=fff',
  };
  const handleEditProfile = () => {
    // Action d'édition du profil (ouvrir modal, etc.)
    alert('Édition du profil');
  };

  return (
    <>
      {/* Bouton pop-up rond 'Comparer maintenant' */}
      {showComparePop && (
        <Link to="/compare" className="fixed bottom-8 right-8 z-50 bg-blue-600 text-white rounded-full shadow-lg flex items-center justify-center px-6 py-4 text-lg font-bold hover:bg-blue-700 transition animate-bounce" style={{ minWidth: 64, minHeight: 64 }}>
          <span className="material-icons text-2xl mr-2">compare</span>
          Comparer maintenant
          <span className="ml-2 bg-white text-blue-600 rounded-full px-2 py-1 text-base font-bold shadow">{compare.length}</span>
        </Link>
      )}
      {/* Passe la recherche et le contrôle à la Navbar */}
      <Navbar
        search={search}
        setSearch={setSearch}
        showSearchBar={showNavSearch}
        userProfile={userProfile}
        onEditProfile={handleEditProfile}
      />
      <div className="w-full flex items-center mt-2 mb-2 px-2 gap-2">
        <Link to="/blog" className="inline-flex items-center gap-2 bg-orange-500 text-white px-4 py-2 rounded font-bold shadow hover:bg-orange-600 transition">
          <span className="material-icons">article</span>
          Blog
        </Link>
        <Link to="/compare" className="inline-flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded font-bold shadow hover:bg-blue-700 transition">
          <span className="material-icons">compare</span>
          {t('Compare')} ({compare.length})
        </Link>
      </div>
      {/* Bannière Google Ads, non intrusive */}
      <GoogleAdsBanner />
      <div className="bg-white dark:bg-gray-900 min-h-screen text-gray-900 dark:text-gray-100 max-w-7xl mx-auto px-2">
        <h2 className="text-2xl font-bold my-4 text-center">{t('Find and compare the best products on IBXpress')}</h2>
        {/* Bannière produits en promotion */}
        <ProductBanner products={products} />
        <div className="flex justify-end mb-2">
          {/* Bouton Compare déplacé en haut */}
          <Link to="/blog" className="inline-flex items-center gap-2 bg-orange-500 text-white px-4 py-2 rounded font-bold shadow hover:bg-orange-600 transition ml-2">
            <span className="material-icons">article</span>
            Blog
          </Link>
        </div>
        {loading ? <div>{t('Loading...')}</div> : (
          <ProductList
            products={filtered}
            onCompare={handleCompare}
            compareList={compare}
            onFavorite={handleCart}
            favoriteList={items}
            preferences={preferences}
          />
        )}
        {/* <ProductCompare products={compare.length ? compare : filtered.slice(0,2)} /> */}
      </div>
    </>
  );
}

