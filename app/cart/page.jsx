"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import MainLayout from "../components/layout/MainLayout";
import { convertPrice, formatPrice, RATES } from "../lib/currency";

export default function CartPage() {
  const [items, setItems] = useState([]);
  const [coupon, setCoupon] = useState("");
  const [couponApplied, setCouponApplied] = useState(false);
  const [currency, setCurrency] = useState("USD");

  useEffect(() => {
    const load = () => {
      try {
        const data = JSON.parse(localStorage.getItem("ibx_cart") || "[]");
        setItems(data);
      } catch {}
    };
    load();
    window.addEventListener("cart-updated", load);
    return () => window.removeEventListener("cart-updated", load);
  }, []);

  function save(next) {
    setItems(next);
    localStorage.setItem("ibx_cart", JSON.stringify(next));
    window.dispatchEvent(new Event("cart-updated"));
  }

  function updateQty(productId, qty) {
    save(items.map((i) => (i.productId === productId ? { ...i, qty: Math.max(1, qty) } : i)));
  }

  function removeItem(productId) {
    save(items.filter((i) => i.productId !== productId));
  }

  function applyCoupon() {
    if (coupon.trim().toUpperCase() === "IBX10") {
      setCouponApplied(true);
    } else {
      setCouponApplied(false);
    }
  }

  const subtotalUSD = items.reduce((s, i) => s + i.priceSnapshot * i.qty, 0);
  const discount = couponApplied ? subtotalUSD * 0.1 : 0;
  const shipping = subtotalUSD > 50 ? 0 : 4.99;
  const totalUSD = subtotalUSD - discount + shipping;
  const total = convertPrice(totalUSD, "USD", currency);

  const affiliateItems = items.filter((i) => i.source === "affiliate");
  const dropshipItems = items.filter((i) => i.source !== "affiliate");

  return (
    <MainLayout>
      <div className="max-w-7xl mx-auto px-4 py-8">
        <h1 className="text-2xl font-extrabold text-gray-900 mb-8 flex items-center gap-2">
          <span className="material-icons text-orange-500" aria-hidden="true">shopping_cart</span>
          Mon panier
          <span className="text-lg font-normal text-gray-400">({items.length} article{items.length > 1 ? "s" : ""})</span>
        </h1>

        {items.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 gap-6">
            <div className="w-24 h-24 bg-orange-50 rounded-full flex items-center justify-center">
              <span className="material-icons text-orange-300 text-5xl" aria-hidden="true">shopping_cart</span>
            </div>
            <div className="text-center">
              <h2 className="text-xl font-bold text-gray-900 mb-2">Votre panier est vide</h2>
              <p className="text-gray-500">Découvrez nos milliers de produits et commencez vos achats.</p>
            </div>
            <Link
              href="/dashboard"
              className="px-8 py-3 bg-orange-500 text-white font-bold rounded-full hover:bg-orange-600 transition-colors"
            >
              Explorer la marketplace
            </Link>
          </div>
        ) : (
          <div className="flex flex-col lg:flex-row gap-8">
            {/* Items list */}
            <div className="flex-1 flex flex-col gap-4">
              {/* Currency switcher */}
              <div className="flex items-center gap-2">
                <span className="text-sm text-gray-500 font-medium">Devise :</span>
                {Object.keys(RATES).map((c) => (
                  <button
                    key={c}
                    onClick={() => setCurrency(c)}
                    className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors ${
                      currency === c ? "bg-orange-500 text-white border-orange-500" : "border-gray-200 text-gray-600 hover:border-orange-300"
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>

              {/* Dropship items */}
              {dropshipItems.length > 0 && (
                <div>
                  <h2 className="text-sm font-bold text-gray-700 mb-3 flex items-center gap-2">
                    <span className="material-icons text-base text-blue-500" aria-hidden="true">local_shipping</span>
                    Livraison directe ({dropshipItems.length})
                  </h2>
                  <div className="flex flex-col gap-3">
                    {dropshipItems.map((item, idx) => (
                      <CartItem key={item.productId ?? item.id ?? idx} item={item} currency={currency} updateQty={updateQty} removeItem={removeItem} />
                    ))}
                  </div>
                </div>
              )}

              {/* Affiliate items */}
              {affiliateItems.length > 0 && (
                <div>
                  <h2 className="text-sm font-bold text-gray-700 mb-3 flex items-center gap-2">
                    <span className="material-icons text-base text-purple-500" aria-hidden="true">open_in_new</span>
                    Produits affiliés ({affiliateItems.length})
                  </h2>
                  <div className="flex flex-col gap-3">
                    {affiliateItems.map((item, idx) => (
                      <CartItem key={item.productId ?? item.id ?? idx} item={item} currency={currency} updateQty={updateQty} removeItem={removeItem} isAffiliate />
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Summary */}
            <div className="lg:w-80 shrink-0">
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 sticky top-20">
                <h2 className="font-bold text-gray-900 text-lg mb-6">Résumé</h2>

                {/* Coupon */}
                <div className="flex gap-2 mb-6">
                  <input
                    value={coupon}
                    onChange={(e) => setCoupon(e.target.value)}
                    placeholder="Code promo"
                    className="flex-1 px-4 py-2 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                  />
                  <button
                    onClick={applyCoupon}
                    className="px-4 py-2 bg-orange-500 text-white rounded-xl text-sm font-bold hover:bg-orange-600 transition-colors"
                  >
                    Appliquer
                  </button>
                </div>
                {couponApplied && (
                  <div className="flex items-center gap-2 bg-green-50 border border-green-200 text-green-700 rounded-xl p-2.5 text-sm mb-4">
                    <span className="material-icons text-base" aria-hidden="true">check_circle</span>
                    Code IBX10 : -10% appliqué !
                  </div>
                )}

                {/* Lines */}
                <div className="space-y-3 text-sm">
                  <div className="flex justify-between text-gray-600">
                    <span>Sous-total</span>
                    <span>{formatPrice(convertPrice(subtotalUSD, "USD", currency), currency)}</span>
                  </div>
                  {couponApplied && (
                    <div className="flex justify-between text-green-600">
                      <span>Réduction (-10%)</span>
                      <span>-{formatPrice(convertPrice(discount, "USD", currency), currency)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-gray-600">
                    <span>Livraison</span>
                    <span>{shipping === 0 ? <span className="text-green-600 font-semibold">Gratuite</span> : formatPrice(convertPrice(shipping, "USD", currency), currency)}</span>
                  </div>
                  {subtotalUSD < 50 && (
                    <p className="text-xs text-gray-400">Ajoutez {formatPrice(convertPrice(50 - subtotalUSD, "USD", currency), currency)} pour bénéficier de la livraison gratuite</p>
                  )}
                </div>

                <div className="border-t border-gray-100 mt-4 pt-4 flex justify-between font-extrabold text-gray-900">
                  <span>Total</span>
                  <span className="text-orange-500">{formatPrice(total, currency)}</span>
                </div>

                <button className="w-full mt-6 py-3 bg-orange-500 hover:bg-orange-600 text-white font-bold rounded-xl transition-colors flex items-center justify-center gap-2">
                  <span className="material-icons text-base" aria-hidden="true">lock</span>
                  Passer la commande
                </button>

                <div className="flex items-center justify-center gap-2 mt-4 text-xs text-gray-400">
                  <span className="material-icons text-sm" aria-hidden="true">verified_user</span>
                  Paiement 100% sécurisé
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </MainLayout>
  );
}

function CartItem({ item, currency, updateQty, removeItem, isAffiliate }) {
  const price = convertPrice(item.priceSnapshot, item.currency || "USD", currency);
  const total = price * item.qty;

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-4 flex gap-4 hover:shadow-md transition-shadow">
      <Link href={`/marketplace/product/${item.productId}`} className="shrink-0">
        <img
          src={item.image || "https://via.placeholder.com/80"}
          alt={item.title}
          className="w-20 h-20 object-cover rounded-xl bg-gray-50"
        />
      </Link>
      <div className="flex-1 min-w-0">
        <Link href={`/marketplace/product/${item.productId}`} className="text-sm font-semibold text-gray-800 hover:text-orange-500 line-clamp-2 block">
          {item.title}
        </Link>
        <div className="flex items-center gap-2 mt-1">
          <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">{item.category}</span>
          {isAffiliate && (
            <span className="text-xs px-2 py-0.5 rounded-full bg-purple-100 text-purple-600">Affilié</span>
          )}
        </div>
        <div className="flex items-center justify-between mt-3">
          {isAffiliate ? (
            <a
              href={item.affiliateUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-purple-600 font-semibold flex items-center gap-1 hover:underline"
            >
              Acheter sur le site vendeur
              <span className="material-icons text-sm" aria-hidden="true">open_in_new</span>
            </a>
          ) : (
            <div className="flex items-center gap-2">
              <button
                onClick={() => updateQty(item.productId, item.qty - 1)}
                className="w-7 h-7 rounded-full border border-gray-200 flex items-center justify-center hover:bg-gray-100 transition-colors"
              >
                <span className="material-icons text-base" aria-hidden="true">remove</span>
              </button>
              <span className="text-sm font-bold text-gray-800 w-6 text-center">{item.qty}</span>
              <button
                onClick={() => updateQty(item.productId, item.qty + 1)}
                className="w-7 h-7 rounded-full border border-gray-200 flex items-center justify-center hover:bg-gray-100 transition-colors"
              >
                <span className="material-icons text-base" aria-hidden="true">add</span>
              </button>
            </div>
          )}
          <div className="flex items-center gap-3">
            <span className="font-extrabold text-orange-500">{formatPrice(total, currency)}</span>
            <button
              onClick={() => removeItem(item.productId)}
              className="w-8 h-8 rounded-full hover:bg-red-50 flex items-center justify-center transition-colors"
            >
              <span className="material-icons text-base text-red-400" aria-hidden="true">delete</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
