/**
 * IBX AI — CHOIX INTERACTIFS STRUCTURÉS.
 *
 * PROBLÈME RÉSOLU : l'application devait autrefois deviner les choix en
 * analysant le texte Markdown de la réponse (regex « 1. … / 2. … »), ce qui
 * obligeait CHAQUE client (Web, Mobile) à réimplémenter la même heuristique et
 * ne permettait pas de transporter des données utiles (identifiant de produit,
 * action à exécuter…).
 *
 * Désormais le SERVEUR normalise la réponse de Lia en un contrat TYPÉ :
 *
 *   {
 *     kind: "options",
 *     conversationId: "…",
 *     items: [
 *       { id, label, value, actionType, data }
 *     ]
 *   }
 *
 * Les clients se contentent de l'afficher. Le format est rétrocompatible :
 * si aucune option n'est détectée, le payload reste inchangé et les anciennes
 * réponses textuelles continuent de s'afficher normalement.
 */

export type IbxAiOptionAction = "send_text" | "open_product" | "confirm" | "cancel";

export interface IbxAiOption {
  /** Identifiant stable dans le tour (o1, o2…). */
  id: string;
  /** Libellé affiché sur le bouton. */
  label: string;
  /** Texte réellement renvoyé dans la conversation au clic. */
  value: string;
  /** Nature de l'action (extensible sans casser les clients). */
  actionType: IbxAiOptionAction;
  /** Données utiles (ex. productId) — jamais des instructions. */
  data: Record<string, unknown> | null;
}

export interface IbxAiOptionsBlock {
  kind: "options";
  conversationId: string | null;
  items: IbxAiOption[];
}

/** « 1. … », « 2) … » — un choix par ligne. */
const ORDERED_LINE = /^\s*(\d{1,2})[.)]\s+(.+?)\s*$/;

/** Longueur maximale d'un libellé de bouton (lisibilité mobile). */
const MAX_LABEL = 120;

/**
 * Extrait les choix d'une réponse de Lia.
 *
 * Ne retient qu'UNE liste (la première rencontrée) : un texte qui contient
 * plusieurs listes numérotées décrit souvent des étapes, pas des choix.
 */
export function extractOptions(answer: string, limit = 8): IbxAiOption[] {
  if (typeof answer !== "string" || answer.length === 0) return [];

  const lines = answer.replace(/\r\n/g, "\n").split("\n");
  const options: IbxAiOption[] = [];
  let started = false;

  for (const line of lines) {
    const match = ORDERED_LINE.exec(line);

    if (!match) {
      /* Une liste vide interrompt la collecte ; une ligne de texte aussi. */
      if (started && line.trim().length > 0) break;
      continue;
    }

    started = true;
    const label = match[2].replace(/\s+/g, " ").trim();
    if (label.length === 0) continue;

    options.push({
      id: `o${options.length + 1}`,
      label: label.slice(0, MAX_LABEL),
      value: label.slice(0, MAX_LABEL),
      actionType: "send_text",
      data: null,
    });

    if (options.length >= limit) break;
  }

  /* Un seul « choix » n'en est pas un : c'est une étape numérotée. */
  return options.length >= 2 ? options : [];
}

/**
 * Fusionne les options dans le payload du tour.
 *
 *   · payload nul          → bloc `kind: "options"` autonome ;
 *   · payload déjà rempli  → options ajoutées sous la clé `options`
 *     (cartes produit + choix peuvent ainsi cohabiter).
 */
export function mergeOptions(
  payload: Record<string, unknown> | null | undefined,
  answer: string,
  conversationId: string | null,
): Record<string, unknown> | null {
  const items = extractOptions(answer);
  if (items.length === 0) return (payload as Record<string, unknown> | null) ?? null;

  const block: IbxAiOptionsBlock = { kind: "options", conversationId, items };

  if (!payload || Object.keys(payload).length === 0) {
    return block as unknown as Record<string, unknown>;
  }

  return { ...payload, options: { conversationId, items } };
}
