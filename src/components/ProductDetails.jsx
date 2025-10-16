
import React, { useEffect, useState } from "react";
import { useTranslation } from 'react-i18next';
import AddComment from './AddComment';
import { convertPrice, formatPrice } from '../utils/currency';

export default function ProductDetails({ product, preferences }) {
  const { t } = useTranslation();
  const userCurrency = preferences?.currency || 'USD';
  const [displayPrice, setDisplayPrice] = useState(product?.price || 0);
  useEffect(() => {
    if (product) setDisplayPrice(convertPrice(product.price, product.currency || 'USD', userCurrency));
  }, [product, userCurrency]);
  if (!product) return <div className="text-center text-red-500 font-bold py-8">{t('Product not found')}</div>;

  return (
    <div className="max-w-3xl mx-auto bg-gradient-to-br from-orange-50 via-pink-50 to-blue-100 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 rounded-3xl shadow-2xl p-8 mt-8 border border-orange-200 animate-fade-in">
      <div className="flex flex-col md:flex-row gap-8 items-center">
        <div className="relative group">
          <img src={(product.images && product.images[0]) || product.image || '/images/placeholder.png'} alt={product.title} className="w-64 h-64 object-cover rounded-2xl shadow-lg border-4 border-orange-200 group-hover:scale-105 transition-transform duration-300 bg-white" />
          {product.ratingAverage > 0 && (
            <span className="absolute top-2 left-2 bg-yellow-400 text-white text-xs px-3 py-1 rounded-full shadow font-bold animate-bounce">
              ★ {product.ratingAverage}
            </span>
          )}
        </div>
        <div className="flex-1 flex flex-col gap-2">
          <h1 className="text-3xl font-extrabold mb-1 text-orange-600 drop-shadow-sm animate-fade-in-up">{t(product.title) !== product.title ? t(product.title) : product.title}</h1>
          <div className="flex items-center gap-3 mb-2">
            <span className="text-2xl font-bold text-green-600 bg-green-100 px-4 py-1 rounded-full shadow animate-pulse">{formatPrice(displayPrice, userCurrency)}</span>
            {product.tags && product.tags.map((tag, i) => (
              <span key={i} className="bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full text-xs font-semibold shadow-sm animate-fade-in">#{t(tag) !== tag ? t(tag) : tag}</span>
            ))}
          </div>
          <p className="text-base text-gray-700 dark:text-gray-200 mb-2 leading-relaxed animate-fade-in">{t(product.description) !== product.description ? t(product.description) : product.description}</p>
          <div className="mb-1 flex items-center gap-2">
            <span className="font-semibold text-orange-700">{t('Sizes')}:</span>
            {Array.isArray(product.sizes) && product.sizes.length > 0 ? (
              product.sizes.map((s, i) => <span key={i} className="bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full text-xs font-semibold shadow-sm">{s}</span>)
            ) : (
              <span className="text-gray-400 italic">—</span>
            )}
          </div>
          <div className="mb-1 flex items-center gap-2">
            <span className="font-semibold text-green-700">{t('Guarantee')}:</span>
            {product.guarantee ? (
              <span className="bg-green-100 text-green-700 px-2 py-0.5 rounded-full text-xs font-semibold shadow-sm">{t(product.guarantee) !== product.guarantee ? t(product.guarantee) : product.guarantee}</span>
            ) : (
              <span className="text-gray-400 italic">—</span>
            )}
          </div>
          <div className="mb-1 flex items-center gap-2">
            <span className="font-semibold text-blue-700">{t('Origin')}:</span>
            {product.origin ? (
              <span className="bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full text-xs font-semibold shadow-sm">{t(product.origin) !== product.origin ? t(product.origin) : product.origin}</span>
            ) : (
              <span className="text-gray-400 italic">—</span>
            )}
          </div>
          <div className="mb-1 flex items-center gap-2">
            <span className="font-semibold text-pink-700">{t('Delivery')}:</span>
            <span className="text-gray-400 italic">—</span>
          </div>
          <a href={product.affiliateLink} target="_blank" rel="noopener noreferrer" className="inline-block mt-4 px-6 py-2 bg-gradient-to-r from-orange-500 to-pink-500 text-white rounded-full font-bold shadow-lg hover:from-orange-600 hover:to-pink-600 transition-all text-lg tracking-wide animate-fade-in-up">
            {t('Buy now')}
          </a>
        </div>
      </div>
  {/* Commentaires gérés séparément dans la page produit */}
    </div>
  );
}
