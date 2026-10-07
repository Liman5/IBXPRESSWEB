/**
 * IBXpress – IBX AI Core : catalogue des fonctions IA (PUR, testable).
 *
 * Une « fonction » (task) decrit ce qu'on demande a l'IA, PAS qui la sert. C'est
 * ce qui rend la plateforme independante du fournisseur : le routeur confronte
 * cette fiche d'exigences aux fournisseurs disponibles.
 *
 * REGLE : une fonction marquee `implemented: false` n'est JAMAIS servie. Elle est
 * refusee avec un motif lisible (« pas encore branchée »), jamais par un appel
 * silencieux ni par un resultat approximatif.
 */

import { AI_CAPABILITIES, AI_TASKS, type AiCapability, type AiTaskName } from "./constants";
import type { AiTaskRequirements } from "./types";

export const AI_TASK_CATALOG: Record<AiTaskName, AiTaskRequirements> = {
  [AI_TASKS.TRANSLATION]: {
    task: AI_TASKS.TRANSLATION,
    label: "Traduction",
    capability: AI_CAPABILITIES.TEXT,
    cacheable: true,
    unit: "request",
    implemented: true,
    description:
      "Traduit un texte à la demande (bouton « Traduire »). Jamais déclenchée automatiquement.",
  },
  [AI_TASKS.LISTING]: {
    task: AI_TASKS.LISTING,
    label: "Fiche produit",
    capability: AI_CAPABILITIES.TEXT,
    cacheable: false,
    unit: "request",
    implemented: true,
    description:
      "Prépare une fiche produit (titre, catégorie, attributs, description) à partir d'un texte, puis le vendeur vérifie et corrige.",
  },
  [AI_TASKS.SEARCH]: {
    task: AI_TASKS.SEARCH,
    label: "Recherche (texte)",
    capability: AI_CAPABILITIES.TEXT,
    cacheable: true,
    unit: "request",
    implemented: true,
    description:
      "Comprend une demande en langage naturel et la traduit en filtres de recherche sur le catalogue réel.",
  },
  [AI_TASKS.SEARCH_PHOTO]: {
    task: AI_TASKS.SEARCH_PHOTO,
    label: "Recherche par photo",
    capability: AI_CAPABILITIES.VISION,
    cacheable: false,
    unit: "request",
    implemented: true,
    description:
      "Repère les caractéristiques d'une photo (type, couleur, style) pour chercher des produits similaires RÉELS au catalogue.",
  },
  [AI_TASKS.CHAT]: {
    task: AI_TASKS.CHAT,
    label: "Assistant chat",
    capability: AI_CAPABILITIES.TEXT,
    cacheable: false,
    unit: "request",
    implemented: true,
    description:
      "Reformule, raccourcit ou professionnalise un message. La personne garde la main : rien n'est envoyé automatiquement.",
  },
  [AI_TASKS.SELLER_ASSISTANT]: {
    task: AI_TASKS.SELLER_ASSISTANT,
    label: "Assistant vendeur",
    capability: AI_CAPABILITIES.TEXT,
    cacheable: false,
    unit: "request",
    implemented: true,
    description:
      "Répond aux questions d'un vendeur à partir de SES données réelles (produits, vues, commandes, avis).",
  },
  [AI_TASKS.IMAGE_ENHANCE]: {
    task: AI_TASKS.IMAGE_ENHANCE,
    label: "Photo produit (amélioration)",
    capability: AI_CAPABILITIES.IMAGE,
    cacheable: false,
    unit: "image",
    implemented: true,
    description:
      "Retouche une photo réelle (fond blanc ou noir uni, netteté, cadrage) SANS changer le produit. Le résultat est une PROPOSITION : elle n'écrase jamais l'original, et le vendeur choisit de la garder ou non.",
  },
  [AI_TASKS.IMAGE_GENERATE]: {
    task: AI_TASKS.IMAGE_GENERATE,
    label: "Visuel marketing (génération)",
    capability: AI_CAPABILITIES.IMAGE,
    cacheable: false,
    unit: "image",
    implemented: true,
    description:
      "Crée un visuel publicitaire. Toujours étiqueté « image générée par IA » côté acheteur.",
  },
};

/** Fiche d'exigences d'une fonction, ou `null` si le nom est inconnu. */
export function getTaskRequirements(task: string): AiTaskRequirements | null {
  return (AI_TASK_CATALOG as Record<string, AiTaskRequirements>)[task] ?? null;
}

/** Libelle affichable (jamais vide : on retombe sur le nom technique). */
export function taskLabel(task: string): string {
  return getTaskRequirements(task)?.label ?? task;
}

/** La fonction est-elle reellement branchee aujourd'hui ? */
export function isImplementedTask(task: string): boolean {
  return getTaskRequirements(task)?.implemented === true;
}

/** Fonctions qui exigent une capacite donnee (pour le monitoring et le routage). */
export function tasksRequiring(capability: AiCapability): AiTaskRequirements[] {
  return Object.values(AI_TASK_CATALOG).filter((entry) => entry.capability === capability);
}

/** Fonctions mises en cache : une meme entree ne doit pas etre payee deux fois. */
export function cacheableTasks(): AiTaskRequirements[] {
  return Object.values(AI_TASK_CATALOG).filter((entry) => entry.cacheable);
}
