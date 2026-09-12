/**
 * IBXpress – Livraison : registre des transporteurs (§31).
 *
 * SERVEUR UNIQUEMENT. `getPartnerProvider(code)` renvoie l'adapter correspondant :
 *  - « manual » → ManualProvider (seul mode réellement disponible) ;
 *  - tout autre code → UnavailableProvider (jamais de données inventées).
 *
 * Aucune variable d'environnement n'est requise aujourd'hui : dès qu'un
 * partenaire réel disposera d'une API, son adapter sera enregistré ici.
 */

import { ManualProvider, UnavailableProvider } from "./adapters";
import type { DeliveryProviderAdapter } from "./types";

const manual = new ManualProvider();

export function getPartnerProvider(code: string): DeliveryProviderAdapter {
  const normalized = (code ?? "").trim().toLowerCase();

  if (normalized === "manual" || normalized.length === 0) return manual;

  // Un partenaire déclaré en base mais sans adapter déployé reste explicitement
  // non configuré : l'application ne prétend jamais qu'il fonctionne.
  return new UnavailableProvider(normalized);
}

export function isPartnerImplemented(code: string): boolean {
  const normalized = (code ?? "").trim().toLowerCase();
  return normalized === "manual" || normalized.length === 0;
}

export function describePartnerStatus(provider: DeliveryProviderAdapter): string {
  if (provider.configured && provider.manual) {
    return "Aucune API partenaire : devis et statuts saisis manuellement, aucune donnée automatisée.";
  }
  if (provider.configured) {
    return `Partenaire « ${provider.code} » connecté par API.`;
  }
  return `Partenaire « ${provider.code} » non configuré : aucune intégration réelle n'est branchée.`;
}

export { ManualProvider, UnavailableProvider };
