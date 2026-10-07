"use client";

/**
 * IBXpress – Livraison : sélecteur de liste AVEC RECHERCHE.
 *
 * Pourquoi ce composant : un `<select>` natif ne convient pas aux listes du
 * catalogue (186 pays, des dizaines de villes). Il faut y faire défiler des
 * centaines de lignes, l'affichage est tronqué et il n'existe AUCUN bouton de
 * recherche. Ici :
 *   * un bouton qui montre la sélection RÉELLE (aucune valeur inventée) ;
 *   * un panneau avec champ de recherche — accents et casse ignorés ;
 *   * navigation clavier (↑ ↓ Entrée Échap) et fermeture au clic extérieur ;
 *   * « Aucun résultat » plutôt qu'une liste vide silencieuse.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

export interface SearchSelectOption {
  value: string;
  label: string;
  /** Précision affichée à droite (région, code pays, code de zone…). */
  hint?: string | null;
  /** Texte cherché mais non affiché (code, ancien libellé…). */
  keywords?: string | null;
}

interface Props {
  label: string;
  value: string;
  options: SearchSelectOption[];
  onChange: (value: string) => void;
  /** Affiché quand rien n'est sélectionné. */
  placeholder?: string;
  searchPlaceholder?: string;
  /** Entrée « aucune valeur » en tête de liste (ex. « Choisir ma ville »). */
  emptyOptionLabel?: string;
  disabled?: boolean;
  /** Note sous le champ (aide, avertissement). */
  hint?: string;
}

/** Minuscules + accents retirés : « Bénin » se trouve en tapant « benin ». */
export function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export default function SearchSelect({
  label,
  value,
  options,
  onChange,
  placeholder = "Sélectionner…",
  searchPlaceholder = "Rechercher…",
  emptyOptionLabel,
  disabled = false,
  hint,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  const selected = options.find((option) => option.value === value) ?? null;

  const filtered = useMemo(() => {
    const needle = normalizeSearch(query);
    if (needle.length === 0) return options;
    return options.filter((option) =>
      normalizeSearch(`${option.label} ${option.hint ?? ""} ${option.keywords ?? ""}`).includes(
        needle,
      ),
    );
  }, [options, query]);

  /** Fermeture au clic extérieur : le panneau ne reste jamais ouvert à l'écran. */
  useEffect(() => {
    if (!open) return undefined;
    function onPointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  /** Le champ de recherche prend le focus dès l'ouverture. */
  useEffect(() => {
    if (open) searchRef.current?.focus();
    else setQuery("");
  }, [open]);

  /** L'option active reste visible (navigation au clavier). */
  useEffect(() => {
    if (!open) return;
    const node = listRef.current?.children[activeIndex] as HTMLElement | undefined;
    node?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open, filtered.length]);

  function openPanel() {
    if (disabled) return;
    const current = filtered.findIndex((option) => option.value === value);
    setActiveIndex(current >= 0 ? current : 0);
    setOpen(true);
  }

  function choose(optionValue: string) {
    onChange(optionValue);
    setOpen(false);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) => Math.min(current + 1, Math.max(filtered.length - 1, 0)));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => Math.max(current - 1, 0));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const option = filtered[activeIndex];
      if (option) choose(option.value);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <label className="block text-xs font-semibold text-gray-600 mb-1">{label}</label>

      <button
        type="button"
        onClick={() => (open ? setOpen(false) : openPanel())}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`w-full flex items-center gap-2 border rounded-xl px-3 py-2.5 text-sm text-left transition-colors focus:outline-none focus:ring-2 focus:ring-orange-400 ${
          disabled
            ? "bg-gray-50 text-gray-400 border-gray-100"
            : "border-gray-200 hover:bg-gray-50"
        }`}
      >
        <span className="material-icons text-base text-gray-400 shrink-0" aria-hidden="true">
          search
        </span>
        <span className={`flex-1 truncate ${selected ? "text-gray-800" : "text-gray-400"}`}>
          {selected ? selected.label : placeholder}
        </span>
        {selected?.hint && (
          <span className="text-[11px] text-gray-400 shrink-0">{selected.hint}</span>
        )}
        <span className="material-icons text-base text-gray-400 shrink-0" aria-hidden="true">
          {open ? "expand_less" : "expand_more"}
        </span>
      </button>

      {open && (
        <div className="absolute z-20 mt-1 w-full bg-white border border-gray-200 rounded-xl shadow-lg overflow-hidden">
          <div className="p-2 border-b border-gray-100">
            <input
              ref={searchRef}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={onKeyDown}
              placeholder={searchPlaceholder}
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>

          <ul ref={listRef} role="listbox" className="max-h-64 overflow-y-auto py-1">
            {emptyOptionLabel && query.trim().length === 0 && (
              <li>
                <button
                  type="button"
                  onClick={() => choose("")}
                  className="w-full text-left px-3 py-2 text-sm text-gray-500 hover:bg-gray-50"
                >
                  {emptyOptionLabel}
                </button>
              </li>
            )}

            {filtered.length === 0 ? (
              <li className="px-3 py-3 text-sm text-gray-500">
                {query.trim().length === 0
                  ? "Aucune valeur disponible."
                  : `Aucun résultat pour « ${query.trim()} ».`}
              </li>
            ) : (
              filtered.map((option, index) => {
                const isSelected = option.value === value;
                return (
                  <li key={option.value}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => choose(option.value)}
                      className={`w-full flex items-center gap-2 text-left px-3 py-2 text-sm ${
                        index === activeIndex ? "bg-orange-50" : ""
                      } ${isSelected ? "font-bold text-orange-700" : "text-gray-700"}`}
                    >
                      <span className="flex-1 truncate">{option.label}</span>
                      {option.hint && (
                        <span className="text-[11px] text-gray-400 shrink-0">{option.hint}</span>
                      )}
                      {isSelected && (
                        <span className="material-icons text-base text-orange-500" aria-hidden="true">
                          check
                        </span>
                      )}
                    </button>
                  </li>
                );
              })
            )}
          </ul>

          <p className="px-3 py-1.5 text-[11px] text-gray-400 border-t border-gray-100 bg-gray-50/60">
            {`${filtered.length} sur ${options.length}`}
          </p>
        </div>
      )}

      {hint && <p className="mt-1 text-[11px] text-gray-500">{hint}</p>}
    </div>
  );
}
