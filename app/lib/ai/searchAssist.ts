/**
 * IBXpress – Recherche : la demande est-elle une PHRASE ou des mots-clés ? (PUR)
 *
 * POURQUOI CE MODULE
 *   La recherche IA existait côté serveur, mais aucun écran ne l'appelait : rien
 *   ne montrait au visiteur qu'il pouvait écrire une phrase. Ce module décide
 *   QUAND l'IA vaut la peine d'être appelée : sur une phrase seulement. Pour des
 *   mots-clés (« iphone 13 »), la recherche classique est immédiate et gratuite.
 *
 * Aucun appel réseau ici : la décision est testable.
 */

/** Mots ignorés pour compter ce qui a du sens (le but n'est pas d'être exhaustif). */
const NOISE_WORDS = [
  "le", "la", "les", "un", "une", "des", "de", "du", "pour", "avec", "sans",
  "je", "tu", "il", "elle", "on", "nous", "vous", "veux", "voudrais", "cherche",
  "recherche", "trouver", "moins", "plus", "que", "et", "ou", "en", "au", "aux",
];

/** Nombre de mots utiles (hors petits mots de liaison). */
export function meaningfulWordCount(query: unknown): number {
  const words = String(query ?? "")
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}'-]/gu, ""))
    .filter((word) => word.length >= 2);

  return words.filter((word) => !NOISE_WORDS.includes(word)).length;
}

/**
 * Une phrase mérite l'IA : au moins 3 mots utiles et une longueur réelle, ou bien
 * un montant (« moins de 30 000 ») accompagné d'au moins un mot.
 * « iphone 13 » ou « chemise » restent des mots-clés : pas d'appel payant.
 */
export function looksLikeNaturalLanguageQuery(query: unknown, minWords = 3): boolean {
  const clean = String(query ?? "").trim();
  if (clean.length < 10) return false;

  const meaningful = meaningfulWordCount(clean);
  if (meaningful >= Math.max(2, minWords) && clean.length >= 12) return true;

  // Un montant ou une contrainte chiffrée change la nature de la demande.
  return /\d/.test(clean) && meaningful >= 2;
}

/* ─────────────────── Suggestions proposées dans la barre de recherche ────────── */

/**
 * Idées proposées à la personne. Elles CHANGENT toutes seules : la barre de
 * recherche ne reste jamais muette, et montre ce que l'IA sait réellement faire
 * (décrire un besoin en français, avec un budget, une couleur, une taille…).
 *
 * Aucune de ces phrases ne promet une fonction qui n'existe pas : toutes passent
 * par la recherche du catalogue réel.
 */
export const SEARCH_IDEAS: readonly string[] = [
  "chaussures Nike noires homme moins de 30 000",
  "téléphone Samsung 128 Go pas cher",
  "iPhone 13 rouge très bon état",
  "sac à main cuir pour femme",
  "casque bluetooth réduction de bruit",
  "montre connectée sport homme",
  "robe de soirée taille 38",
  "ordinateur portable pour étudiant",
  "écouteurs sans fil pas chers",
  "chaussures de sport pour courir",
  "cocotte en fonte pour la cuisine",
  "jeu de draps 2 places coton",
  "power bank 20 000 mAh",
  "chargeur rapide iPhone",
  "baskets tendance homme blanc",
  "parfum femme longue tenue",
  "marmite en inox 10 litres",
  "ventilateur rechargeable silencieux",
  "tapis de salon 2 mètres",
  "montre homme cuir marron",
  "écran plat 43 pouces Smart TV",
  "clavier mécanique pour gamer",
  "souris sans fil ergonomique",
  "bouteille isotherme 1 litre",
  "valise cabine 4 roues",
  "lunettes de soleil polarisées",
  "basket enfant taille 30",
  "poncho en pagne fait main",
  "miel naturel du pays",
  "beurre de karité pur",
  "riz parfumé 25 kg",
  "huile de palme rouge 5 litres",
  "panier tressé artisanal",
  "ventilateur sur pied 3 vitesses",
  "imprimante multifonction wifi",
  "fauteuil de bureau confortable",
  "machine à coudre portable",
  "groupe électrogène silencieux",
];

/**
 * Fenêtre glissante d'idées : l'affichage tourne sans jamais se répéter dans la
 * même vue. Le décalage vient de l'appelant (pur et testable).
 */
export function searchIdeas(offset = 0, count = 6): string[] {
  const total = SEARCH_IDEAS.length;
  if (total === 0 || count <= 0) return [];
  const safeCount = Math.min(count, total);
  const start = ((Math.floor(offset) % total) + total) % total;

  return Array.from({ length: safeCount }, (_, index) => SEARCH_IDEAS[(start + index) % total]);
}

/* ─────────────────── Étapes affichées pendant la recherche ───────────────────── */

/**
 * Ce que fait réellement la recherche assistée par IA, dans l'ordre. Les afficher
 * n'est pas décoratif : cela explique pourquoi une recherche prend un instant.
 */
export const SEARCH_PHASES: readonly string[] = [
  "Je lis votre demande…",
  "Je comprends ce que vous cherchez…",
  "Je parcours le catalogue IBXpress…",
  "Je vérifie les prix et la disponibilité…",
  "Je classe les meilleurs résultats…",
];

/** Étape courante selon le temps écoulé (déterministe : testable). */
export function searchPhaseAt(elapsedMs: number, stepMs = 900): string {
  if (SEARCH_PHASES.length === 0) return "";
  const safeStep = stepMs > 0 ? stepMs : 900;
  const index = Math.floor(Math.max(0, elapsedMs) / safeStep) % SEARCH_PHASES.length;
  return SEARCH_PHASES[index];
}

