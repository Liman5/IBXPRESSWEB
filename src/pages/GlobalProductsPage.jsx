import React, { useEffect, useState } from 'react';
import Navbar from '../components/Navbar';
import { getProducts } from '../services/fetchProducts';
import { Link } from 'react-router-dom';

function SectionList({ title, products }) {
  return (
    <div className="w-full">
      <h4 className="text-xl font-extrabold mb-3">{title}</h4>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
        {products.map(p => (
          <Link key={p.id} to={`/product/${p.id}`} className="bg-white/5 rounded-lg p-3 flex flex-col items-start hover:scale-105 transform transition shadow-lg">
            <div className="w-full h-28 flex items-center justify-center"><img src={p.image} alt={p.title} className="max-h-full object-contain" /></div>
            <div className="mt-2 font-semibold text-sm truncate">{p.title}</div>
            <div className="mt-1 text-xs text-gray-300">{p.category}</div>
            <div className="mt-2 font-bold text-orange-400">{p.price ? `${p.price} $` : ''}</div>
          </Link>
        ))}
      </div>
    </div>
  );
}

export default function GlobalProductsPage() {
  const [products, setProducts] = useState([]);
  const [lastUpdated, setLastUpdated] = useState(null);

  const fetchAndRank = async () => {
    try {
      const data = await getProducts();
      // compute simple ranking score
      const enriched = data.map(p => ({
        ...p,
        score: (p.rating && p.rating.rate) ? p.rating.rate : (p.price ? 5 - Math.min(5, Math.log10(p.price + 1)) : Math.random() * 5)
      }));
      setProducts(enriched);
      setLastUpdated(new Date().toISOString());
      localStorage.setItem('global_products_cache', JSON.stringify({ ts: Date.now(), products: enriched }));
    } catch (e) {
      // try restore from cache
      const cached = localStorage.getItem('global_products_cache');
      if (cached) {
        const parsed = JSON.parse(cached);
        setProducts(parsed.products || []);
        setLastUpdated(new Date(parsed.ts).toISOString());
      }
    }
  };

  useEffect(() => {
    // load cache first if fresh (<24h)
    const cached = localStorage.getItem('global_products_cache');
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (Date.now() - parsed.ts < 24 * 60 * 60 * 1000) {
          setProducts(parsed.products || []);
          setLastUpdated(new Date(parsed.ts).toISOString());
        }
      } catch(e){}
    }
    fetchAndRank();

    // refresh every 24h
    const id = setInterval(fetchAndRank, 24 * 60 * 60 * 1000);
    return () => clearInterval(id);
  }, []);

  const topFor = (category, n=10) => {
    return products.filter(p => (p.category || '').toLowerCase().includes(category.toLowerCase())).sort((a,b) => (b.score||0)-(a.score||0)).slice(0,n);
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-900 via-gray-800 to-black text-white pb-12">
      <Navbar showSearchBar={false} />
      <div className="max-w-6xl mx-auto px-4 pt-28">
        <div className="bg-gradient-to-r from-yellow-400 via-orange-500 to-pink-500 rounded-2xl p-8 shadow-2xl mb-8">
          <h1 className="text-4xl md:text-5xl font-extrabold">Produits Mondiaux</h1>
          <p className="mt-2 text-lg text-white/90">Sélections automatiques des produits les plus vendus et populaires des grandes marketplaces internationales. Classements top 10 par catégorie — actualisé toutes les 24 heures.</p>
          <div className="mt-4 flex items-center gap-3">
            <button onClick={fetchAndRank} className="bg-white text-black px-4 py-2 rounded font-bold">Rafraîchir maintenant</button>
            <div className="text-sm text-white/80">Dernière mise à jour: {lastUpdated ? new Date(lastUpdated).toLocaleString() : '—'}</div>
          </div>
        </div>

        <div className="space-y-8">
          <SectionList title="Top 10 — Électronique" products={topFor('electronics', 10)} />
          <SectionList title="Top 10 — Mode" products={topFor('clothing', 10).concat(topFor('men',10)).slice(0,10)} />
          <SectionList title="Top 10 — Maison" products={topFor('home', 10).concat(topFor('furniture',10)).slice(0,10)} />
          <SectionList title="Top 10 — Accessoires" products={topFor('accessories', 10).concat(topFor('jewel',10)).slice(0,10)} />
        </div>
      </div>
    </div>
  );
}
