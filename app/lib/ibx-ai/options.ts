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

export type IbxAiOptionAction =
  | "send_text"
  | "open_product"
  | "confirm"
  | "cancel"
  /** Ajoute `data.items` au panier LOCAL de l'application (un clic, sans repasser par le modèle). */
  | "cart_add"
  /** Ajoute `data.items` au panier puis ouvre la caisse (adresse, livraison, paiement). */
  | "checkout"
  /** Choisit la conversation `data.conversationId` (le texte `value` reste un repli équivalent). */
  | "select_conversation";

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
/**
 * CHOIX STRUCTURÉS fabriqués par le SERVEUR à partir de données réelles (jamais
 * deviné dans le texte du modèle). Un client qui ne connaît pas un `actionType`
 * le traite comme `send_text` : `value` reste une phrase compréhensible.
 */
export function structuredOptions(
  payload: Record<string, unknown> | null | undefined,
): IbxAiOption[] {
  if (!payload || typeof payload !== "object") return [];

  if (payload.kind === "cart_proposal" && Array.isArray(payload.items) && payload.items.length > 0) {
    const items = (payload.items as unknown[]).slice(0, 5);
    return [
      {
        id: "o1",
        label: "Ajouter au panier",
        value: "Ajoute ces produits à mon panier",
        actionType: "cart_add",
        data: { items },
      },
      {
        id: "o2",
        label: "Passer à la caisse",
        value: "Je veux passer à la caisse",
        actionType: "checkout",
        data: { items },
      },
    ];
  }

  if (payload.kind === "conversations" && Array.isArray(payload.items) && payload.items.length > 0) {
    return (payload.items as unknown[])
      .map((entry) => (entry && typeof entry === "object" ? (entry as Record<string, unknown>) : null))
      .filter((entry): entry is Record<string, unknown> => entry !== null && typeof entry.id === "string")
      .slice(0, 8)
      .map((entry, index) => {
        const name = typeof entry.clientName === "string" && entry.clientName ? entry.clientName : "Client";
        const date = typeof entry.dateLabel === "string" ? entry.dateLabel : "";
        const withOrder = entry.orderId ? " — liée à une commande" : "";
        const label = `${name}${date ? ` — ${date}` : ""}${withOrder}`.slice(0, MAX_LABEL);
        return {
          id: `o${index + 1}`,
          label,
          value: label,
          actionType: "select_conversation" as const,
          data: { conversationId: String(entry.id) },
        };
      });
  }

  return [];
}

export function mergeOptions(
  payload: Record<string, unknown> | null | undefined,
  answer: string,
  conversationId: string | null,
): Record<string, unknown> | null {
  const structured = structuredOptions(payload);
  const items = structured.length > 0 ? structured : extractOptions(answer);
  if (items.length === 0) return (payload as Record<string, unknown> | null) ?? null;

  const block: IbxAiOptionsBlock = { kind: "options", conversationId, items };

  if (!payload || Object.keys(payload).length === 0) {
    return block as unknown as Record<string, unknown>;
  }

  return { ...payload, options: { conversationId, items } };
}
