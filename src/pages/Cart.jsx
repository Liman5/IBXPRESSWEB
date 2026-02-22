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
        <div className="max-w-7xl mx-auto px-3 sm:px-4 py-12 sm:py-16">
          <div className="text-center py-8 sm:py-12">
            <div className="flex justify-center mb-4 sm:mb-6">
              <span className="material-icons text-6xl sm:text-8xl text-gray-300">shopping_cart</span>
            </div>
            <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold text-gray-900 mb-2">Panier vide</h1>
            <p className="text-base sm:text-lg text-gray-600 mb-6 sm:mb-8 px-2">Explorez notre catalogue et ajoutez des produits à votre panier</p>
            <Link to="/" className="inline-flex items-center gap-2 bg-orange-500 hover:bg-orange-600 text-white font-bold px-6 sm:px-8 py-2 sm:py-3 rounded-lg transition transform hover:scale-105 text-sm sm:text-base">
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
      
      <div className="max-w-7xl mx-auto px-3 sm:px-4 py-6 sm:py-8">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-0 mb-6 sm:mb-8">
          <div className="w-full">
            <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold text-gray-900 flex items-center gap-2 sm:gap-3">
              <span className="material-icons text-3xl sm:text-4xl">shopping_cart</span>
              Mon Panier
            </h1>
            <p className="text-sm sm:text-base text-gray-600 mt-1">{items.length} article{items.length > 1 ? 's' : ''}</p>
          </div>
          {items.length > 0 && (
            <button 
              onClick={clearCart}
              className="flex items-center gap-2 text-red-600 hover:text-red-700 font-semibold transition text-sm sm:text-base whitespace-nowrap"
            >
              <span className="material-icons text-sm sm:text-base">delete_sweep</span>
              <span className="hidden xs:inline">Vider</span>
              <span className="hidden sm:inline">Vider le panier</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
          <div className="lg:col-span-2 space-y-6">
            {affiliateItems.length > 0 && (
              <div className="bg-gradient-to-br from-amber-50 to-yellow-50 rounded-lg sm:rounded-xl border-2 border-amber-200 overflow-hidden shadow-sm">
                <div className="px-3 sm:px-6 py-3 sm:py-4 bg-gradient-to-r from-amber-400 to-yellow-400">
                  <div className="flex items-start sm:items-center gap-2 sm:gap-3">
                    <span className="material-icons text-amber-900 flex-shrink-0">info</span>
                    <div className="min-w-0">
                      <h2 className="font-bold text-amber-900 text-base sm:text-lg">Produits en Affiliation</h2>
                      <p className="text-xs sm:text-sm text-amber-800">Achetez directement chez nos partenaires</p>
                    </div>
                  </div>
                </div>
                <div className="divide-y divide-amber-100">
                  {affiliateItems.map((it) => (
                    <div key={it.productId} className="p-3 sm:p-6 flex flex-col xs:flex-row gap-3 sm:gap-4 hover:bg-amber-100/50 transition group">
                      <div className="relative flex-shrink-0">
                        <img 
                          src={it.image || (it.images && it.images[0]) || '/images/placeholder.png'} 
                          alt={it.title}
                          className="w-16 h-16 sm:w-20 sm:h-20 md:w-24 md:h-24 rounded-lg object-cover border border-amber-200 group-hover:scale-105 transition" 
                        />
                        <span className="absolute -top-2 -right-2 bg-amber-500 text-white text-xs font-bold px-1.5 py-0.5 sm:px-2 sm:py-1 rounded-full">
                          A
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <h3 className="font-bold text-gray-900 text-xs sm:text-sm line-clamp-2">{it.title}</h3>
                        <p className="text-gray-600 text-xs sm:text-sm mt-1">
                          {it.qty} × {formatPrice(convertPrice(it.priceSnapshot, it.currency || 'USD', userCurrency), userCurrency)}
                        </p>
                        <p className="text-xs sm:text-sm text-amber-700 font-semibold mt-2">
                          Total: {formatPrice(convertPrice(it.priceSnapshot, it.currency || 'USD', userCurrency) * it.qty, userCurrency)}
                        </p>
                      </div>
                      <div className="flex flex-row sm:flex-col gap-2 w-full xs:w-auto">
                        <a
                          href={it.affiliateUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="flex-1 xs:flex-none flex items-center justify-center gap-1 bg-amber-500 hover:bg-amber-600 text-white font-semibold px-3 sm:px-4 py-2 rounded-lg transition text-xs sm:text-sm"
                        >
                          <span className="material-icons text-sm">open_in_new</span>
                          <span className="hidden xs:inline">Offre</span>
                        </a>
                        <button
                          onClick={() => removeItem(it.productId)}
                          className="flex-1 xs:flex-none text-red-600 hover:text-red-700 text-xs sm:text-sm font-semibold px-2 sm:px-3"
                        >
                          Suppr.
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {dropshipItems.length > 0 && (
              <div className="bg-white rounded-lg sm:rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                <div className="px-3 sm:px-6 py-3 sm:py-4 bg-gradient-to-r from-orange-500 to-orange-600">
                  <h2 className="font-bold text-white text-base sm:text-lg flex items-center gap-2">
                    <span className="material-icons">local_shipping</span>
                    <span className="truncate">Produits IBXpress</span>
                  </h2>
                </div>
                <div className="divide-y divide-gray-100">
                  {dropshipItems.map((it) => (
                    <div key={it.productId} className="p-3 sm:p-6 flex flex-col xs:flex-row gap-3 sm:gap-4 hover:bg-gray-50 transition group">
                      <div className="relative flex-shrink-0">
                        <img 
                          src={it.image || (it.images && it.images[0]) || '/images/placeholder.png'} 
                          alt={it.title}
                          className="w-20 h-20 sm:w-24 sm:h-24 md:w-28 md:h-28 rounded-lg object-cover border border-gray-200 group-hover:scale-105 transition"
                        />
                        {it.rating?.rate >= 4.5 && (
                          <span className="absolute -top-2 -right-2 bg-yellow-400 text-yellow-900 text-xs font-bold px-1.5 py-0.5 sm:px-2 sm:py-1 rounded-full flex items-center gap-0.5">
                            <span className="material-icons text-xs sm:text-sm">star</span>
                            <span className="text-xs">{it.rating.rate}</span>
                          </span>
                        )}
                      </div>
                      
                      <div className="flex-1 min-w-0">
                        <h3 className="font-bold text-gray-900 text-sm sm:text-base line-clamp-2">{it.title}</h3>
                        <p className="text-gray-600 text-xs sm:text-sm mt-1">{it.category}</p>
                        <div className="flex flex-col xs:flex-row items-start xs:items-center gap-2 xs:gap-3 mt-2 sm:mt-3">
                          <div className="text-base sm:text-lg font-bold text-orange-600">
                            {formatPrice(convertPrice(it.priceSnapshot, it.currency || 'USD', userCurrency), userCurrency)}
                          </div>
                          <div className="flex items-center gap-1 sm:gap-2 bg-gray-100 rounded-lg p-1">
                            <button 
                              onClick={() => updateQty(it.productId, Math.max(1, it.qty - 1))}
                              className="p-0.5 sm:p-1 hover:bg-gray-200 transition rounded"
                            >
                              <span className="material-icons text-xs sm:text-base text-gray-600">remove</span>
                            </button>
                            <input
                              type="number"
                              min={1}
                              value={it.qty}
                              onChange={(e) => updateQty(it.productId, parseInt(e.target.value) || 1)}
                              className="w-8 sm:w-10 bg-transparent text-center text-sm font-bold outline-none"
                            />
                            <button 
                              onClick={() => updateQty(it.productId, it.qty + 1)}
                              className="p-0.5 sm:p-1 hover:bg-gray-200 transition rounded"
                            >
                              <span className="material-icons text-xs sm:text-base text-gray-600">add</span>
                            </button>
                          </div>
                        </div>
                      </div>
                      
                      <div className="flex flex-col items-end gap-1 sm:gap-2 flex-shrink-0">
                        <div className="text-center">
                          <p className="text-xs sm:text-sm text-gray-600">Total</p>
                          <p className="text-lg sm:text-xl font-bold text-gray-900">
                            {formatPrice(convertPrice(it.priceSnapshot, it.currency || 'USD', userCurrency) * it.qty, userCurrency)}
                          </p>
                        </div>
                        <button
                          onClick={() => removeItem(it.productId)}
                          className="text-red-600 hover:text-red-700 hover:bg-red-50 p-1 sm:p-2 rounded transition"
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
              className="flex items-center gap-2 text-orange-600 hover:text-orange-700 font-semibold transition text-sm sm:text-base"
            >
              <span className="material-icons">arrow_back</span>
              Continuer les achats
            </Link>
          </div>

          <div className="lg:col-span-1 w-full">
            {dropshipItems.length > 0 && (
              <div className="sticky top-20 sm:top-24 space-y-3 sm:space-y-4">
                <div className="bg-white rounded-lg sm:rounded-xl border border-gray-200 p-3 sm:p-6 shadow-sm">
                  <h3 className="font-bold text-gray-900 flex items-center gap-2 mb-3 sm:mb-4 text-sm sm:text-base">
                    <span className="material-icons text-sm sm:text-base">local_offer</span>
                    Code de réduction
                  </h3>
                  <div className="flex gap-1 sm:gap-2">
                    <input
                      type="text"
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                      placeholder="Code"
                      className="flex-1 px-2 sm:px-4 py-2 border border-gray-300 rounded-lg text-xs sm:text-base focus:outline-none focus:ring-2 focus:ring-orange-500"
                    />
                    <button
                      onClick={handleApplyCoupon}
                      className="bg-orange-500 hover:bg-orange-600 text-white font-semibold px-2 sm:px-4 py-2 rounded-lg transition text-xs sm:text-base whitespace-nowrap"
                    >
                      Appliquer
                    </button>
                  </div>
                  {appliedCoupon && (
                    <p className="text-green-600 text-xs sm:text-sm mt-2 flex items-center gap-1">
                      <span className="material-icons text-xs">check_circle</span>
                      Code appliqué: {appliedCoupon}
                    </p>
                  )}
                </div>

                <div className="bg-white rounded-lg sm:rounded-xl border border-gray-200 p-3 sm:p-6 shadow-sm">
                  <h3 className="font-bold text-gray-900 text-base sm:text-lg mb-3 sm:mb-4 flex items-center gap-2">
                    <span className="material-icons text-base sm:text-lg">receipt</span>
                    <span className="truncate">Résumé</span>
                  </h3>
                  
                  <div className="space-y-2 sm:space-y-3 mb-4">
                    <div className="flex justify-between text-gray-600 text-xs sm:text-base">
                      <span>Sous-total</span>
                      <span className="font-semibold text-gray-900">{formatPrice(dropshipSubtotal, userCurrency)}</span>
                    </div>
                    
                    {discountAmount > 0 && (
                      <div className="flex justify-between text-green-600 text-xs sm:text-base">
                        <span>Remise (10%)</span>
                        <span className="font-semibold">-{formatPrice(discountAmount, userCurrency)}</span>
                      </div>
                    )}
                    
                    <div className="flex justify-between text-gray-600 text-xs sm:text-base">
                      <div>
                        <p>Livraison</p>
                        {shipping === 0 && <p className="text-xs text-green-600">Offerte</p>}
                      </div>
                      <span className={`font-semibold ${shipping === 0 ? 'text-green-600' : 'text-gray-900'}`}>
                        {shipping === 0 ? 'Gratuite' : formatPrice(shipping, userCurrency)}
                      </span>
                    </div>
                    
                    <div className="border-t border-gray-200 pt-2 sm:pt-3 flex justify-between">
                      <span className="font-bold text-gray-900 text-sm sm:text-base">Total</span>
                      <span className="text-xl sm:text-2xl font-bold text-orange-600">{formatPrice(grandTotal, userCurrency)}</span>
                    </div>
                  </div>

                  {shipping > 0 && dropshipSubtotal < 50 && (
                    <div className="bg-blue-50 border border-blue-200 rounded-lg p-2 sm:p-3 mb-3 sm:mb-4 text-xs sm:text-sm text-blue-800 flex items-start gap-2">
                      <span className="material-icons text-xs sm:text-base flex-shrink-0">info</span>
                      <p>Ajoutez {formatPrice(50 - dropshipSubtotal, userCurrency)} pour livraison gratuite</p>
                    </div>
                  )}

                  {affiliateItems.length > 0 ? (
                    <button
                      disabled
                      className="w-full bg-gray-400 text-white font-bold py-2 sm:py-3 rounded-lg transition cursor-not-allowed flex items-center justify-center gap-2 text-xs sm:text-base"
                    >
                      <span className="material-icons text-sm sm:text-base">lock</span>
                      Finalisez affiliation
                    </button>
                  ) : (
                    <Link
                      to="/checkout"
                      className="w-full bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 text-white font-bold py-2 sm:py-3 rounded-lg transition flex items-center justify-center gap-2 transform hover:scale-105 text-sm sm:text-base"
                    >
                      <span className="material-icons">payment</span>
                      <span className="hidden xs:inline">Procéder au paiement</span>
                      <span className="xs:hidden">Paiement</span>
                    </Link>
                  )}

                  {affiliateItems.length > 0 && (
                    <p className="text-xs text-amber-700 bg-amber-50 rounded-lg p-2 sm:p-3 mt-3">
                      ⚠️ {affiliateItems.length} produit{affiliateItems.length > 1 ? 's' : ''} en affiliation
                    </p>
                  )}
                </div>

                <div className="bg-white rounded-lg sm:rounded-xl border border-gray-200 p-2 sm:p-4 text-center space-y-2">
                  <div className="flex items-center justify-center gap-1 sm:gap-2 text-green-600 text-xs xs:text-sm">
                    <span className="material-icons text-xs sm:text-base">verified_user</span>
                    <span className="font-semibold hidden xs:inline">Acheteur Sécurisé</span>
                    <span className="xs:hidden text-xs">Sécurisé</span>
                  </div>
                  <div className="flex items-center justify-center gap-1 sm:gap-2 text-blue-600 text-xs xs:text-sm">
                    <span className="material-icons text-xs sm:text-base">lock</span>
                    <span className="font-semibold hidden xs:inline">Paiement SSL</span>
                    <span className="xs:hidden text-xs">SSL</span>
                  </div>
                  <div className="flex items-center justify-center gap-1 sm:gap-2 text-orange-600 text-xs xs:text-sm">
                    <span className="material-icons text-xs sm:text-base">autorenew</span>
                    <span className="font-semibold hidden xs:inline">Retour 30 jours</span>
                    <span className="xs:hidden text-xs">30 jours</span>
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
