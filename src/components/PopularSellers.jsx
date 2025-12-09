import React, { useEffect, useState } from 'react';
import { loadVendorProducts } from '../services/vendorStore';
import { Link } from 'react-router-dom';

function computeVendors() {
  const items = loadVendorProducts();
  const map = {};
  items.forEach(p => {
    const v = p.vendor || { name: p._raw?.vendor || 'Vendeur' };
    const key = v.name || 'Vendeur';
    if (!map[key]) map[key] = { name: key, logo: v.logo || '', sales: 0, rating: v.rating || (Math.random()*2+3).toFixed(1) };
    map[key].sales += 1;
  });
  return Object.values(map).slice(0,8);
}

export default function PopularSellers(){
  const [vendors, setVendors] = useState([]);
  useEffect(()=>{
    setVendors(computeVendors());
  },[]);

  return (
    <section className="max-w-7xl mx-auto px-2 my-6">
      <h3 className="text-2xl font-extrabold mb-3">Vendeurs populaires</h3>
      <div className="w-full overflow-x-auto">
        <div className="flex gap-3 items-stretch">
          {vendors.length? vendors.map(v=> (
            <Link key={v.name} to={`/store/${encodeURIComponent(v.name)}`} className="w-48 bg-white/5 rounded-lg p-3 flex items-center gap-3 hover:scale-105 transform transition">
              <div className="w-12 h-12 bg-white/10 rounded flex items-center justify-center text-xl font-bold">{v.logo? <img src={v.logo} alt={v.name} className="w-full h-full object-contain"/> : v.name.charAt(0)}</div>
              <div>
                <div className="font-semibold">{v.name}</div>
                <div className="text-xs text-gray-300">{v.sales} ventes • ★ {v.rating}</div>
              </div>
            </Link>
          )) : (
            <div className="text-gray-400">Aucun vendeur</div>
          )}
        </div>
      </div>
    </section>
  );
}
