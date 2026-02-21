import React, { useEffect, useState } from 'react';
import Navbar from '../components/Navbar';
import { getProducts } from '../services/fetchProducts';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

function ProductCard({ product }) {
  return (
    <Link to={`/product/${product.id}`} className="group h-full">
      <div className="bg-white dark:bg-gray-800 rounded-lg overflow-hidden shadow-md hover:shadow-xl transition-all duration-300 transform hover:scale-105 h-full flex flex-col">
        {/* Image container */}
        <div className="w-full h-40 sm:h-48 bg-gradient-to-br from-gray-100 to-gray-200 dark:from-gray-700 dark:to-gray-800 flex items-center justify-center overflow-hidden relative">
          <img src={product.image} alt={product.title} className="max-h-full max-w-full object-contain p-2" />
          {product.score && (
            <div className="absolute top-2 right-2 bg-orange-500 text-white px-2 py-1 rounded-full text-xs font-bold">
              ★ {product.score.toFixed(1)}
            </div>
          )}
        </div>
        
        {/* Content */}
        <div className="p-3 flex-1 flex flex-col">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100 line-clamp-2 group-hover:text-orange-500 transition">
            {product.title}
          </h3>
          
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            {product.category || product.brand || 'Product'}
          </p>
          
          <div className="mt-auto pt-2 flex items-center justify-between">
            <div className="text-lg font-bold text-orange-500">
              {product.price ? `$${product.price.toFixed(2)}` : 'N/A'}
            </div>
            {product.rating?.rate && (
              <div className="text-xs text-yellow-500">
                ({product.rating.count} avis)
              </div>
            )}
          </div>
        </div>
      </div>
    </Link>
  );
}

function SectionList({ title, products, icon }) {
  return (
    <div className="w-full">
      <div className="flex items-center gap-2 mb-4">
        {icon && <span className="material-icons text-orange-500 text-2xl">{icon}</span>}
        <h3 className="text-2xl font-extrabold text-gray-900 dark:text-white">{title}</h3>
        <span className="text-sm text-gray-500 dark:text-gray-400">({products.length} produits)</span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
        {products.length > 0 ? (
          products.map(p => <ProductCard key={p.id} product={p} />)
        ) : (
          <div className="col-span-full text-center py-8 text-gray-500">
            Aucun produit disponible dans cette catégorie
          </div>
        )}
      </div>
    </div>
  );
}

