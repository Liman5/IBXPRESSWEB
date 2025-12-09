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
      <div className="rounded-2xl p-5 shadow-xl bg-gradient-to-r from-orange-100 via-yellow-50 to-pink-100 relative overflow-hidden">
        <div className="flex items-center justify-between mb-2">
          <div>
            <h3 className="text-2xl font-extrabold text-gray-900 drop-shadow">Offres du jour</h3>
            <div className="flex items-center gap-2 mt-1">
              <span className="inline-block px-3 py-1 bg-gradient-to-r from-orange-400 to-pink-400 text-white text-xs font-bold rounded-full animate-pulse shadow">Fin dans <Countdown end={end || Date.now()} /></span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block px-2 py-1 bg-red-500 text-white text-xs font-bold rounded-full animate-bounce">Jusqu'à -60%</span>
          </div>
        </div>

        <div className="mt-4 w-full overflow-x-auto">
          <div className="flex gap-5 pb-2">
            {!products ? Array.from({length:6}).map((_,i)=>(<div key={i} className="w-48"><SkeletonCard compact /></div>)) : (
              products.map(p => (
                <div key={p.id} className="w-48 bg-white rounded-xl p-3 text-gray-800 shadow-lg hover:shadow-2xl transform hover:scale-105 hover:-translate-y-2 transition-all duration-300 relative">
                  <Link to={`/product/${p.id}`} className="block">
                    <div className="h-28 w-full flex items-center justify-center overflow-hidden relative">
                      <img src={p.image || (p.images && p.images[0])} alt={p.title} className="max-h-full object-contain drop-shadow-lg" />
                      <span className="absolute top-2 right-2 px-2 py-1 bg-gradient-to-r from-orange-400 to-pink-400 text-white text-xs font-bold rounded-full animate-pulse shadow-lg">-{p.discount}%</span>
                    </div>
                    <div className="mt-2 text-sm font-semibold truncate">{p.title}</div>
                    <div className="flex items-center gap-2 mt-1">
                      <div className="text-xs line-through text-gray-400">{p.originalPrice ? `${p.originalPrice} $` : ''}</div>
                      <div className="text-lg font-bold text-red-500">{p.price ? `${p.price} $` : ''}</div>
                    </div>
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
