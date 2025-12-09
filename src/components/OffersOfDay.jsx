import React, { useEffect, useState } from 'react';
import { getProducts } from '../services/fetchProducts';
import SkeletonCard from './SkeletonCard';
import { Link } from 'react-router-dom';

function Countdown({ end }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const diff = Math.max(0, end - now);
  const hrs = Math.floor(diff / (1000 * 60 * 60));
  const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  const secs = Math.floor((diff % (1000 * 60)) / 1000);
  return <span className="font-mono font-bold">{hrs}h {mins}m {secs}s</span>;
}

export default function OffersOfDay() {
  const [products, setProducts] = useState(null);
  const [end, setEnd] = useState(null);

  useEffect(() => {
    // default countdown 6h22m from first visit or persisted
    const key = 'ibx_offers_end_v1';
    const existing = localStorage.getItem(key);
    let endTs = existing ? parseInt(existing, 10) : null;
    if (!endTs || Date.now() > endTs) {
      endTs = Date.now() + (6 * 60 + 22) * 60 * 1000;
      localStorage.setItem(key, String(endTs));
    }
    setEnd(endTs);

    let mounted = true;
    getProducts().then(data => {
      if (!mounted) return;
      // choose 8 products and mark discounts
      const top = data.slice(0, 12).map((p, i) => ({
        ...p,
        originalPrice: p.price ? p.price * 1.2 : 100,
        discount: 10 + (i % 5) * 5, // 10%,15%,20%...
        price: p.price ? +(p.price * (1 - ((10 + (i % 5) * 5) / 100))).toFixed(2) : p.price
      })).slice(0, 8);
      setProducts(top);
    }).catch(() => setProducts([]));
    return () => { mounted = false; };
  }, []);

  return (
    <section className="max-w-7xl mx-auto px-2 my-8">
      <div className="bg-white dark:bg-gray-800 rounded-2xl p-4 shadow-md">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xl font-extrabold text-gray-900 dark:text-white">Offres du jour</h3>
            <p className="text-sm text-gray-600 dark:text-gray-300">Fin dans <Countdown end={end || Date.now()} /></p>
          </div>
          <div className="text-sm text-gray-700 dark:text-gray-200">Jusqu'à <strong className="text-lg text-red-600">-60%</strong></div>
        </div>

        <div className="mt-4 w-full overflow-x-auto">
          <div className="flex gap-4">
            {!products ? Array.from({length:6}).map((_,i)=>(<div key={i} className="w-48"><SkeletonCard compact /></div>)) : (
              products.map(p => (
                <div key={p.id} className="w-48 bg-white rounded-lg p-3 text-gray-800 dark:text-gray-900 shadow hover:shadow-lg transform hover:-translate-y-1 transition">
                  <Link to={`/product/${p.id}`} className="block">
                    <div className="h-28 w-full flex items-center justify-center overflow-hidden"><img src={p.image || (p.images && p.images[0])} alt={p.title} className="max-h-full object-contain" /></div>
                    <div className="mt-2 text-sm font-semibold truncate">{p.title}</div>
                    <div className="flex items-center gap-2 mt-1">
                      <div className="text-xs line-through text-gray-500">{p.originalPrice ? `${p.originalPrice} $` : ''}</div>
                      <div className="text-lg font-bold text-red-600">{p.price ? `${p.price} $` : ''}</div>
                    </div>
                    <div className="mt-1 text-xs text-green-600 font-bold">-{p.discount}%</div>
                  </Link>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
