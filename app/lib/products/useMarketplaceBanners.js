"use client";

/**
 * IBXpress – bannières du marketplace et produits sponsorisés (client web).
 *
 * Lecture PUBLIQUE de `/api/marketplace/banners` : les bannières diffusées par
 * l'administration et les campagnes vendeurs validées y sont déjà filtrées
 * (actives et dans leur période). En cas d'échec, on renvoie du vide : l'interface
 * n'invente jamais de publicité.
 */

import { useEffect, useState } from "react";

export function useMarketplaceBanners() {
  const [state, setState] = useState({
    banners: {},
    sponsoredProductIds: [],
    loading: true,
  });

  useEffect(() => {
    let active = true;

    void (async () => {
      try {
        const response = await fetch("/api/marketplace/banners", { cache: "no-store" });
        const payload = await response.json();
        if (!active) return;
        setState({
          banners: payload?.data?.banners ?? {},
          sponsoredProductIds: payload?.data?.sponsoredProductIds ?? [],
          loading: false,
        });
      } catch {
        if (active) setState({ banners: {}, sponsoredProductIds: [], loading: false });
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  /** Bannières d'un emplacement (liste vide si aucune). */
  const bannersAt = (placement) => state.banners[placement] ?? [];

  return { ...state, bannersAt };
}

export default useMarketplaceBanners;
