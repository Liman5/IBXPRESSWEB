"use client";

/**
 * IBXpress – Composition d'une page (côté client).
 *
 * L'ordre, les noms et l'activation des sections viennent de la base : la page
 * n'impose plus AUCUN ordre. Si la lecture échoue (réseau, migration absente),
 * la composition par défaut est utilisée : la page ne peut pas devenir vide.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { defaultSections } from "./sectionTypes";

export function usePageSections(page = "home", ref = "") {
  const [sections, setSections] = useState(() => defaultSections(page));
  const [categoryImages, setCategoryImages] = useState({});
  const [state, setState] = useState({ loading: true, available: true, notice: null });
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    const query = ref ? `?ref=${encodeURIComponent(ref)}` : "";
    try {
      const response = await fetch(`/api/pages/${page}${query}`, { cache: "no-store" });
      const payload = await response.json().catch(() => null);
      const rows = payload?.data?.sections;
      if (!mounted.current) return;

      if (Array.isArray(rows) && rows.length > 0) {
        setSections(rows);
      } else if (Array.isArray(rows)) {
        // La page a réellement été vidée par l'administration : on respecte ce
        // choix (aucune section), on n'impose pas la composition par défaut.
        setSections([]);
      }
      setState({
        loading: false,
        available: payload?.data?.available !== false,
        notice: payload?.data?.notice ?? null,
      });
      setCategoryImages(payload?.data?.categoryImages ?? {});
    } catch {
      if (!mounted.current) return;
      setSections(defaultSections(page));
      setState({ loading: false, available: false, notice: null });
    }
  }, [page, ref]);

  useEffect(() => {
    load();
  }, [load]);

  return { sections, categoryImages, ...state, reload: load };
}

export default usePageSections;
