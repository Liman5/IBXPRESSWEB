/**
 * IBXpress – IBX AI Core : cache (PUR, testable).
 *
 * Traduire deux fois le meme message est un cout inutile et une latence inutile.
 * La cle de cache est un condensat DETERMINISTE du texte ET du moteur utilise :
 * changer de fournisseur ou de modele ne ressert donc pas une traduction produite
 * par un autre (les formulations different, on ne fait pas semblant du contraire).
 *
 * Aucune dependance : un FNV-1a suffit pour une cle de cache (ce n'est pas un
 * usage cryptographique).
 */

/** Canonicalise un texte avant empreinte : espaces normalises, sans bordure. */
export function normalizeTextForCache(text: string): string {
  return String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Empreinte FNV-1a 32 bits, en hexadecimal (8 caracteres). */
export function fnv1a32(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    // Multiplication par 16777619 en arithmetique 32 bits.
    hash = (hash + ((hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24))) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export interface TranslationCacheInput {
  text: string;
  targetLanguage: string;
  sourceLanguage?: string | null;
  /** Moteur utilise (« provider/model ») : une autre version = une autre entree. */
  engine: string;
}

/**
 * Cle de cache d'une traduction.
 *
 * Elle porte le sens de la traduction (source -> cible) et le moteur, jamais le
 * contenu lui-meme : la table reste lisible sans exposer de texte en clair.
 */
export function translationCacheKey(input: TranslationCacheInput): string {
  const canonical = normalizeTextForCache(input.text);
  const target = String(input.targetLanguage ?? "").toLowerCase().trim();
  const source = String(input.sourceLanguage ?? "auto").toLowerCase().trim() || "auto";
  const engine = String(input.engine ?? "unknown").toLowerCase().trim() || "unknown";
  const digest = fnv1a32(`${canonical}\u0000${source}|${target}|${engine}`);
  return `tr:${target}:${source}:${engine}:${digest}`;
}
