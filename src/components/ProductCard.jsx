// Génère un SVG d'illustration selon la catégorie
function getCategorySVG(category = "Produit") {
  let color = "#f59e42";
  let icon = "📦";
  if (category.includes("Électronique")) { color = "#3b82f6"; icon = "🔌"; }
  else if (category.includes("Bagagerie")) { color = "#10b981"; icon = "🎒"; }
  else if (category.includes("Maison")) { color = "#fbbf24"; icon = "🏠"; }
  return `data:image/svg+xml;utf8,<svg width='200' height='200' xmlns='http://www.w3.org/2000/svg'><rect width='200' height='200' rx='32' fill='${color}'/><text x='100' y='110' font-size='64' text-anchor='middle' alignment-baseline='middle'>${icon}</text><text x='100' y='180' font-size='18' text-anchor='middle' fill='white'>${category.replace(/&/g,'&amp;')}</text></svg>`;
}

import { Link } from "react-router-dom";
import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { convertPrice, formatPrice } from '../utils/currency';
// import { useCart } from '../context/CartContext';

export default function ProductCard({ product, onCompare, isCompared, onFavorite, isFavorite, preferences }) {
  const { t } = useTranslation();
  const imageUrl = (product.images && product.images[0]) || product.image || getCategorySVG(product.category);
  const isAffiliate = product.source === 'affiliate';
  // Devise utilisateur (par défaut USD)
  const userCurrency = preferences?.currency || 'USD';
  const [displayPrice, setDisplayPrice] = useState(product.price);
  useEffect(() => {
    setDisplayPrice(convertPrice(product.price, product.currency || 'USD', userCurrency));
  }, [product.price, product.currency, userCurrency]);
  return (
    <div className="bg-white rounded-xl shadow-lg border border-orange-200 flex flex-col hover:shadow-2xl hover:-translate-y-1 transition-all w-full max-w-xs mx-auto group">
      <Link to={`/product/${product.id}`} className="block group" tabIndex={-1} style={{ textDecoration: 'none' }}>
        <div className="relative">
          <img
            src={imageUrl}
            alt={product.title}
            className="h-44 w-full object-contain rounded-t-xl bg-gradient-to-br from-orange-50 to-white group-hover:scale-105 transition"
          />
          <span className={`absolute top-2 left-2 px-2 py-1 rounded shadow text-xs font-bold ${isAffiliate ? 'bg-yellow-400 text-yellow-900' : 'bg-orange-500 text-white'}`}>{isAffiliate ? 'Affiliation' : 'IBXpress'}</span>
          {onFavorite && (
            <button
              className={`absolute top-2 right-2 bg-white/80 hover:bg-orange-100 rounded-full p-2 shadow transition z-10 ${isFavorite ? 'ring-2 ring-green-400' : ''}`}
              title={isFavorite ? t('Remove from cart') : t('Add to cart')}
              onClick={e => { e.preventDefault(); onFavorite(product); }}
              style={{ opacity: 1 }}
            >
              <span className={`material-icons text-xl ${isFavorite ? 'text-green-600' : 'text-gray-400'}`}>{isFavorite ? 'shopping_cart' : 'add_shopping_cart'}</span>
            </button>
          )}
        </div>
        <div className="p-3 flex-1 flex flex-col">
          <h3 className="font-semibold text-base mb-1 truncate text-gray-900 group-hover:text-orange-600">{t(product.title) !== product.title ? t(product.title) : product.title}</h3>
          <p className="text-gray-500 text-xs mb-2">{t(product.category) !== product.category ? t(product.category) : product.category}</p>
          <div className="flex items-center justify-between mb-2">
            <span className="text-lg font-bold text-orange-600">{formatPrice(displayPrice, userCurrency)}</span>
            <span className="text-xs text-yellow-500">★ {product.rating && (product.rating.rate || product.rating)}</span>
          </div>
        </div>
      </Link>
      <div className="px-3 pb-3 flex flex-col gap-2">
        {onFavorite && (
          <button
            className={`absolute top-2 right-2 bg-white/90 hover:bg-orange-100 rounded-full p-2 shadow-lg border-2 border-orange-400 transition z-10 ${isFavorite ? 'ring-2 ring-green-400' : ''}`}
            title={isFavorite ? t('Remove from cart') : t('Add to cart')}
            onClick={e => { e.preventDefault(); onFavorite(product); }}
            style={{ right: 8, top: 8, opacity: 1 }}
          >
            <span className={`material-icons text-2xl ${isFavorite ? 'text-green-600' : 'text-orange-500'}`}>{isFavorite ? 'shopping_cart' : 'add_shopping_cart'}</span>
          </button>
        )}
        {isAffiliate && (
          <a href={product.affiliateLink || product.affiliateUrl} target="_blank" rel="noopener noreferrer" className="mb-2 bg-yellow-400 text-yellow-900 rounded px-3 py-2 text-center hover:bg-yellow-500 transition font-semibold shadow">{t('Voir l’offre')}</a>
        )}
        {!isAffiliate && (
          <button
            className="w-full mt-2 bg-orange-500 hover:bg-orange-600 text-white font-semibold rounded px-3 py-2 transition shadow"
            onClick={e => { e.preventDefault(); onFavorite && onFavorite(product); }}
          >
            {t('Acheter')}
          </button>
        )}
        {onCompare && (
          <button
            className={`w-full py-1 rounded font-semibold text-xs transition mt-2 ${isCompared ? 'bg-blue-600 text-white' : 'bg-gray-200 text-gray-700 hover:bg-blue-100'}`}
            onClick={() => onCompare(product)}
          >
            {isCompared ? t('Selected') : t('Comparer')}
          </button>
        )}
      </div>
    </div>
  );
}
