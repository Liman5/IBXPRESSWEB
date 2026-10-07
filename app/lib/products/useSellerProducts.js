"use client";

/**
 * IBXpress – Produits du vendeur connecté (client web).
 *
 * Une seule source de vérité : `/api/seller/products` (qui lit et écrit
 * `public.products` + `product_variants`). Le web et le mobile utilisent donc la
 * MÊME donnée : un produit créé ici apparaît dans le marketplace et sur mobile.
 *
 * Plus aucun produit n'est stocké dans le navigateur : le `localStorage` n'est
 * plus qu'un cache d'affichage pour les produits de démonstration.
 */

import { useCallback, useEffect, useState } from "react";

import { getFreshAccessToken } from "../auth/accessToken";
import { supabase } from "../supabaseClient";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export function isRealProductId(id) {
  return typeof id === "string" && UUID_RE.test(id);
}

async function authHeaders() {
  if (!supabase) return null;
  // Jeton FRAIS (renouvelé s'il était sur le point d'expirer) : évite les 401
  // injustifiés après une veille de l'onglet.
  const token = await getFreshAccessToken();
  if (!token) return null;
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
}

async function call(path, options = {}) {
  const headers = await authHeaders();
  if (!headers) return { ok: false, reason: "signed_out" };

  try {
    const response = await fetch(path, { ...options, headers });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
      const details = Array.isArray(payload?.details) ? payload.details.join(" · ") : "";
      return { ok: false, reason: `${payload?.error || `HTTP ${response.status}`}${details ? ` — ${details}` : ""}` };
    }
    return { ok: true, data: payload.data };
  } catch {
    return { ok: false, reason: "Serveur injoignable" };
  }
}

export function useSellerProducts() {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [notSeller, setNotSeller] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");

    const result = await call("/api/seller/products");

    if (!result.ok) {
      if (result.reason === "signed_out") setNeedsSignIn(true);
      else if (/compte vendeur|403/i.test(result.reason)) setNotSeller(true);
      else setError(result.reason);
      setProducts([]);
      setLoading(false);
      return;
    }

    setNeedsSignIn(false);
    setNotSeller(false);
    setProducts(result.data?.products ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Création / mise à jour : renvoie l'identifiant réel du produit. */
  const save = useCallback(
    async (productId, payload) => {
      const result = await call("/api/seller/products", {
        method: "POST",
        body: JSON.stringify({ ...payload, productId: productId ?? null }),
      });

      if (!result.ok) return { ok: false, message: result.reason };

      await refresh();
      return {
        ok: true,
        message: productId ? "Produit mis à jour." : "Produit publié dans le marketplace.",
        productId: result.data?.productId ?? productId ?? null,
      };
    },
    [refresh],
  );

  const remove = useCallback(
    async (productId) => {
      const result = await call(`/api/seller/products/${encodeURIComponent(productId)}`, {
        method: "DELETE",
      });
      if (!result.ok) return { ok: false, message: result.reason };

      await refresh();
      return { ok: true, message: "Produit supprimé." };
    },
    [refresh],
  );

  /** Publier / dépublier : c'est `is_active` qui décide de la présence au marché. */
  const toggleActive = useCallback(
    async (product) => {
      const result = await call("/api/seller/products", {
        method: "POST",
        body: JSON.stringify({
          productId: product.id,
          name: product.name,
          category: product.category,
          price: Number(product.price),
          oldPrice: product.old_price ?? null,
          stock: Number(product.stock ?? 0),
          description: product.description ?? null,
          subcategory: product.subcategory ?? null,
          sku: product.sku ?? null,
          isActive: product.is_active === false,
          deliveryDays: product.delivery_days ?? null,
          freeShipping: product.free_shipping === true,
          shippingCost: product.shipping_cost ?? 0,
          carouselAutoplay: product.carousel_autoplay !== false,
          tags: product.tags ?? [],
          attributes: product.attributes ?? {},
        }),
      });

      if (!result.ok) return { ok: false, message: result.reason };

      await refresh();
      return {
        ok: true,
        message: product.is_active === false ? "Produit republié." : "Produit masqué du marketplace.",
      };
    },
    [refresh],
  );

  return { products, loading, error, needsSignIn, notSeller, refresh, save, remove, toggleActive };
}
