"use client";

/**
 * IBXpress – Live shopping : drapeau d'activation cote interface.
 *
 * Ce module ne contient AUCUN code LiveKit (ni client ni serveur) : il ne fait
 * que propager un booléen lu par le serveur (`LIVE_ENABLED`) au travers de
 * l'arbre React. Les ecrans `/live` restent dans des chunks separes, charges
 * uniquement quand on les ouvre.
 */

import { createContext, useContext } from "react";

const LiveFeatureContext = createContext(false);

export function LiveFeatureProvider({ enabled = false, children }) {
  return (
    <LiveFeatureContext.Provider value={enabled === true}>
      {children}
    </LiveFeatureContext.Provider>
  );
}

/** Le live est-il actif pour cette requete ? (false par defaut) */
export function useLiveEnabled() {
  return useContext(LiveFeatureContext);
}
