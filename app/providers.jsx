"use client";
import { useEffect } from "react";
import { Attribution } from "./components/affiliate/Links";
import { AuthProvider } from "./lib/AuthContext";
import { CartProvider } from "./lib/CartContext";
import { loadCurrencyRates } from "./lib/currency";
import { DisplayCurrencyProvider } from "./lib/useDisplayCurrency";
import { LiveFeatureProvider } from "./lib/live/featureFlag";

export default function Providers({ children, liveEnabled = false }) {
  /**
   * Taux de conversion réglés par l'administration IBXpress (migration 64).
   *
   * Chargés UNE fois par session, au niveau racine : tous les écrans qui affichent
   * un prix utilisent ainsi les mêmes taux que le reste de la plateforme. En cas
   * d'échec (hors ligne, migration non exécutée), les taux de référence du module
   * `lib/currency` restent appliqués : l'affichage n'est jamais bloqué.
   */
  useEffect(() => {
    void loadCurrencyRates();
  }, []);

  return (
    <AuthProvider>
        <Attribution/>
      <CartProvider>
        {/*
          Devise d'AFFICHAGE : montée ici pour que TOUS les prix du site (cartes
          produit, fiche, panier, commandes, facture du chat, portefeuille) suivent
          la devise choisie par l'utilisateur, et se mettent à jour dès qu'il la
          change dans ses Paramètres — sans rechargement.

          `LiveFeatureProvider` ne transporte qu'un booléen (LIVE_ENABLED) :
          aucun module LiveKit n'est importé par le reste du site.
        */}
        <DisplayCurrencyProvider>
          <LiveFeatureProvider enabled={liveEnabled}>{children}</LiveFeatureProvider>
        </DisplayCurrencyProvider>
      </CartProvider>
    </AuthProvider>
  );
}
