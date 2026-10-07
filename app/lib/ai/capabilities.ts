/**
 * IBXpress – IBX AI Core : CE QUE L'IA SAIT FAIRE (PUR, testable).
 *
 * POURQUOI CE FICHIER
 *   Une personne qui active l'IA doit savoir à quoi s'attendre AVANT d'avoir une
 *   clé API : sinon elle active un interrupteur sans rien voir changer. Ici sont
 *   écrites, en clair, les capacités RÉELLES de la plateforme — celles qui sont
 *   branchées, et les limites qui ne changeront pas.
 *
 * Ces textes alimentent les suggestions animées des écrans concernés
 * (`AiCapabilityCarousel`). Aucun ne promet une fonction non livrée : chaque
 * entrée correspond à une tâche du catalogue (`tasks.ts`).
 */

import { AI_TASKS, type AiTaskName } from "./constants";

/** Contexte d'affichage : le même fond, présenté au bon endroit. */
export type AiStoryContext = "admin" | "product" | "chat" | "search";

export interface AiCapabilityStory {
  /** Titre court, affiché en gros. */
  title: string;
  /** Une phrase concrète : ce que la personne verra. */
  detail: string;
  /** Icône Material utilisée par l'interface. */
  icon: string;
  /** Fonction du catalogue concernée (traçabilité : aucune promesse en l'air). */
  task: AiTaskName;
}

/** Les capacités réellement livrées, du point de vue de l'utilisateur. */
export const AI_CAPABILITY_STORIES: Record<AiTaskName, AiCapabilityStory> = {
  [AI_TASKS.TRANSLATION]: {
    title: "Traduire un message",
    detail: "Français ↔ anglais, à la demande : aucune traduction automatique, donc aucun coût inutile.",
    icon: "translate",
    task: AI_TASKS.TRANSLATION,
  },
  [AI_TASKS.SEARCH]: {
    title: "Chercher en langage naturel",
    detail: "« chaussures Nike noires homme à moins de 30 000 » devient une recherche dans le catalogue réel.",
    icon: "search",
    task: AI_TASKS.SEARCH,
  },
  [AI_TASKS.SEARCH_PHOTO]: {
    title: "Chercher avec une photo",
    detail: "Une photo suffit : l'IA repère le type d'objet et la couleur, puis cherche des produits réels.",
    icon: "photo_camera",
    task: AI_TASKS.SEARCH_PHOTO,
  },
  [AI_TASKS.LISTING]: {
    title: "Préparer une fiche produit",
    detail: "Titre, catégorie, attributs, description : proposés puis VÉRIFIÉS par le vendeur. Rien d'inventé.",
    icon: "edit_note",
    task: AI_TASKS.LISTING,
  },
  [AI_TASKS.CHAT]: {
    title: "Aider à écrire",
    detail: "Reformuler, raccourcir, rendre professionnel : la proposition remplit le champ, elle n'envoie jamais.",
    icon: "chat",
    task: AI_TASKS.CHAT,
  },
  [AI_TASKS.SELLER_ASSISTANT]: {
    title: "Répondre sur MA boutique",
    detail: "À partir de SES chiffres réels : produits, vues, commandes, avis — jamais d'estimation inventée.",
    icon: "insights",
    task: AI_TASKS.SELLER_ASSISTANT,
  },
  [AI_TASKS.IMAGE_ENHANCE]: {
    title: "Améliorer une photo",
    detail: "Fond blanc ou noir uni, lumière, cadrage — le produit n'est pas modifié, et l'original reste intact.",
    icon: "auto_awesome",
    task: AI_TASKS.IMAGE_ENHANCE,
  },
  [AI_TASKS.IMAGE_GENERATE]: {
    title: "Créer un visuel marketing",
    detail: "Un visuel publicitaire généré, toujours étiqueté « image générée par IA » auprès des acheteurs.",
    icon: "palette",
    task: AI_TASKS.IMAGE_GENERATE,
  },
};

/** Ordre d'affichage par contexte : on montre d'abord ce qui sert ici. */
const STORY_ORDER: Record<AiStoryContext, readonly AiTaskName[]> = {
  admin: [
    AI_TASKS.TRANSLATION,
    AI_TASKS.SEARCH,
    AI_TASKS.SEARCH_PHOTO,
    AI_TASKS.LISTING,
    AI_TASKS.CHAT,
    AI_TASKS.SELLER_ASSISTANT,
    AI_TASKS.IMAGE_ENHANCE,
    AI_TASKS.IMAGE_GENERATE,
  ],
  product: [
    AI_TASKS.IMAGE_ENHANCE,
    AI_TASKS.IMAGE_GENERATE,
    AI_TASKS.LISTING,
    AI_TASKS.SEARCH_PHOTO,
  ],
  chat: [AI_TASKS.TRANSLATION, AI_TASKS.CHAT, AI_TASKS.SEARCH],
  search: [AI_TASKS.SEARCH, AI_TASKS.SEARCH_PHOTO, AI_TASKS.IMAGE_ENHANCE],
};

/** Suggestions animées d'un écran, dans l'ordre qui a du sens pour lui. */
export function capabilityStoriesFor(context: AiStoryContext): AiCapabilityStory[] {
  const order = STORY_ORDER[context] ?? STORY_ORDER.admin;
  return order
    .map((task) => AI_CAPABILITY_STORIES[task])
    .filter((story): story is AiCapabilityStory => story !== undefined);
}

/**
 * Phrase d'introduction selon l'état RÉEL de l'IA.
 *
 * C'est le point essentiel : l'interrupteur peut être ACTIVÉ alors qu'aucune clé
 * n'est encore posée. On ne fait pas semblant — on explique ce qui s'activera dès
 * que la clé sera renseignée, et où.
 */
export function capabilityIntro(
  status: { enabled?: boolean; ready?: boolean; providers?: readonly string[] } | null,
): { tone: "ready" | "waiting" | "off"; text: string } {
  if (!status || status.enabled !== true) {
    return {
      tone: "off",
      text:
        "L'IA est désactivée. Activez-la depuis /admin > Centre de contrôle IA : "
        + "ces fonctions s'activeront alors aux endroits indiqués.",
    };
  }

  const providers = (status.providers ?? []).filter(
    (provider) => typeof provider === "string" && provider.length > 0,
  );

  if (providers.length === 0) {
    return {
      tone: "waiting",
      text:
        "Interrupteur ACTIVÉ, aucune clé API encore posée : ces fonctions s'activeront "
        + "dès qu'une clé sera renseignée sur le serveur (DEEPSEEK_API_KEY, GEMINI_API_KEY ou OPENAI_API_KEY).",
    };
  }

  return {
    tone: "ready",
    text: `IA prête (${providers.join(", ")}). Ces fonctions sont disponibles dès maintenant.`,
  };
}
