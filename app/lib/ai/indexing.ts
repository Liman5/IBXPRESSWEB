/**
 * IBXpress – IBX AI Core : RÉINDEXATION SILENCIEUSE d'un produit (SERVEUR).
 *
 * POURQUOI
 *   Le vecteur d'un produit décrit sa FICHE (« Casque Bluetooth noir »). Dès que
 *   la fiche change, le vecteur devient faux : la recherche par proximité
 *   ramènerait alors un produit qui ne correspond plus. On réindexe donc le
 *   produit après modification.
 *
 * TROIS RÈGLES
 *   1. JAMAIS bloquant : enregistrer un produit ne doit pas dépendre de l'IA ;
 *   2. jamais bruyant : une panne d'IA n'affiche AUCUNE erreur au vendeur ;
 *   3. jamais un coût surprise : si l'IA est coupée, sans clé, ou le budget
 *      atteint, la fonction ne fait rien — et le motif reste visible dans le
 *      Centre de contrôle IA (journal `ai_usage_events`).
 */

import { indexProducts } from "./embeddings";
import type { AiServiceClient } from "./types";

/**
 * Programme la réindexation d'un produit, SANS attendre le résultat.
 *
 * À appeler après une création ou une modification de fiche produit. La fonction
 * ne renvoie rien et ne lève jamais : elle est conçue pour être appelée en
 * « fire and forget » depuis une route déjà occupée à répondre au vendeur.
 */
export function scheduleProductIndexing(supabase: AiServiceClient, productId: string): void {
  const id = String(productId ?? "").trim();
  if (id.length === 0) return;

  void (async () => {
    try {
      await indexProducts({ supabase, productIds: [id] });
    } catch (error) {
      console.warn(
        `[ai] réindexation du produit ${id} impossible :`,
        error instanceof Error ? error.message : error,
      );
    }
  })();
}
