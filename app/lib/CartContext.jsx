"use client";
import { createContext, useContext, useEffect, useMemo, useState } from "react";

const CartContext = createContext();

export function CartProvider({ children }) {
  const [items, setItems] = useState([]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("ibx_cart");
      if (saved) setItems(JSON.parse(saved));
    } catch {}
  }, []);

  useEffect(() => {
    localStorage.setItem("ibx_cart", JSON.stringify(items));
  }, [items]);

  const addItem = (product, qty = 1) => {
    setItems((prev) => {
      const i = prev.findIndex((p) => p.productId === product.id);
      let next;
      if (i >= 0) {
        const copy = [...prev];
        copy[i] = { ...copy[i], qty: copy[i].qty + qty };
        next = copy;
      } else {
        next = [
          ...prev,
          {
            productId: product.id,
            title: product.title || product.name,
            image: product.images?.[0] || product.image,
            priceSnapshot: product.price,
            currency: product.currency || "XOF",
            source: product.source || "dropship",
            category: product.category || "Général",
            affiliateUrl: product.affiliateUrl || null,
            qty,
          },
        ];
      }
      setTimeout(() => window.dispatchEvent(new Event("cart-updated")), 0);
      return next;
    });
  };

  const updateQty = (productId, qty) => {
    setItems((prev) => {
      const next = prev.map((it) =>
        it.productId === productId ? { ...it, qty: Math.max(1, Number(qty) || 1) } : it
      );
      setTimeout(() => window.dispatchEvent(new Event("cart-updated")), 0);
      return next;
    });
  };

  const removeItem = (productId) => {
    setItems((prev) => {
      const next = prev.filter((p) => p.productId !== productId);
      setTimeout(() => window.dispatchEvent(new Event("cart-updated")), 0);
      return next;
    });
  };

  const clearCart = () => {
    setItems([]);
    setTimeout(() => window.dispatchEvent(new Event("cart-updated")), 0);
  };

  const subtotal = useMemo(
    () => items.reduce((s, it) => s + it.priceSnapshot * it.qty, 0),
    [items]
  );

  const addToCart = addItem;
  const value = { items, addItem, addToCart, updateQty, removeItem, clearCart, subtotal };
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  return useContext(CartContext);
}
