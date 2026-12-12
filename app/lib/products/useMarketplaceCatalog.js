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

import { getSellerById } from "../mockMarketplace";
import {
  CATALOG_SOURCES,
  demoCatalog,
  fetchCatalogFromDatabase,
} from "./marketplaceCatalog";

let revisionId=0;
let cache = null;
let pending = null;

/**
 * État initial : catalogue **vide** pendant la lecture de la base.
 *
 * Avant, l'état initial était le catalogue de DÉMONSTRATION : la page affichait
 * des produits fictifs pendant ~1 s, puis les remplaçait par les vrais — ce qui
 * donnait l'impression d'un rechargement (et montrait de faux prix/notes).
 * Le repli de démonstration n'intervient plus QUE si la base est injoignable ou
 * ne contient aucun produit publié (voir `pending` ci-dessous).
 */
function readCache() {
  return (
    cache ?? {
      products: [],
      sellers: [],
      source: null,
      error: null,
    }
  );
}

/** Force un rechargement (après publication d'un produit par exemple). */
export function invalidateCatalog() {
  revisionId++;
  cache = null;
  if(typeof window!=='undefined')window.dispatchEvent(new Event('ibx-products'));
  pending = null;
}

/**
 * Mode démonstration FORCÉ : `?demo=1` dans l'adresse (ex. `/dashboard?demo=1`).
 *
 * Sert à MONTRER la mise en page (grilles, rayons, promotions) quand la base
 * contient encore peu ou pas de produits. Les articles sont alors ceux de la
 * vitrine de démonstration (photos réelles) et la page le signale clairement :
 * rien n'est présenté comme un produit réel.
 */
function isDemoForced() {
  if (typeof window === "undefined") return false;
  try {
    return new URLSearchParams(window.location.search).get("demo") === "1";
  } catch {
    return false;
  }
}
/**
 * Seuil de complément : en dessous de ce nombre de produits RÉELS, la vitrine de
 * démonstration vient compléter la page pour qu'on puisse juger la mise en page.
 *
 * Aucune confusion possible : chaque article de démonstration porte un badge
 * « Démo », la page l'annonce en haut, et il n'est pas commandable. Dès que la
 * base atteint ce seuil, la vitrine de démonstration n'est plus utilisée du tout.
 */
const DEMO_FILL_THRESHOLD = 12;

/**
 * Vitrine de démonstration servie par l'API (`/api/demo/catalog`) : de VRAIS
 * produits (photos, titres, notes) issus de fakeStoreApi.
 * En cas d'indisponibilité, on renvoie une liste vide : le repli local prend
 * alors le relais et la page ne casse pas.
 */
async function fetchDemoCatalogFromApi() {
  try {
    const response = await fetch("/api/demo/catalog", { cache: "no-store" });
    const payload = await response.json().catch(() => null);
    const products = payload?.data?.products;
    return Array.isArray(products) ? products : [];
  } catch {
    return [];
  }
}

export function useMarketplaceCatalog() {
  const [revision,refresh]=useState(0);
  useEffect(()=>{const reload=()=>refresh(n=>n+1);window.addEventListener("ibx-products",reload);return ()=>window.removeEventListener("ibx-products",reload)},[]);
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
      const version=revisionId;
      pending = (async () => {
        // 1. Mode démonstration demandé explicitement : on ne lit pas la base.
        if (isDemoForced()) {
          const products = await fetchDemoCatalogFromApi();
          const fallback = demoCatalog();
          return { ...fallback, products: products.length > 0 ? products : fallback.products };
        }

        // 2. Base renseignée : c'est elle qui fait autorité, rien d'autre.
        const result = await fetchCatalogFromDatabase();
        if (result.source === CATALOG_SOURCES.DATABASE && result.products.length > 0) {
          return result;
        }

        // 3. Base vide ou incomplète : on complète l'espace avec de VRAIS
        //    produits (photos et titres réels) pour pouvoir juger la mise en page.
        //    Ils restent marqués « démonstration » et ne sont pas commandables.
        const demoProducts = await fetchDemoCatalogFromApi();
        const fallback = demoCatalog();

        // Base vide : la vitrine de démonstration EST le catalogue (source demo).
        if (result.source !== CATALOG_SOURCES.DATABASE || result.products.length === 0) {
          return {
            ...fallback,
            products: demoProducts.length > 0 ? demoProducts : fallback.products,
            error: result.error,
          };
        }

        // Base faiblement remplie : les produits réels d'abord, puis la
        // démonstration pour compléter (chaque article de démo est badgé).
        if (result.products.length < DEMO_FILL_THRESHOLD && demoProducts.length > 0) {
          const realIds = new Set(result.products.map((product) => String(product.id)));
          const extra = demoProducts.filter((product) => !realIds.has(String(product.id)));
          return {
            ...result,
            products: [...result.products, ...extra],
            demoCount: extra.length,
          };
        }

        return result;
      })().then((value) => {
        if(version!==revisionId)return value;
        cache = value;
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
  }, [revision]);

  return {
    products: state.products,
    sellers: state.sellers,
    source: state.source,
    error: state.error,
    loading: state.loading,
    // « Démonstration » seulement si le repli est réellement affiché — jamais
    // pendant le chargement (sinon un bandeau d'alerte apparaissait à tort).
    isDemo: state.source === CATALOG_SOURCES.DEMO,
    /**
     * Nombre d'articles de DÉMONSTRATION ajoutés pour compléter une base encore
     * peu remplie (ils sont badgés « Démo » et ne sont pas commandables).
     */
    demoCount: state.demoCount ?? 0,
    /** La page contient-elle des articles de démonstration, quelle qu'en soit la raison ? */
    hasDemo: state.source === CATALOG_SOURCES.DEMO || (state.demoCount ?? 0) > 0,
    /** Résolution d'un vendeur à partir du catalogue chargé. */
    sellerOf: (sellerId) =>
      (state.sellers ?? []).find((seller) => seller.id === sellerId) ??
      getSellerById(sellerId) ??
      null,
  };
}
