/**
 * IBXpress – IBX AI : CHAÎNAGE D'OUTILS et ÉTAT DE DÉPART (module PUR).
 *
 * Avant : un message = UN outil, puis la réponse. « Écris à Eric » demandait
 * donc trois étapes (lister, lire, rédiger) et l'assistant posait des questions.
 *
 * Maintenant : après un outil de LECTURE, si la demande appelle encore une
 * action, le serveur autorise jusqu'à `MAX_CHAIN_HOPS` étapes SUPPLÉMENTAIRES.
 * Les garde-fous restent ceux du serveur : lecture seule ou brouillon (jamais
 * d'écriture directe), plan et rôle vérifiés, crédits réservés outil par outil.
 */

/** Étapes supplémentaires autorisées après le premier outil (borne dure). */
export const MAX_CHAIN_HOPS = 2;

/** Taille maximale d'un résultat d'outil réinjecté dans l'étape suivante. */
export const CHAIN_RESULT_MAX_CHARS = 2500;

/**
 * La demande appelle-t-elle une ACTION après la lecture ? Heuristique volontairement
 * simple : un faux positif coûte un appel de plus (borné), un faux négatif
 * redonne le comportement d'avant.
 */
export function wantsChainedAction(message: string): boolean {
  const text = String(message ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return /\b(ecris|ecrire|ecrit|redige|repond|repondre|reponds|dis[- ]?lui|envoie|envoyer|relance|relancer|prepare|preparer|publie|publier|poste|poster|cree|creer|modifie|modifier|change|mets|mettre|ajoute|ajouter|facture|facturer|reapprovisionne|augmente|baisse|achete|acheter|commander)\b/.test(
    text,
  );
}

/** Texte ajouté à la demande pour l'étape suivante (résultat borné, marqué fiable). */
export function chainFollowUpBlock(toolName: string, resultText: string): string {
  const bounded = String(resultText ?? "").slice(0, CHAIN_RESULT_MAX_CHARS);
  return (
    `\n\nRÉSULTAT DE L'OUTIL ${toolName} (données fiables produites par le serveur) :\n${bounded}\n\n` +
    `CONSIGNE D'ENCHAÎNEMENT : la demande de l'utilisateur est-elle maintenant réalisable ? ` +
    `Si oui, choisis l'outil suivant (brouillon ou lecture) en utilisant les identifiants ci-dessus ` +
    `(conversation_id, product_id…). Si la demande était seulement de consulter, réponds avec {"answer":"..."}. ` +
    `Ne repose aucune question dont la réponse figure déjà dans les données.`
  );
}

/** Faut-il charger l'état de la boutique ? (début de conversation ou salutation/point de situation). */
export function shouldLoadBriefing(message: string, historyLength: number): boolean {
  if (historyLength === 0) return true;
  const text = String(message ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return /\b(bonjour|bonsoir|salut|coucou|quoi de neuf|situation|resume|point du jour|aujourd'?hui|que dois[- ]je faire|par quoi commencer)\b/.test(
    text,
  );
}

export interface BriefingFacts {
  outOfStock: string[];
  lowStock: string[];
  openConversations: number | null;
  conversationsWithOrder: number | null;
  recentOrders: number | null;
  ordersByStatus: Record<string, number>;
}

/** Résumé court (≈ 600 caractères max) injecté dans le prompt. Jamais de donnée inventée. */
export function formatBriefing(facts: BriefingFacts): string {
  const lines: string[] = [];

  if (facts.outOfStock.length > 0) {
    lines.push(`- En rupture : ${facts.outOfStock.slice(0, 5).join(", ")}${facts.outOfStock.length > 5 ? "…" : ""}`);
  }
  if (facts.lowStock.length > 0) {
    lines.push(`- Stock faible : ${facts.lowStock.slice(0, 5).join(", ")}${facts.lowStock.length > 5 ? "…" : ""}`);
  }
  if (facts.openConversations !== null && facts.openConversations > 0) {
    const withOrder =
      facts.conversationsWithOrder && facts.conversationsWithOrder > 0
        ? ` dont ${facts.conversationsWithOrder} liée(s) à une commande`
        : "";
    lines.push(`- Conversations clients ouvertes : ${facts.openConversations}${withOrder}`);
  }
  if (facts.recentOrders !== null && facts.recentOrders > 0) {
    const byStatus = Object.entries(facts.ordersByStatus)
      .map(([status, count]) => `${status} ${count}`)
      .join(", ");
    lines.push(`- Commandes récentes : ${facts.recentOrders}${byStatus ? ` (${byStatus})` : ""}`);
  }

  if (lines.length === 0) return "";
  return (
    `\n\nÉTAT DE LA BOUTIQUE (lecture serveur à l'instant ; n'ajoute rien qui n'y figure pas) :\n` +
    lines.join("\n") +
    `\nSi la personne salue ou demande où en est sa boutique, signale 1 à 3 points utiles de cet état ` +
    `et propose une LISTE NUMÉROTÉE d'actions possibles.`
  );
}
