"use client";

/**
 * IBXpress – produits FAVORIS (web).
 *
 * Les identifiants sont conservés sur l'appareil (`ibx_favorites`), exactement
 * comme les produits récemment consultés (`ibx_recent`) : aucune donnée n'est
 * envoyée au serveur, aucune table n'est nécessaire. La fiche produit ajoute ou
 * retire le cœur, le profil relit la liste et l'affiche.
 */

import { useEffect, useState } from "react";

import { useMarketplaceCatalog } from "./useMarketplaceCatalog";

const KEY = "ibx_favorites";
const MAX = 24;
/** Événement émis quand un favori change (même onglet, autres composants). */
export const FAVORITES_EVENT = "favorites-updated";

/** Identifiants favoris, du plus récent au plus ancien. */
export function readFavoriteIds() {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(KEY) || "[]");
    return Array.isArray(parsed) ? parsed.map(String).slice(0, MAX) : [];
  } catch {
    return [];
  }
}

export function isFavorite(productId) {
  return readFavoriteIds().includes(String(productId));
}

/** Ajoute ou retire un favori ; renvoie le nouvel état. */
export function toggleFavorite(productId) {
  const id = String(productId ?? "");
  if (!id || typeof window === "undefined") return false;
  const current = readFavoriteIds();
  const exists = current.includes(id);
  const next = exists ? current.filter((item) => item !== id) : [id, ...current].slice(0, MAX);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    return exists;
  }
  window.dispatchEvent(new Event(FAVORITES_EVENT));
  return !exists;
}

/** État « favori » d'un produit, avec bascule immédiate. */
export function useFavoriteState(productId) {
  const [favorite, setFavorite] = useState(false);

  useEffect(() => {
    setFavorite(isFavorite(productId));
    const sync = () => setFavorite(isFavorite(productId));
    window.addEventListener(FAVORITES_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(FAVORITES_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [productId]);

  return { favorite, toggle: () => setFavorite(toggleFavorite(productId)) };
}

/**
 * Produits favoris résolus dans le catalogue réel : un produit retiré par son
 * vendeur n'apparaît plus (on n'affiche jamais une fiche fantôme).
 */
export function useFavoriteProducts(limit = 8) {
  const catalog = useMarketplaceCatalog();
  const [ids, setIds] = useState([]);

  useEffect(() => {
    const sync = () => setIds(readFavoriteIds());
    sync();
    window.addEventListener(FAVORITES_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(FAVORITES_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const products = ids
    .map((id) => catalog.products.find((product) => String(product.id) === id))
    .filter(Boolean)
    .slice(0, limit);

  return { products, ids, loading: catalog.products.length === 0 && ids.length > 0 };
}
