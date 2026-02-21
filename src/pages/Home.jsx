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
import GlobalProductsSection from "../components/GlobalProductsSection";
import OffersOfDay from "../components/OffersOfDay";
import FeaturedCategories from "../components/FeaturedCategories";
import RecommendedForYou from "../components/RecommendedForYou";
import SellerCenter from "../components/SellerCenter";
import PopularSellers from "../components/PopularSellers";
import BlogTeasers from "../components/BlogTeasers";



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
      {/* Section Blog, Compare et Produits Mondiaux juste en dessous du Navbar */}
      <div className="w-full bg-gradient-to-r from-gray-50 to-gray-100 dark:from-gray-800 dark:to-gray-900 border-b border-gray-200 dark:border-gray-700">
        <div className="max-w-7xl mx-auto px-2 py-2 flex items-center justify-start gap-3">
          <Link to="/blog" className="inline-flex items-center gap-1.5 bg-orange-500 text-white px-3 py-1.5 rounded text-sm font-semibold shadow hover:bg-orange-600 transition">
            <span className="material-icons text-base">article</span>
            Blog
          </Link>
          <Link to="/compare" className="inline-flex items-center gap-1.5 bg-blue-600 text-white px-3 py-1.5 rounded text-sm font-semibold shadow hover:bg-blue-700 transition">
            <span className="material-icons text-base">compare</span>
            Compare {compare.length > 0 && <span className="ml-0.5 bg-red-500 px-1.5 py-0 rounded-full text-xs">({compare.length})</span>}
          </Link>
          <Link to="/global-products" className="inline-flex items-center gap-1.5 bg-gradient-to-r from-yellow-400 to-orange-500 text-gray-900 px-3 py-1.5 rounded text-sm font-semibold shadow hover:from-yellow-500 hover:to-orange-600 transition">
            <span className="material-icons text-base">public</span>
            Mondiaux
          </Link>
        </div>
      </div>
      {/* Bannière Google Ads, non intrusive */}
      <GoogleAdsBanner />
      <div className="bg-white dark:bg-gray-900 min-h-screen text-gray-900 dark:text-gray-100 w-full max-w-full mx-auto px-2 sm:px-4">
        <h2 className="text-xl sm:text-2xl font-bold my-4 text-center px-2">{t('Find and compare the best products on IBXpress')}</h2>
        {/* Bannière produits en promotion */}
        <ProductBanner products={products} />
        {/* 1) Offres du jour - Section principale en haut */}
        <OffersOfDay />

        {/* 2) Mélange de produits (slice 0-8) */}
        <div className="max-w-7xl mx-auto px-2 my-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xl font-extrabold">Découvertes</h3>
            <Link to="/global-products" className="text-sm text-orange-600 font-semibold">Voir tout</Link>
          </div>
          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-3 p-2">
              {Array.from({length:6}).map((_,i)=>(<div key={i} className="w-full"><div className="animate-pulse bg-white/5 rounded-lg h-40"/></div>))}
            </div>
          ) : (
            <ProductList
              products={filtered.slice(0,8)}
              onCompare={handleCompare}
              compareList={compare}
              onFavorite={handleCart}
              favoriteList={items}
              preferences={preferences}
            />
          )}
        </div>

        {/* 3) Produits mondiaux (preview horizontal) */}
        <GlobalProductsSection />

        {/* 4) Mélange de produits (slice 8-16) */}
        <div className="max-w-7xl mx-auto px-2 my-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xl font-extrabold">Nouveautés mondiales</h3>
            <Link to="/global-products" className="text-sm text-orange-600 font-semibold">Voir tout</Link>
          </div>
          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-3 p-2">
              {Array.from({length:6}).map((_,i)=>(<div key={i} className="w-full"><div className="animate-pulse bg-white/5 rounded-lg h-40"/></div>))}
            </div>
          ) : (
            <ProductList
              products={filtered.slice(8,16)}
              onCompare={handleCompare}
              compareList={compare}
              onFavorite={handleCart}
              favoriteList={items}
              preferences={preferences}
            />
          )}
        </div>

        {/* Blog teasers (mix into products) */}
        <BlogTeasers />

        {/* 5) Recommandé pour vous */}
        <RecommendedForYou />

        {/* 6) Mélange de produits (slice 16-24) */}
        <div className="max-w-7xl mx-auto px-2 my-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xl font-extrabold">Populaires maintenant</h3>
            <Link to="/global-products" className="text-sm text-orange-600 font-semibold">Voir tout</Link>
          </div>
          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-3 p-2">
              {Array.from({length:6}).map((_,i)=>(<div key={i} className="w-full"><div className="animate-pulse bg-white/5 rounded-lg h-40"/></div>))}
            </div>
          ) : (
            <ProductList
              products={filtered.slice(16,24)}
              onCompare={handleCompare}
              compareList={compare}
              onFavorite={handleCart}
              favoriteList={items}
              preferences={preferences}
            />
          )}
        </div>

        {/* 7) Categories en vedette */}
        <FeaturedCategories />

        {/* 8) Mélange de produits (slice 24-32) */}
        <div className="max-w-7xl mx-auto px-2 my-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xl font-extrabold">Suggestions</h3>
            <Link to="/global-products" className="text-sm text-orange-600 font-semibold">Voir tout</Link>
          </div>
          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-3 p-2">
              {Array.from({length:6}).map((_,i)=>(<div key={i} className="w-full"><div className="animate-pulse bg-white/5 rounded-lg h-40"/></div>))}
            </div>
          ) : (
            <ProductList
              products={filtered.slice(24,32)}
              onCompare={handleCompare}
              compareList={compare}
              onFavorite={handleCart}
              favoriteList={items}
              preferences={preferences}
            />
          )}
        </div>

        {/* 9) Vendeurs populaires */}
        <PopularSellers />

        {/* 9.1) Mélange de produits (slice 32-40) entre vendeurs et blog */}
        <div className="max-w-7xl mx-auto px-2 my-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xl font-extrabold">À découvrir</h3>
            <Link to="/global-products" className="text-sm text-orange-600 font-semibold">Voir tout</Link>
          </div>
          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-3 p-2">
              {Array.from({length:6}).map((_,i)=>(<div key={i} className="w-full"><div className="animate-pulse bg-white/5 rounded-lg h-40"/></div>))}
            </div>
          ) : (
            <ProductList
              products={filtered.slice(32,40)}
              onCompare={handleCompare}
              compareList={compare}
              onFavorite={handleCart}
              favoriteList={items}
              preferences={preferences}
            />
          )}
        </div>

        {/* 10) Blog teasers (kept earlier between product panels) */}

        {/* 10.1) Mélange de produits (slice 40-48) entre blog et seller center */}
        <div className="max-w-7xl mx-auto px-2 my-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xl font-extrabold">Encore pour vous</h3>
            <Link to="/global-products" className="text-sm text-orange-600 font-semibold">Voir tout</Link>
          </div>
          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-3 p-2">
              {Array.from({length:6}).map((_,i)=>(<div key={i} className="w-full"><div className="animate-pulse bg-white/5 rounded-lg h-40"/></div>))}
            </div>
          ) : (
            <ProductList
              products={filtered.slice(40,48)}
              onCompare={handleCompare}
              compareList={compare}
              onFavorite={handleCart}
              favoriteList={items}
              preferences={preferences}
            />
          )}
        </div>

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
        {/* Votre boutique / Seller center (en dernier) */}
        <SellerCenter />
      </div>
    </>
  );
}

