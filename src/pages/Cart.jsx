import { useCart } from "../context/CartContext";
import { Link } from "react-router-dom";
import { convertPrice, formatPrice } from '../utils/currency';
import Navbar from "../components/Navbar";
import { useState } from "react";

export default function Cart({ preferences }) {
  const { items, updateQty, removeItem, clearCart } = useCart();
  const userCurrency = preferences?.currency || 'USD';
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState(null);

  if (!items.length) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-gray-50 to-gray-100">
        <Navbar showSearchBar={false} />
        <div className="max-w-7xl mx-auto px-4 py-16">
          <div className="text-center py-12">
            <div className="flex justify-center mb-6">
              <span className="material-icons text-8xl text-gray-300">shopping_cart</span>
            </div>
            <h1 className="text-4xl font-bold text-gray-900 mb-2">Panier vide</h1>
            <p className="text-lg text-gray-600 mb-8">Explorez notre catalogue et ajoutez des produits à votre panier</p>
            <Link to="/" className="inline-flex items-center gap-2 bg-orange-500 hover:bg-orange-600 text-white font-bold px-8 py-3 rounded-lg transition transform hover:scale-105">
              <span className="material-icons">shopping_bag</span>
              Continuer les achats
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const affiliateItems = items.filter((i) => i.source === "affiliate");
  const dropshipItems = items.filter((i) => i.source !== "affiliate");

  const dropshipSubtotal = dropshipItems.reduce(
    (s, it) => s + convertPrice(it.priceSnapshot, it.currency || 'USD', userCurrency) * it.qty,
    0
  );
  
  const discountAmount = appliedCoupon ? dropshipSubtotal * 0.1 : 0;
  const shipping = dropshipSubtotal > 50 ? 0 : 5.99;
  const grandTotal = dropshipSubtotal - discountAmount + shipping;

  const handleApplyCoupon = () => {
    if (couponCode.trim()) {
      setAppliedCoupon(couponCode);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-gray-100">
      <Navbar showSearchBar={false} />
      
      <div className="max-w-7xl mx-auto px-4 py-8">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-3xl md:text-4xl font-bold text-gray-900 flex items-center gap-3">
              <span className="material-icons text-4xl">shopping_cart</span>
              Mon Panier
            </h1>
            <p className="text-gray-600 mt-1">{items.length} article{items.length > 1 ? 's' : ''}</p>
          </div>
          {items.length > 0 && (
            <button 
              onClick={clearCart}
              className="flex items-center gap-2 text-red-600 hover:text-red-700 font-semibold transition"
            >
              <span className="material-icons">delete_sweep</span>
              <span className="hidden sm:inline">Vider le panier</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            {affiliateItems.length > 0 && (
              <div className="bg-gradient-to-br from-amber-50 to-yellow-50 rounded-xl border-2 border-amber-200 overflow-hidden shadow-sm">
                <div className="px-6 py-4 bg-gradient-to-r from-amber-400 to-yellow-400">
                  <div className="flex items-center gap-3">
                    <span className="material-icons text-amber-900">info</span>
                    <div>
                      <h2 className="font-bold text-amber-900 text-lg">Produits en Affiliation</h2>
                      <p className="text-sm text-amber-800">Achetez directement chez nos partenaires</p>
                    </div>
                  </div>
                </div>
                <div className="divide-y divide-amber-100">
                  {affiliateItems.map((it) => (
                    <div key={it.productId} className="p-6 flex gap-4 items-start hover:bg-amber-100/50 transition group">
                      <div className="relative">
                        <img 
                          src={it.image || (it.images && it.images[0]) || '/images/placeholder.png'} 
                          alt={it.title}
                          className="w-24 h-24 rounded-lg object-cover border border-amber-200 group-hover:scale-105 transition" 
                        />
                        <span className="absolute -top-2 -right-2 bg-amber-500 text-white text-xs font-bold px-2 py-1 rounded-full">
                          Affiliation
                        </span>
                      </div>
                      <div className="flex-1">
                        <h3 className="font-bold text-gray-900 text-sm line-clamp-2">{it.title}</h3>
                        <p className="text-gray-600 text-sm mt-1">
                          {it.qty} × {formatPrice(convertPrice(it.priceSnapshot, it.currency || 'USD', userCurrency), userCurrency)}
                        </p>
                        <p className="text-sm text-amber-700 font-semibold mt-2">
                          Total: {formatPrice(convertPrice(it.priceSnapshot, it.currency || 'USD', userCurrency) * it.qty, userCurrency)}
                        </p>
                      </div>
                      <div className="flex flex-col gap-2">
                        <a
                          href={it.affiliateUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-1 bg-amber-500 hover:bg-amber-600 text-white font-semibold px-4 py-2 rounded-lg transition text-sm whitespace-nowrap"
                        >
                          <span className="material-icons text-base">open_in_new</span>
                          <span className="hidden sm:inline">Voir l'offre</span>
                        </a>
                        <button
                          onClick={() => removeItem(it.productId)}
                          className="text-red-600 hover:text-red-700 text-sm font-semibold"
                        >
                          Supprimer
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {dropshipItems.length > 0 && (
              <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                <div className="px-6 py-4 bg-gradient-to-r from-orange-500 to-orange-600">
                  <h2 className="font-bold text-white text-lg flex items-center gap-2">
                    <span className="material-icons">local_shipping</span>
                    Produits IBXpress
                  </h2>
                </div>
                <div className="divide-y divide-gray-100">
                  {dropshipItems.map((it) => (
                    <div key={it.productId} className="p-6 flex gap-4 items-start hover:bg-gray-50 transition group">
                      <div className="relative">
                        <img 
                          src={it.image || (it.images && it.images[0]) || '/images/placeholder.png'} 
                          alt={it.title}
                          className="w-28 h-28 rounded-lg object-cover border border-gray-200 group-hover:scale-105 transition"
                        />
                        {it.rating?.rate >= 4.5 && (
                          <span className="absolute -top-2 -right-2 bg-yellow-400 text-yellow-900 text-xs font-bold px-2 py-1 rounded-full flex items-center gap-1">
                            <span className="material-icons text-sm">star</span>
                            {it.rating.rate}
                          </span>
                        )}
                      </div>
                      
                      <div className="flex-1">
                        <h3 className="font-bold text-gray-900 line-clamp-2">{it.title}</h3>
                        <p className="text-gray-600 text-sm mt-1">{it.category}</p>
                        <div className="flex items-center gap-4 mt-3">
                          <div className="text-lg font-bold text-orange-600">
                            {formatPrice(convertPrice(it.priceSnapshot, it.currency || 'USD', userCurrency), userCurrency)}
                          </div>
                          <div className="flex items-center gap-2 bg-gray-100 rounded-lg">
                            <button 
                              onClick={() => updateQty(it.productId, Math.max(1, it.qty - 1))}
                              className="p-1 hover:bg-gray-200 transition"
                            >
                              <span className="material-icons text-gray-600">remove</span>
                            </button>
                            <input
                              type="number"
                              min={1}
                              value={it.qty}
                              onChange={(e) => updateQty(it.productId, parseInt(e.target.value) || 1)}
                              className="w-12 bg-transparent text-center font-bold outline-none"
                            />
                            <button 
                              onClick={() => updateQty(it.productId, it.qty + 1)}
                              className="p-1 hover:bg-gray-200 transition"
                            >
                              <span className="material-icons text-gray-600">add</span>
                            </button>
                          </div>
                        </div>
                      </div>
                      
                      <div className="text-right">
                        <p className="text-sm text-gray-600">Total</p>
                        <p className="text-xl font-bold text-gray-900">
                          {formatPrice(convertPrice(it.priceSnapshot, it.currency || 'USD', userCurrency) * it.qty, userCurrency)}
                        </p>
                        <button
                          onClick={() => removeItem(it.productId)}
                          className="mt-3 text-red-600 hover:text-red-700 hover:bg-red-50 p-2 rounded transition"
                          title="Supprimer"
                        >
                          <span className="material-icons text-base">delete</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <Link 
              to="/" 
              className="flex items-center gap-2 text-orange-600 hover:text-orange-700 font-semibold transition"
            >
              <span className="material-icons">arrow_back</span>
              Continuer les achats
            </Link>
          </div>

          <div className="lg:col-span-1">
            {dropshipItems.length > 0 && (
              <div className="sticky top-24 space-y-4">
                <div className="bg-white rounded-xl border border-gray-200 p-6 shadow-sm">
                  <h3 className="font-bold text-gray-900 flex items-center gap-2 mb-4">
                    <span className="material-icons">local_offer</span>
                    Code de réduction
                  </h3>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                      placeholder="Entrez un code"
                      className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                    />
                    <button
                      onClick={handleApplyCoupon}
                      className="bg-orange-500 hover:bg-orange-600 text-white font-semibold px-4 py-2 rounded-lg transition"
                    >
                      Appliquer
                    </button>
                  </div>
                  {appliedCoupon && (
                    <p className="text-green-600 text-sm mt-2 flex items-center gap-1">
                      <span className="material-icons text-base">check_circle</span>
                      Code appliqué: {appliedCoupon}
                    </p>
                  )}
                </div>

                <div className="bg-white rounded-xl border border-gray-200 p-6 shadow-sm">
                  <h3 className="font-bold text-gray-900 text-lg mb-4 flex items-center gap-2">
                    <span className="material-icons">receipt</span>
                    Résumé de commande
                  </h3>
                  
                  <div className="space-y-3 mb-4">
                    <div className="flex justify-between text-gray-600">
                      <span>Sous-total</span>
                      <span className="font-semibold text-gray-900">{formatPrice(dropshipSubtotal, userCurrency)}</span>
                    </div>
                    
                    {discountAmount > 0 && (
                      <div className="flex justify-between text-green-600">
                        <span>Remise (10%)</span>
                        <span className="font-semibold">-{formatPrice(discountAmount, userCurrency)}</span>
                      </div>
                    )}
                    
                    <div className="flex justify-between text-gray-600">
                      <div>
                        <p>Livraison</p>
                        {shipping === 0 && <p className="text-xs text-green-600">Offerte</p>}
                      </div>
                      <span className={`font-semibold ${shipping === 0 ? 'text-green-600' : 'text-gray-900'}`}>
                        {shipping === 0 ? 'Gratuite' : formatPrice(shipping, userCurrency)}
                      </span>
                    </div>
                    
                    <div className="border-t border-gray-200 pt-3 flex justify-between">
                      <span className="font-bold text-gray-900">Total</span>
                      <span className="text-2xl font-bold text-orange-600">{formatPrice(grandTotal, userCurrency)}</span>
                    </div>
                  </div>

                  {shipping > 0 && dropshipSubtotal < 50 && (
                    <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 mb-4 text-sm text-blue-800 flex items-start gap-2">
                      <span className="material-icons text-base flex-shrink-0">info</span>
                      <p>Ajoutez {formatPrice(50 - dropshipSubtotal, userCurrency)} pour une livraison gratuite</p>
                    </div>
                  )}

                  {affiliateItems.length > 0 ? (
                    <button
                      disabled
                      className="w-full bg-gray-400 text-white font-bold py-3 rounded-lg transition cursor-not-allowed flex items-center justify-center gap-2"
                    >
                      <span className="material-icons">lock</span>
                      Finalisez d'abord les affiliation
                    </button>
                  ) : (
                    <Link
                      to="/checkout"
                      className="w-full bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 text-white font-bold py-3 rounded-lg transition flex items-center justify-center gap-2 transform hover:scale-105"
                    >
                      <span className="material-icons">payment</span>
                      Procéder au paiement
                    </Link>
                  )}

                  {affiliateItems.length > 0 && (
                    <p className="text-xs text-amber-700 bg-amber-50 rounded-lg p-3 mt-3">
                      ⚠️ Ce panier contient {affiliateItems.length} produit{affiliateItems.length > 1 ? 's' : ''} en affiliation
                    </p>
                  )}
                </div>

                <div className="bg-white rounded-xl border border-gray-200 p-4 text-center space-y-3">
                  <div className="flex items-center justify-center gap-2 text-green-600">
                    <span className="material-icons text-base">verified_user</span>
                    <span className="text-sm font-semibold">Acheteur Sécurisé</span>
                  </div>
                  <div className="flex items-center justify-center gap-2 text-blue-600">
                    <span className="material-icons text-base">lock</span>
                    <span className="text-sm font-semibold">Paiement SSL</span>
                  </div>
                  <div className="flex items-center justify-center gap-2 text-orange-600">
                    <span className="material-icons text-base">autorenew</span>
                    <span className="text-sm font-semibold">Retour 30 jours</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