export default function GlobalProductsPage() {
  const { t } = useTranslation();
  const [products, setProducts] = useState([]);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [loading, setLoading] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('all');

  const fetchAndRank = async () => {
    setLoading(true);
    try {
      const data = await getProducts();
      const enriched = data.map(p => ({
        ...p,
        score: (p.rating && p.rating.rate) ? p.rating.rate : (p.price ? 5 - Math.min(5, Math.log10(p.price + 1)) : Math.random() * 5)
      }));
      setProducts(enriched);
      setLastUpdated(new Date().toISOString());
      localStorage.setItem('global_products_cache', JSON.stringify({ ts: Date.now(), products: enriched }));
    } catch (e) {
      const cached = localStorage.getItem('global_products_cache');
      if (cached) {
        const parsed = JSON.parse(cached);
        setProducts(parsed.products || []);
        setLastUpdated(new Date(parsed.ts).toISOString());
      }
    }
    setLoading(false);
  };

  useEffect(() => {
    const cached = localStorage.getItem('global_products_cache');
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (Date.now() - parsed.ts < 24 * 60 * 60 * 1000) {
          setProducts(parsed.products || []);
          setLastUpdated(new Date(parsed.ts).toISOString());
          return;
        }
      } catch(e){}
    }
    fetchAndRank();
    const id = setInterval(fetchAndRank, 24 * 60 * 60 * 1000);
    return () => clearInterval(id);
  }, []);

  const topFor = (category, n=10) => {
    return products.filter(p => (p.category || '').toLowerCase().includes(category.toLowerCase()))
      .sort((a,b) => (b.score||0)-(a.score||0)).slice(0,n);
  };

  const electronics = topFor('electronics', 10);
  const fashion = [...topFor('clothing', 5), ...topFor('men', 5)].slice(0, 10);
  const home = [...topFor('home', 5), ...topFor('furniture', 5)].slice(0, 10);
  const accessories = [...topFor('accessories', 5), ...topFor('jewel', 5)].slice(0, 10);

  const categories = [
    { id: 'all', label: 'Tous', count: products.length },
    { id: 'electronics', label: 'Électronique', count: electronics.length, icon: 'devices' },
    { id: 'fashion', label: 'Mode', count: fashion.length, icon: 'shopping_bag' },
    { id: 'home', label: 'Maison', count: home.length, icon: 'home' },
    { id: 'accessories', label: 'Accessoires', count: accessories.length, icon: 'jewelry' }
  ];

  return (
    <div className="min-h-screen bg-gradient-to-b from-white via-gray-50 to-gray-100 dark:from-gray-900 dark:via-gray-800 dark:to-black">
      <Navbar showSearchBar={false} />
      
      {/* Hero section */}
      <div className="w-full bg-gradient-to-r from-blue-600 via-blue-500 to-orange-500 text-white pt-20 pb-12">
        <div className="max-w-7xl mx-auto px-4">
          <div className="flex items-center gap-3 mb-4">
            <span className="material-icons text-4xl">public</span>
            <h1 className="text-4xl md:text-5xl font-extrabold">Produits Mondiaux</h1>
          </div>
          <p className="text-lg text-blue-50 mb-6 max-w-3xl">
            Découvrez les meilleures ventes et produits les plus populaires des plus grandes marketplaces internationales. Classements mis à jour automatiquement toutes les 24 heures.
          </p>
          
          {/* Refresh button et timestamp */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <button 
              onClick={fetchAndRank} 
              disabled={loading}
              className="inline-flex items-center gap-2 bg-white text-blue-600 px-5 py-2.5 rounded-lg font-bold hover:bg-blue-50 transition disabled:opacity-50"
            >
              <span className="material-icons">{loading ? 'refresh' : 'refresh'}</span>
              {loading ? 'Rafraîchissement...' : 'Rafraîchir maintenant'}
            </button>
            <div className="text-sm text-blue-100">
              ✓ Dernière mise à jour: {lastUpdated ? new Date(lastUpdated).toLocaleString('fr-FR') : '—'}
            </div>
          </div>
        </div>
      </div>

      {/* Category filter */}
      <div className="max-w-7xl mx-auto px-4 py-6">
        <div className="flex gap-2 overflow-x-auto pb-2">
          {categories.map(cat => (
            <button
              key={cat.id}
              onClick={() => setSelectedCategory(cat.id)}
              className={`flex items-center gap-1 px-4 py-2 rounded-lg font-semibold whitespace-nowrap transition ${
                selectedCategory === cat.id
                  ? 'bg-orange-500 text-white shadow-lg'
                  : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
              }`}
            >
              {cat.icon && <span className="material-icons text-base">{cat.icon}</span>}
              <span>{cat.label}</span>
              <span className="text-xs opacity-70">({cat.count})</span>
            </button>
          ))}
        </div>
      </div>

      {/* Products grid */}
      <div className="max-w-7xl mx-auto px-4 pb-16 space-y-12">
        {selectedCategory === 'all' && (
          <>
            {electronics.length > 0 && <SectionList title="Top 10 — Électronique" products={electronics} icon="devices" />}
            {fashion.length > 0 && <SectionList title="Top 10 — Mode & Vêtements" products={fashion} icon="shopping_bag" />}
            {home.length > 0 && <SectionList title="Top 10 — Maison & Mobilier" products={home} icon="home" />}
            {accessories.length > 0 && <SectionList title="Top 10 — Accessoires" products={accessories} icon="jewelry" />}
          </>
        )}
        {selectedCategory === 'electronics' && <SectionList title="Top 10 — Électronique" products={electronics} icon="devices" />}
        {selectedCategory === 'fashion' && <SectionList title="Top 10 — Mode & Vêtements" products={fashion} icon="shopping_bag" />}
        {selectedCategory === 'home' && <SectionList title="Top 10 — Maison & Mobilier" products={home} icon="home" />}
        {selectedCategory === 'accessories' && <SectionList title="Top 10 — Accessoires" products={accessories} icon="jewelry" />}

        {products.length === 0 && !loading && (
          <div className="text-center py-12">
            <span className="material-icons text-6xl text-gray-300">shopping_cart</span>
            <p className="text-gray-500 mt-4">Chargement des produits...</p>
          </div>
        )}
      </div>
    </div>
  );
}
