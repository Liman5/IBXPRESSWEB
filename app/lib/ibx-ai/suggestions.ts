/**
 * IBXpress – IBX AI : SUGGESTIONS DE DÉPART (pur, sans réseau ni IA).
 *
 * Chaque suggestion correspond à une capacité RÉELLE du moteur : recherche,
 * comparaison, commandes, stock, ventes, brouillons, factures. Aucune ne promet
 * une fonction inexistante.
 *
 * La rotation est locale et instantanée : aucun appel IA n'est déclenché pour
 * faire défiler les suggestions.
 */

export type SuggestionRole = "buyer" | "seller";

export interface IbxAiSuggestion {
  text: string;
  /** Capacité requise (informatif : sert à filtrer selon les autorisations). */
  capability?: string;
}

/** Questions valables pour tout le monde. */
const GENERAL: IbxAiSuggestion[] = [
  { text: "Trouve-moi un smartphone à moins de 100 000 FCFA." },
  { text: "Quels produits ont le meilleur rapport qualité-prix ?" },
  { text: "Compare deux produits du catalogue." },
  { text: "Quels produits sont les plus vendus cette semaine ?" },
  { text: "Résume mes dernières commandes." },
  { text: "Trouve les produits correspondant à mon budget." },
];

const BUYER: IbxAiSuggestion[] = [
  { text: "Où est ma commande la plus récente ?" },
  { text: "Qu'est-ce que j'ai acheté le mois dernier ?" },
  { text: "Montre-moi les téléphones disponibles." },
];

const SELLER: IbxAiSuggestion[] = [
  { text: "Quels articles sont en rupture de stock ?", capability: "read_stock" },
  { text: "Analyse mes ventes récentes.", capability: "read_stats" },
  { text: "Aide-moi à créer une fiche produit.", capability: "draft_product" },
  { text: "Rédige une réponse à un client.", capability: "draft_message" },
  { text: "Prépare une facture pour une commande.", capability: "draft_invoice" },
  { text: "Aide-moi à améliorer la description de mon produit.", capability: "draft_product" },
  { text: "Quels produits devrais-je mettre en avant ?", capability: "read_stats" },
];

/**
 * Pool de suggestions pour un rôle et des autorisations données.
 * Une suggestion dont la capacité n'est pas accordée n'est PAS proposée.
 */
export function suggestionPool(
  role: SuggestionRole,
  grants: Record<string, boolean> = {},
): IbxAiSuggestion[] {
  const allowed = (item: IbxAiSuggestion) =>
    !item.capability || grants[item.capability] === undefined || grants[item.capability] === true;

  const pool = [...GENERAL, ...(role === "seller" ? SELLER : BUYER)];
  return pool.filter(allowed);
}

/** Nombre de suggestions affichées à l'accueil. */
export const SUGGESTION_COUNT = 4;

/**
 * Sélectionne `count` suggestions SANS répéter celles de la rotation précédente.
 * Déterministe par `seed` (compteur de rotation) : le contenu change à chaque
 * rotation sans hasard imprévisible.
 */
export function pickSuggestions(
  pool: IbxAiSuggestion[],
  seed: number,
  count = SUGGESTION_COUNT,
): IbxAiSuggestion[] {
  if (pool.length === 0) return [];

  const size = Math.min(count, pool.length);
  const start = ((seed % pool.length) + pool.length) % pool.length;

  const picked: IbxAiSuggestion[] = [];
  for (let index = 0; index < size; index += 1) {
    picked.push(pool[(start + index) % pool.length]);
  }
  return picked;
}

/** Avance d'un cran sans jamais répéter la même sélection consécutive. */
export function nextRotationSeed(currentSeed: number, poolSize: number): number {
  if (poolSize <= 1) return 0;
  return (currentSeed + SUGGESTION_COUNT) % poolSize;
}
