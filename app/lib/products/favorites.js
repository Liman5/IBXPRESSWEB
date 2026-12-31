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
import { fetchCatalogProductById } from "./marketplaceCatalog";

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
  if(!exists)void import("../../components/benefits/Smart").then(m=>m.signal("favorite",id,"favorite")).catch(()=>{});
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

/**
 * TOUS les favoris, y compris ceux qui ne sont plus publics.
 *
 * Le catalogue ne contient QUE les produits publics (image + vendeur approuvé +
 * stock, voir `./visibility.js`). Un favori devenu rupture / sans image / d'une
 * boutique suspendue est donc relu PAR SON IDENTIFIANT : il reste affiché avec un
 * badge « Indisponible » au lieu de disparaître sans explication.
 *
 * Un produit réellement supprimé (ou retiré de la vente) donne `product: null` :
 * la page affiche alors une carte « Produit retiré ».
 */
export function useAllFavoriteProducts() {
  const catalog = useMarketplaceCatalog();
  const [ids, setIds] = useState([]);
  const [loaded, setLoaded] = useState({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);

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

  const catalogIds = catalog.products.map((product) => String(product.id));
  const missing = ids.filter((id) => !catalogIds.includes(id) && !(id in loaded));
  const missingKey = missing.join("|");

  useEffect(() => {
    if (catalog.loading || missingKey.length === 0) return undefined;

    let active = true;
    setPending(true);

    void Promise.all(
      missingKey.split("|").map(async (id) => {
        try {
          const value = await fetchCatalogProductById(id);
          return [
            id,
            value
              ? { product: value.product, available: value.publiclyVisible, blockers: value.blockers }
              : null,
          ];
        } catch {
          return [id, null];
        }
      }),
    )
      .then((entries) => {
        if (!active) return;
        setLoaded((previous) => ({ ...previous, ...Object.fromEntries(entries) }));
        setError(null);
      })
      .catch((loadError) => {
        if (!active) return;
        setError(
          loadError instanceof Error ? loadError.message : "Favoris momentanément indisponibles.",
        );
      })
      .finally(() => {
        if (active) setPending(false);
      });

    return () => {
      active = false;
    };
  }, [catalog.loading, missingKey]);

  const items = ids
    .map((id) => {
      const product = catalog.products.find((entry) => String(entry.id) === id);
      if (product) return { id, product, available: true, blockers: [] };

      const entry = loaded[id];
      if (entry === undefined) return null; // pas encore lu
      if (entry === null) return { id, product: null, available: false, blockers: ["missing"] };
      return {
        id,
        product: entry.product,
        available: entry.available,
        blockers: entry.blockers ?? [],
      };
    })
    .filter(Boolean);

  return {
    items,
    ids,
    loading: (catalog.loading || pending) && items.length === 0,
    error,
  };
}
