/**
 * IBXpress – Chat : suggestions de réponses (PUR, testable).
 *
 * Objectif : ne pas laisser l'acheteur devant une page blanche, et faire gagner
 * du temps au vendeur qui répond dix fois par jour aux mêmes questions.
 *
 * Règles :
 *   * les suggestions sont DÉTERMINISTES — construites à partir du contexte
 *     (côté, produit, dernière question posée). Aucun service externe, aucune
 *     génération inventée ;
 *   * elles ne sont jamais envoyées toutes seules : un clic REMPLIT le champ de
 *     saisie, la personne reste libre de modifier puis d'envoyer ;
 *   * elles restent utiles aux deux côtés : demander (acheteur) / répondre
 *     (vendeur), y compris pour proposer une facture ou une livraison.
 */

import type { ChatSenderRole } from "./types";

export interface ChatSuggestion {
  /** Identifiant stable (clé d'affichage et de test). */
  id: string;
  /** Texte du bouton (court). */
  label: string;
  /** Texte inséré dans le champ de saisie (jamais envoyé automatiquement). */
  text: string;
  /** Groupe d'affichage : `ask` (question), `answer` (réponse), `deal` (vente). */
  kind: "ask" | "answer" | "deal";
}

export interface SuggestionContext {
  /** Côté de la personne qui écrit. */
  side: ChatSenderRole;
  /** Nom du produit de la conversation, s'il y en a un. */
  productName?: string | null;
  /** Une commande est déjà liée à ce fil. */
  hasOrder?: boolean;
  /** Une facture a déjà été envoyée dans ce fil. */
  hasInvoice?: boolean;
  /** Le fil contient au moins un message (sinon on propose une ouverture). */
  hasMessages?: boolean;
  /** Dernier message reçu de l'autre côté (pour deviner la question posée). */
  lastIncomingText?: string | null;
}

const MAX_SUGGESTIONS = 4;

/** Réduit un libellé produit à une forme insérable dans une phrase. */
function shortProduct(productName?: string | null): string | null {
  if (typeof productName !== "string") return null;
  const trimmed = productName.trim();
  if (trimmed.length === 0) return null;
  return trimmed.length > 40 ? `${trimmed.slice(0, 39)}…` : trimmed;
}

/** Questions fréquentes d'un acheteur, adaptées au produit du fil. */
function buyerSuggestions(context: SuggestionContext): ChatSuggestion[] {
  const product = shortProduct(context.productName);
  const about = product ? ` « ${product} »` : "";
  const suggestions: ChatSuggestion[] = [];

  if (!context.hasMessages) {
    suggestions.push({
      id: "buyer-open",
      label: "Bonjour",
      text: product
        ? `Bonjour, je suis intéressé par « ${product} ». Est-il toujours disponible ?`
        : "Bonjour, j'ai une question sur un produit.",
      kind: "ask",
    });
  }

  suggestions.push(
    {
      id: "buyer-availability",
      label: "Disponibilité",
      text: product
        ? `Le produit « ${product} » est-il toujours disponible ?`
        : "Le produit est-il toujours disponible ?",
      kind: "ask",
    },
    {
      id: "buyer-price-qty",
      label: "Prix quantité",
      text: "Quel est le prix si j'en prends plusieurs ?",
      kind: "ask",
    },
    {
      id: "buyer-delivery",
      label: "Livraison",
      text: "Livrez-vous chez moi, et sous combien de temps ?",
      kind: "ask",
    },
  );

  /**
   * Demander une facture ET le paiement des frais à la livraison : c'est la même
   * démarche (le vendeur accorde le règlement des FRAIS à la remise en
   * établissant la facture, qui les porte). On ne gaspille donc pas deux boutons.
   */
  if (!context.hasInvoice) {
    suggestions.push({
      id: "buyer-invoice",
      label: "Facture & frais à la livraison",
      text: "Pouvez-vous m'envoyer une facture ? Je paie le produit sur IBXpress et je préférerais régler les frais de livraison au livreur à la remise.",
      kind: "deal",
    });
  } else {
    suggestions.push({
      id: "buyer-cod",
      label: "Frais à la livraison",
      text: "Est-il possible de payer seulement les frais de livraison au livreur à la remise (le produit étant réglé sur IBXpress) ?",
      kind: "ask",
    });
  }

  return suggestions;
}

/** Réponses types du vendeur — y compris la facture, qui déclenche la vente. */
function sellerSuggestions(context: SuggestionContext): ChatSuggestion[] {
  const product = shortProduct(context.productName);
  const suggestions: ChatSuggestion[] = [
    {
      id: "seller-welcome",
      label: "Bienvenue",
      text: product
        ? `Bonjour et bienvenue ! Oui, « ${product} » est disponible.`
        : "Bonjour et bienvenue ! Comment puis-je vous aider ?",
      kind: "answer",
    },
    {
      id: "seller-delay",
      label: "Délai",
      text: "Livraison possible en 24 à 48 h après confirmation.",
      kind: "answer",
    },
    {
      id: "seller-payment",
      label: "Paiement",
      text: "Vous pouvez payer le produit par Mobile Money ou carte sur IBXpress, et régler les frais de livraison en espèces à la remise.",
      kind: "answer",
    },
    {
      /**
       * Réponse au client qui demande à régler les frais à la livraison : elle
       * annonce la facture, qui porte les FRAIS DE LIVRAISON (le produit restant
       * réglé sur IBXpress).
       */
      id: "seller-cod",
      label: "OK frais à la livraison",
      text: "Oui : je vous envoie une facture avec les frais de livraison, que vous réglerez au livreur à la remise (le produit se paie sur IBXpress).",
      kind: "deal",
    },
  ];

  if (!context.hasInvoice) {
    suggestions.push({
      id: "seller-invoice",
      label: "Proposer une facture",
      text: "Je vous prépare une facture avec le prix et les frais de livraison.",
      kind: "deal",
    });
  } else if (context.hasOrder) {
    suggestions.push({
      id: "seller-followup",
      label: "Suivre la commande",
      text: "Votre commande est enregistrée : je vous tiens informé de l'expédition.",
      kind: "deal",
    });
  } else {
    suggestions.push({
      id: "seller-reminder",
      label: "Relancer",
      text: "Je reste disponible pour confirmer la facture dès que vous le souhaitez.",
      kind: "deal",
    });
  }

  return suggestions;
}

/**
 * Suggestions affichées sous le fil, du côté de la personne qui écrit.
 * Renvoie au plus `MAX_SUGGESTIONS` propositions, sans doublon de libellé.
 */
export function buildChatSuggestions(context: SuggestionContext): ChatSuggestion[] {
  const base = context.side === "seller" ? sellerSuggestions(context) : buyerSuggestions(context);

  const seen = new Set<string>();
  const unique: ChatSuggestion[] = [];
  for (const suggestion of base) {
    if (seen.has(suggestion.label)) continue;
    seen.add(suggestion.label);
    unique.push(suggestion);
    if (unique.length === MAX_SUGGESTIONS) break;
  }

  return unique;
}
