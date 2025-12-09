import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getProducts } from '../services/fetchProducts';

function ProductCard({ p }) {
  return (
    <Link to={`/product/${p.id}`} className="min-w-[200px] max-w-[220px] bg-gradient-to-br from-white/60 to-white/10 dark:from-gray-800/60 dark:to-gray-900/40 rounded-xl p-3 m-2 backdrop-blur-sm shadow-xl hover:scale-105 transform transition">
      <div className="w-full h-36 flex items-center justify-center overflow-hidden">
        <img src={p.image} alt={p.title} className="max-h-full object-contain" />
      </div>
      <div className="mt-2 text-sm font-semibold text-gray-900 dark:text-gray-100 truncate">{p.title}</div>
      <div className="mt-1 text-xs text-gray-600 dark:text-gray-300">{p.brand || p.category}</div>
      <div className="mt-2 flex items-center justify-between">
        <div className="text-lg font-bold text-orange-500">{p.price ? `${p.price} $` : ''}</div>
        <div className="text-xs text-gray-500">{p.rating?.rate ? `★ ${p.rating.rate}` : ''}</div>
      </div>
    </Link>
  );
}

export default function GlobalProductsSection() {
  const [products, setProducts] = useState([]);

  useEffect(() => {
    let mounted = true;
    getProducts().then(data => {
      if (!mounted) return;
      // Classement simple: utilise rating.rate si présent, sinon prix inverse
      const withScore = data.map(p => ({
        ...p,
        score: (p.rating && p.rating.rate) ? p.rating.rate : (p.price ? 5 - Math.min(5, Math.log10(p.price + 1)) : Math.random() * 5)
      }));
      withScore.sort((a, b) => b.score - a.score);
      setProducts(withScore.slice(0, 8));
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);

  return (
    <section className="w-full my-8">
      <div className="max-w-7xl mx-auto px-2">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-2xl md:text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white">Produits Mondiaux</h3>
            <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">Les produits les plus vendus et populaires sur les grandes marketplaces internationales — mis à jour automatiquement.</p>
          </div>
          <div className="flex items-center gap-3">
            <Link to="/global-products" className="px-3 py-1 bg-orange-500 text-white font-semibold rounded-md hover:bg-orange-600 transition">Voir la section</Link>
          </div>
        </div>

        <div className="w-full overflow-x-auto no-scrollbar py-2">
          <div className="flex items-stretch">
            {products.length ? products.map(p => (
              <div key={p.id} className="min-w-[200px] max-w-[220px]"><ProductCard p={p} /></div>
            )) : (
              <div className="text-gray-600 dark:text-gray-300 px-4 py-12">Chargement des produits mondiaux…</div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
