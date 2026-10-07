"use client";

/**
 * IBXpress Web – devise d'AFFICHAGE : contexte global (React).
 *
 * PROBLÈME RÉSOLU : chaque écran formatait ses prix avec la devise DU PRODUIT
 * (`formatPrice(product.price, product.currency)`, donc « 5 000 FCFA »), et la
 * devise choisie dans les Paramètres n'avait aucun effet visible. Changer de
 * devise ne changeait donc rien aux prix affichés.
 *
 * RÈGLE : le **FCFA** est la devise de RÉFÉRENCE — tout est enregistré en FCFA
 * (produits, factures, commandes, portefeuille). La devise du profil
 * (`profiles.preferred_currency`) n'est qu'une devise d'AFFICHAGE : ce contexte
 * la diffuse à tout l'arbre et fournit un formateur qui CONVERTIT.
 *
 *   const { money } = useDisplayCurrency();
 *   money(5000)                  → « 8,02 $ »   (FCFA → devise choisie)
 *   money(2000, "USD")           → « 1 246 FCFA » (devise source explicite)
 *   money(null)                  → « — »
 *
 * Comme la valeur vit dans un contexte, changer la devise dans les Paramètres
 * met à jour IMMÉDIATEMENT tous les prix affichés, sans rechargement.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  BASE_CURRENCY,
  convertPrice,
  formatPrice,
  isSupportedCurrency,
  normalizeCurrency,
  readPreferredCurrency,
  rememberPreferredCurrency,
} from "./currency";
import { supabase } from "./supabaseClient";

const DisplayCurrencyContext = createContext(null);

export function DisplayCurrencyProvider({ children }) {
  const [currency, setCurrencyState] = useState(BASE_CURRENCY);

  /** Préférence mémorisée sur l'appareil : appliquée avant même la session. */
  useEffect(() => {
    const stored = readPreferredCurrency();
    if (stored) setCurrencyState(stored);
  }, []);

  /** `profiles.preferred_currency` fait foi dès que la session est connue. */
  useEffect(() => {
    if (!supabase) return undefined;
    let active = true;

    void (async () => {
      const { data: session } = await supabase.auth.getSession();
      const userId = session?.session?.user?.id ?? null;
      if (!userId || !active) return;

      const { data } = await supabase
        .from("profiles")
        .select("preferred_currency")
        .eq("id", userId)
        .maybeSingle();

      if (!active) return;
      // Avant la migration 63, la colonne est absente : la préférence de
      // l'appareil reste appliquée, aucune erreur n'est montrée.
      if (isSupportedCurrency(data?.preferred_currency)) {
        setCurrencyState(String(data.preferred_currency).toUpperCase());
        rememberPreferredCurrency(data.preferred_currency);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  /**
   * Change la devise d'affichage PARTOUT, immédiatement (mémoire + appareil).
   * L'enregistrement dans le profil reste à la charge de l'écran Paramètres.
   */
  const setCurrency = useCallback((next) => {
    const code = normalizeCurrency(next);
    setCurrencyState(code);
    rememberPreferredCurrency(code);
  }, []);

  /** Convertit un montant (FCFA par défaut) vers la devise d'affichage. */
  const convert = useCallback(
    (amount, sourceCurrency) => convertPrice(amount, sourceCurrency || BASE_CURRENCY, currency),
    [currency],
  );

  /** Convertit PUIS formate : « 8,02 $ », « 12 000 FCFA », « — » si invalide. */
  const money = useCallback(
    (amount, sourceCurrency) =>
      formatPrice(convertPrice(amount, sourceCurrency || BASE_CURRENCY, currency), currency),
    [currency],
  );

  const value = useMemo(
    () => ({ currency, setCurrency, convert, money }),
    [currency, setCurrency, convert, money],
  );

  return (
    <DisplayCurrencyContext.Provider value={value}>{children}</DisplayCurrencyContext.Provider>
  );
}

/**
 * Devise d'affichage + formateur converti.
 *
 * À utiliser dans tout composant qui montre un montant. Lève une erreur explicite
 * si le provider manque, plutôt que de retomber silencieusement sur le FCFA (ce
 * qui reproduirait exactement le bug corrigé ici).
 */
export function useDisplayCurrency() {
  const context = useContext(DisplayCurrencyContext);
  if (!context) {
    throw new Error(
      "useDisplayCurrency doit être utilisé sous <Providers> (app/providers.jsx), qui monte DisplayCurrencyProvider.",
    );
  }
  return context;
}
