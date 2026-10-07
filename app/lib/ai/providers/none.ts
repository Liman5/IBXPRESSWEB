/**
 * IBXpress – IBX AI Core : fournisseur « aucun » (SERVEUR UNIQUEMENT).
 *
 * POURQUOI CE FICHIER EXISTE
 *   Le pire comportement possible serait une absence silencieuse : un nom de
 *   fournisseur mal orthographie, une configuration vide, et l'application qui
 *   « ferait semblant ». Cet adaptateur rend le cas « aucune IA disponible »
 *   EXPLICITE : toute demande qui lui parvient est refusee avec un motif lisible.
 *
 * Il n'est jamais propose au routage (aucune capacite) et n'a aucune cle.
 */

import { AI_PROVIDERS } from "../constants";
import { skippedResult, type AiProviderAdapter, type ProviderCallResult } from "./types";

export const NO_PROVIDER_REASON =
  "Aucun fournisseur d'IA n'est configuré : renseignez au moins une clé API sur le serveur.";

export const noneAdapter: AiProviderAdapter = {
  name: AI_PROVIDERS.NONE,
  label: "Aucun fournisseur",
  capabilities: [],
  requiredEnvKeys: [],
  defaultModels: {},

  apiKey(): string | null {
    return null;
  },

  async completeText(): Promise<ProviderCallResult> {
    return skippedResult(NO_PROVIDER_REASON);
  },
};
