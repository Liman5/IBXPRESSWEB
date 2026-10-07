"use client";

/**
 * IBXpress – L'idée qui défile dans la barre de recherche PRINCIPALE.
 *
 * POURQUOI ICI (et non dans la fenêtre de recherche)
 *   Les propositions doivent se voir SANS rien ouvrir : c'est la barre de
 *   recherche elle-même qui doit donner envie. Elles défilent donc UNE PAR UNE,
 *   en guise de texte indicatif de la barre.
 *
 * Aucun appel réseau : les phrases viennent de `searchAssist.ts` (liste pure,
 * testée). Ce hook ne fait que faire tourner l'index.
 */

import { useEffect, useState } from "react";
import { SEARCH_IDEAS } from "../../lib/ai/searchAssist";

/** Idée courante, renouvelée à intervalle régulier. */
export function useRotatingSearchIdea(intervalMs = 2600, fallback = "Rechercher un produit…") {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (SEARCH_IDEAS.length <= 1) return undefined;
    const timer = setInterval(
      () => setIndex((current) => (current + 1) % SEARCH_IDEAS.length),
      intervalMs,
    );
    return () => clearInterval(timer);
  }, [intervalMs]);

  return SEARCH_IDEAS[index] ?? fallback;
}

export default useRotatingSearchIdea;

/**
 * Écran étroit (téléphone) : le texte indicatif doit être COURT, sinon il est
 * coupé. `true` = écran compact. Vrai par défaut au serveur pour éviter d'abord
 * d'afficher la version longue puis de la raccourcir.
 */
export function useCompactScreen(maxWidthPx = 640) {
  const [compact, setCompact] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    const query = window.matchMedia(`(max-width: ${maxWidthPx}px)`);
    const update = () => setCompact(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [maxWidthPx]);

  return compact;
}

/** Texte indicatif adapté : court sur téléphone, explicite sur ordinateur. */
export function searchIdeaPlaceholder(idea, compact) {
  const clean = String(idea ?? "").trim();
  if (clean.length === 0) return "Rechercher un produit…";
  return compact ? clean : `Essayez : « ${clean} »`;
}

