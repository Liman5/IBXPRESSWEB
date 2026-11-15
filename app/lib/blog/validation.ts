/**
 * IBXpress – Blog : validation des articles.
 *
 * Module PUR (aucune base, aucun réseau) : testable directement.
 *
 * RÈGLES
 *   * le slug vient du titre s'il n'est pas fourni, et reste lisible dans l'URL ;
 *   * un article publiable doit avoir un titre, un contenu et un visuel ;
 *   * le contenu est du TEXTE (une ligne = un paragraphe) — aucun HTML accepté,
 *     donc aucune injection possible dans la page publique.
 */

export const BLOG_STATUSES = ["draft", "published"] as const;
export type BlogStatus = (typeof BLOG_STATUSES)[number];

export const BLOG_LIMITS = {
  titleMin: 3,
  titleMax: 140,
  excerptMax: 300,
  contentMin: 30,
  contentMax: 40000,
  categoryMax: 40,
  slugMin: 3,
  slugMax: 90,
  tagsMax: 8,
  tagMax: 24,
  authorMax: 60,
} as const;

export interface BlogPostInput {
  title: string;
  slug: string;
  excerpt: string | null;
  content: string;
  category: string | null;
  tags: string[];
  coverImageUrl: string | null;
  coverObjectKey: string | null;
  authorName: string;
  status: BlogStatus;
}

export interface BlogValidationResult {
  ok: boolean;
  errors: string[];
  value: BlogPostInput | null;
}

type Payload = Record<string, unknown>;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(value: unknown): string | null {
  const trimmed = text(value);
  return trimmed.length > 0 ? trimmed : null;
}

/** « 10 stratégies pour vendre » → « 10-strategies-pour-vendre ». */
export function slugify(input: string): string {
  return String(input ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, BLOG_LIMITS.slugMax)
    .replace(/-+$/g, "");
}

/** Un slug n'est valide que s'il ne contient que des minuscules, chiffres et tirets. */
export function isValidSlug(slug: string): boolean {
  if (slug.length < BLOG_LIMITS.slugMin || slug.length > BLOG_LIMITS.slugMax) return false;
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}

/** Étiquettes : minuscules, sans doublon, bornées en nombre et en longueur. */
export function normalizeTags(value: unknown): string[] {
  const raw = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(",")
      : [];

  const seen = new Set<string>();
  for (const entry of raw) {
    const tag = String(entry ?? "")
      .trim()
      .toLowerCase()
      .replace(/^#/, "");
    if (tag.length === 0) continue;
    seen.add(tag.slice(0, BLOG_LIMITS.tagMax));
    if (seen.size >= BLOG_LIMITS.tagsMax) break;
  }
  return [...seen];
}

/** Le visuel doit être une URL absolue en HTTPS (R2 public) — jamais de `data:`. */
export function isAcceptableImageUrl(value: string): boolean {
  if (!/^https:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.includes(".");
  } catch {
    return false;
  }
}

/** Durée de lecture estimée (200 mots/minute), bornée à 1 minute minimum. */

/**
 * Valide la création (ou la mise à jour) d'un article.
 * `partial` : mise à jour — seuls les champs présents sont complétés par
 * `current` (l'article existant), puis l'ensemble est revalidé.
 */
export function validatePostInput(
  payload: Payload,
  options: { partial?: boolean; current?: Partial<BlogPostInput> } = {},
): BlogValidationResult {
  const partial = options.partial === true;
  const current = options.current ?? {};
  const errors: string[] = [];

  const has = (key: string) => Object.prototype.hasOwnProperty.call(payload, key);

  const title = has("title") ? text(payload.title) : (current.title ?? "");
  const content = has("content") ? text(payload.content) : (current.content ?? "");
  const excerpt = has("excerpt") ? nullableText(payload.excerpt) : (current.excerpt ?? null);
  const category = has("category") ? nullableText(payload.category) : (current.category ?? null);
  const coverImageUrl = has("coverImageUrl")
    ? nullableText(payload.coverImageUrl)
    : (current.coverImageUrl ?? null);
  const coverObjectKey = has("coverObjectKey")
    ? nullableText(payload.coverObjectKey)
    : (current.coverObjectKey ?? null);
  const authorName = (
    has("authorName") ? text(payload.authorName) : (current.authorName ?? "IBXpress")
  ).slice(0, BLOG_LIMITS.authorMax) || "IBXpress";
  const tags = has("tags") ? normalizeTags(payload.tags) : (current.tags ?? []);
  const rawStatus = (
    has("status") ? text(payload.status) : (current.status ?? "draft")
  ).toLowerCase();

  if (!partial || has("title")) {
    if (title.length < BLOG_LIMITS.titleMin) {
      errors.push("Le titre doit contenir au moins 3 caractères.");
    } else if (title.length > BLOG_LIMITS.titleMax) {
      errors.push(`Le titre ne doit pas dépasser ${BLOG_LIMITS.titleMax} caractères.`);
    }
  }

  if (!partial || has("content")) {
    if (content.length < BLOG_LIMITS.contentMin) {
      errors.push(`Le contenu doit contenir au moins ${BLOG_LIMITS.contentMin} caractères.`);
    } else if (content.length > BLOG_LIMITS.contentMax) {
      errors.push("Le contenu est trop long : réduisez l'article ou scindez-le.");
    }
  }

  if (excerpt && excerpt.length > BLOG_LIMITS.excerptMax) {
    errors.push(`Le résumé ne doit pas dépasser ${BLOG_LIMITS.excerptMax} caractères.`);
  }
  if (category && category.length > BLOG_LIMITS.categoryMax) {
    errors.push(`La catégorie ne doit pas dépasser ${BLOG_LIMITS.categoryMax} caractères.`);
  }

  const status = (BLOG_STATUSES as readonly string[]).includes(rawStatus)
    ? (rawStatus as BlogStatus)
    : null;
  if (status === null) errors.push("Statut d'article inconnu (brouillon ou publié).");

  if (coverImageUrl && !isAcceptableImageUrl(coverImageUrl)) {
    errors.push("Le visuel doit être une URL HTTPS valide (image envoyée sur le stockage IBXpress).");
  }
  /* Un article PUBLIÉ exige un visuel : la page publique affiche une carte illustrée. */
  if (status === "published" && !coverImageUrl) {
    errors.push("Un article publié doit avoir une image de couverture.");
  }

  const rawSlug = has("slug") ? text(payload.slug) : (current.slug ?? "");
  const slug = rawSlug.length > 0 ? slugify(rawSlug) : slugify(title);
  if (!isValidSlug(slug)) {
    errors.push("Adresse de l'article invalide : lettres, chiffres et tirets uniquement.");
  }

  if (errors.length > 0) return { ok: false, errors, value: null };

  return {
    ok: true,
    errors: [],
    value: {
      title,
      slug,
      excerpt,
      content,
      category,
      tags,
      coverImageUrl,
      coverObjectKey,
      authorName,
      status: status as BlogStatus,
    },
  };
}

export function readingMinutes(content: string): number {
  const words = String(content ?? "")
    .split(/\s+/)
    .filter((word) => word.length > 0).length;
  return Math.max(1, Math.round(words / 200));
}
