/**
 * IBXpress – IBX AI : MÉMOIRE DES CONVERSATIONS CLIENT (serveur).
 *
 * Problème corrigé : l'outil `chat.context` renvoie des conversations avec un
 * `id`, mais l'orchestrateur ne retenait que les objets ayant un champ `name`
 * (produits). Les identifiants de conversation étaient donc perdus au tour
 * suivant et l'assistant redemandait « quelle conversation ? ».
 *
 * Ce module relit les `payload` enregistrés pour :
 *   1. retrouver les conversations réellement affichées (avec leur identifiant) ;
 *   2. reconnaître le choix de l'utilisateur quand il clique une carte ou un
 *      bouton (le texte renvoyé est un libellé, jamais un identifiant) ;
 *   3. fournir au modèle un bloc de contexte fiable.
 *
 * Aucune donnée d'une autre conversation IBX AI n'est lue.
 */

import type { StoredMessage } from "./conversations";

export interface RememberedConversation {
  id: string;
  clientName: string | null;
  dateLabel: string | null;
  hasOrder: boolean;
  orderId: string | null;
  preview: string | null;
  status: string | null;
}

export interface ConversationMemory {
  items: RememberedConversation[];
  /** Dernière conversation LUE en détail (kind « chat »). */
  active: { id: string } | null;
}

/** Retire le markdown décoratif d'un libellé de bouton (« **Eric** » → « Eric »). */
export function stripMarkdown(value: string): string {
  return value.replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();
}

function normalize(value: string): string {
  return stripMarkdown(value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9/\- ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Dates possibles d'un libellé : 2026-12-03 et 03/12/2026 sont équivalentes. */
function dateKeys(dateLabel: string | null): string[] {
  const iso = (dateLabel ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return [];
  const [year, month, day] = iso.split("-");
  return [iso, `${day}/${month}/${year}`];
}

export function recentConversationMemory(
  messages: readonly StoredMessage[],
): ConversationMemory {
  let items: RememberedConversation[] = [];
  let active: { id: string } | null = null;

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const payload = messages[index]?.payload as Record<string, unknown> | null;
    if (!payload || typeof payload !== "object") continue;

    if (!active && payload.kind === "chat" && typeof payload.conversationId === "string") {
      active = { id: payload.conversationId };
    }

    if (items.length === 0 && payload.kind === "conversations" && Array.isArray(payload.items)) {
      items = (payload.items as unknown[])
        .map((entry) => (entry && typeof entry === "object" ? (entry as Record<string, unknown>) : null))
        .filter((entry): entry is Record<string, unknown> => entry !== null)
        .map((entry) => ({
          id: String(entry.id ?? ""),
          clientName: typeof entry.clientName === "string" ? entry.clientName : null,
          dateLabel: typeof entry.dateLabel === "string" ? entry.dateLabel : null,
          hasOrder: Boolean(entry.orderId),
          orderId: typeof entry.orderId === "string" ? entry.orderId : null,
          preview: typeof entry.preview === "string" ? entry.preview : null,
          status: typeof entry.status === "string" ? entry.status : null,
        }))
        .filter((item) => item.id.length > 0)
        .slice(0, 8);
    }

    if (items.length > 0 && active) break;
  }

  return { items, active };
}

/**
 * Reconnaît la conversation choisie par l'utilisateur (clic sur une carte ou
 * un bouton). Décision SERVEUR, déterministe : on ne laisse pas le modèle
 * deviner. Retourne `null` si le choix est ambigu ou absent.
 */
export function matchSelectedConversation(
  message: string,
  items: readonly RememberedConversation[],
): RememberedConversation | null {
  if (items.length === 0) return null;
  const text = normalize(message);
  if (!text) return null;

  /* « la 2 », « n°2 », « 2 » : numéro dans la liste affichée. */
  const numbered = /^(?:la |le |numero |n°? ?)?(\d{1,2})$/.exec(text);
  if (numbered) {
    const picked = items[Number(numbered[1]) - 1];
    if (picked) return picked;
  }

  const scored = items
    .map((item) => {
      let score = 0;
      const name = item.clientName ? normalize(item.clientName) : "";
      if (name && text.includes(name)) score += 2;
      if (dateKeys(item.dateLabel).some((key) => text.includes(key))) score += 3;
      if (item.hasOrder && /\b(liee|lie|commande)\b/.test(text)) score += 1;
      return { item, score };
    })
    .filter((entry) => entry.score >= 3)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) return null;
  if (scored.length > 1 && scored[0].score === scored[1].score) return null;
  return scored[0].item;
}

/** Bloc de contexte injecté dans le prompt de classification. */
export function conversationMemoryBlock(
  memory: ConversationMemory,
  selected: RememberedConversation | null,
  quote: (label: string, value: unknown, max?: number) => string,
): string {
  const parts: string[] = [];

  if (selected) {
    parts.push(
      `\n\nCONVERSATION CHOISIE PAR L'UTILISATEUR (décision serveur, certaine) : ` +
        `${selected.clientName ?? "Client"} — ${selected.dateLabel ?? ""} — conversation_id: ${selected.id}. ` +
        `Utilise cet identifiant. Ne redemande PAS laquelle.`,
    );
  } else if (memory.active) {
    parts.push(`\n\nCONVERSATION EN COURS DE LECTURE : conversation_id: ${memory.active.id}.`);
  }

  if (memory.items.length > 0) {
    parts.push(
      `\n\nCONVERSATIONS CLIENT DÉJÀ AFFICHÉES (plus récente en premier ; utilise leur conversation_id) :\n` +
        memory.items
          .map((item, index) => {
            const preview = item.preview ? ` — dernier message : ${quote("message client", item.preview, 160)}` : "";
            return (
              `${index + 1}. ${item.clientName ?? "Client"} — ${item.dateLabel ?? "?"} — ` +
              `${item.hasOrder ? "liée à une commande" : "sans commande"} — conversation_id: ${item.id}${preview}`
            );
          })
          .join("\n"),
    );
  }

  return parts.join("");
}
