"use client";

/**
 * IBXpress – Hook du catalogue marketplace (web).
 *
 * Un seul chargement par session (cache mémoire partagé) : les pages Marché,
 * Catégorie, Fiche produit et Comparateur reçoivent les MÊMES données, celles de
 * la base. En cas d'échec ou de base vide, le catalogue de démonstration est
 * renvoyé avec `source: "demo"` pour que l'interface signale honnêtement l'état.
 */

import { useEffect, useState } from "react";

import { getSellerById, mockProducts, mockSellers } from "../mockMarketplace";
import {
  CATALOG_SOURCES,
  demoCatalog,
  fetchCatalogFromDatabase,
} from "./marketplaceCatalog";

let cache = null;
let pending = null;

function readCache() {
  return cache ?? { products: mockProducts, sellers: mockSellers, source: CATALOG_SOURCES.DEMO, error: null };
}

/** Force un rechargement (après publication d'un produit par exemple). */
export function invalidateCatalog() {
  cache = null;
  pending = null;
}

export function useMarketplaceCatalog() {
  const [state, setState] = useState(() => ({
    ...readCache(),
    loading: cache === null,
  }));

  useEffect(() => {
    let active = true;

    if (cache) {
      setState({ ...cache, loading: false });
      return () => {
        active = false;
      };
    }

    if (!pending) {
      pending = fetchCatalogFromDatabase().then((result) => {
        // Base injoignable ou vide : on garde le catalogue de démonstration, mais
        // signalé comme tel (jamais présenté comme des données réelles).
        cache =
          result.source === CATALOG_SOURCES.DATABASE && result.products.length > 0
            ? result
            : { ...demoCatalog(), error: result.error };
        pending = null;
        return cache;
      });
    }

    void pending.then((result) => {
      if (active) setState({ ...result, loading: false });
    });

    return () => {
      active = false;
    };
  }, []);

  return {
    products: state.products,
    sellers: state.sellers,
    source: state.source,
    error: state.error,
    loading: state.loading,
    isDemo: state.source !== CATALOG_SOURCES.DATABASE,
    /** Résolution d'un vendeur à partir du catalogue chargé. */
    sellerOf: (sellerId) =>
      (state.sellers ?? []).find((seller) => seller.id === sellerId) ??
      getSellerById(sellerId) ??
      null,
  };
}
