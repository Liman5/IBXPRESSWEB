import React, { useEffect, useState } from 'react';
import { getProducts } from '../services/fetchProducts';
import ProductList from '../components/ProductList';
import SkeletonCard from '../components/SkeletonCard';

function pickRecommended(products) {
  return products
    .slice()
    .sort((a, b) => {
      const ratingA = a.rating?.rate || 0;
      const ratingB = b.rating?.rate || 0;
      const dateA = new Date(a.createdAt || 0).getTime();
      const dateB = new Date(b.createdAt || 0).getTime();
      return (ratingB - ratingA) || (dateB - dateA);
    })
    .slice(0, 24);
}

export default function Recommended({ preferences }) {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    getProducts()
      .then(data => {
        if (!mounted) return;
        setProducts(pickRecommended(data));
      })
      .catch(() => {})
      .finally(() => mounted && setLoading(false));
    return () => (mounted = false);
  }, []);

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-3xl font-extrabold">Recommandations pour vous</h1>
        <p className="text-sm text-gray-500">Triées par note et nouveauté</p>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-3">
          {Array.from({ length: 12 }).map((_, i) => (
            <SkeletonCard key={i} compact />
          ))}
        </div>
      ) : (
        <ProductList products={products} preferences={preferences} />
      )}
    </div>
  );
}
