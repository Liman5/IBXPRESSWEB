import React, { useEffect, useState } from 'react';
import { getProducts } from '../services/fetchProducts';
import { Link } from 'react-router-dom';

function pickRecommended(products) {
  // Simple algorithm: prefer items with high rating and recently created
  return products.slice().sort((a,b)=>((b.rating?.rate||0) - (a.rating?.rate||0)) + ((new Date(b.createdAt || 0)) - (new Date(a.createdAt || 0)))/1e13).slice(0,8);
}

export default function RecommendedForYou() {
  const [products, setProducts] = useState([]);

  useEffect(()=>{
    let mounted = true;
    getProducts().then(data=>{
      if(!mounted) return;
      setProducts(pickRecommended(data));
    }).catch(()=>{});
    return ()=> mounted=false;
  },[]);

  return (
    <section className="max-w-7xl mx-auto px-2 my-8">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-2xl font-extrabold">Recommandé pour vous</h3>
        <Link to="/recommended" className="text-sm text-orange-600 font-semibold">Voir tout</Link>
      </div>
      <div className="w-full overflow-x-auto">
        <div className="flex gap-4">
          {products.map(p => (
            <Link key={p.id} to={`/product/${p.id}`} className="w-48 bg-white rounded-lg p-3 text-gray-800 hover:shadow-md transform hover:-translate-y-1 transition">
              <div className="h-28 flex items-center justify-center"><img src={p.image || (p.images && p.images[0])} alt={p.title} className="max-h-full object-contain"/></div>
              <div className="mt-2 text-sm font-semibold truncate">{p.title}</div>
              <div className="text-xs text-gray-500">★ {p.rating?.rate || ''}</div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
