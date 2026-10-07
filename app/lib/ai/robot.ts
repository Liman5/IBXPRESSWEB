/**
 * IBXpress – IBX AI dans le chat : humeurs du personnage et phrases-guides (PUR).
 *
 * POURQUOI CE FICHIER
 *   Le robot n'est pas une décoration : son état doit DIRE LA VÉRITÉ. S'il est
 *   éveillé alors que l'IA n'a ni clé ni autorisation, le panneau doit l'expliquer
 *   au lieu de promettre une aide qui n'arrivera pas. Les règles d'état sont donc
 *   ici, hors de l'interface, et testées.
 *
 * Aucune donnée affichée n'est inventée : les phrases-guides décrivent uniquement
 * des actions RÉELLEMENT disponibles dans le chat.
 */

/** États visuels possibles du personnage. */
export type RobotMood = "sleeping" | "awake" | "working" | "offline";

export interface RobotMoodInput {
  /** Le panneau est-il ouvert (la personne a appuyé) ? */
  awake: boolean;
  /** Un appel IA est-il en cours ? */
  busy: boolean;
  /** Interrupteur général de l'administration. */
  enabled: boolean;
  /** Au moins un fournisseur configuré. */
  ready: boolean;
}

/**
 * Humeur du robot, par ORDRE DE PRIORITÉ :
 *   1. fermé        → « sleeping » (il dort, discret) ;
 *   2. appel en cours → « working » ;
 *   3. IA indisponible → « offline » : réveillé, mais il explique au lieu de promettre ;
 *   4. sinon        → « awake ».
 */
export function robotMood(input: RobotMoodInput): RobotMood {
  if (!input.awake) return "sleeping";
  if (input.busy) return "working";
  if (!input.enabled || !input.ready) return "offline";
  return "awake";
}

/**
 * Phrases-guides : « voici comment je peux vous aider, et comment faire ».
 * Chacune correspond à une action présente dans l'interface — aucune n'est promise
 * à vide.
 */
export const CHAT_AI_GUIDE: readonly { icon: string; text: string }[] = [
  { icon: "auto_fix_high", text: "Écrivez votre message, puis cliquez : je le reformule." },
  { icon: "compress", text: "Trop long ? Je le raccourcis sans perdre l'essentiel." },
  { icon: "workspace_premium", text: "Je peux le rendre plus professionnel, sans rien inventer." },
  { icon: "translate", text: "Je le traduis en français ou en anglais, quand VOUS le demandez." },
  { icon: "edit_note", text: "Je remplis la zone de saisie : je n'envoie jamais à votre place." },
  { icon: "forum", text: "Message reçu dans une autre langue ? La mention « Traduire » est dans la bulle." },
];

/** Phrase-guide suivante (rotation), robuste même sans liste. */
export function nextGuideIndex(current: number, length: number): number {
  if (!Number.isFinite(length) || length <= 0) return 0;
  const safe = Number.isFinite(current) && current >= 0 ? Math.trunc(current) : 0;
  return (safe + 1) % length;
}

/** Libellé court de l'humeur, pour l'attribut `title` (accessibilité). */
export function robotMoodLabel(mood: RobotMood): string {
  if (mood === "sleeping") return "IBX AI — en veille : cliquez pour voir l'aide au message.";
  if (mood === "working") return "IBX AI — rédaction en cours…";
  if (mood === "offline") return "IBX AI — réveillé, mais l'IA n'est pas activée sur la plateforme.";
  return "IBX AI — prêt à vous aider sur ce message.";
}
