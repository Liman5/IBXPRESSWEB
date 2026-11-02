/**
 * IBXpress – Live shopping : REGLES PURES (aucune base, aucun reseau).
 *
 * Tout ce qui decide « qui peut diffuser », « ce message est-il acceptable »,
 * « faut-il refuser ce message » vit ici : ces decisions sont donc testables
 * sans navigateur ni Supabase (voir tests/live/livePolicy.test.ts), et le
 * serveur comme l'interface appliquent EXACTEMENT la meme regle.
 */

/* ─────────────────────────────── Constantes ─────────────────────────────── */

export const LIVE_TITLE_MIN_LENGTH = 3;
export const LIVE_TITLE_MAX_LENGTH = 120;

export const CHAT_MAX_LENGTH = 300;
/**
 * INVITÉS (sans compte) : ils peuvent écrire, mais avec une cadence plus lente
 * et un message plus court. C'est la contrepartie d'un chat ouvert à tous.
 */
export const CHAT_GUEST_MAX_LENGTH = 140;
export const CHAT_GUEST_MIN_INTERVAL_MS = 5000;
/** Une personne ne peut ecrire qu'un message par seconde (§ prompt 6). */
export const CHAT_MIN_INTERVAL_MS = 1000;
/** Taille d'une page de messages renvoyee au navigateur. */
export const CHAT_PAGE_SIZE = 50;

export const REPORT_REASONS = ["contenu", "arnaque", "mineur", "autre"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const LIVE_STATUSES = ["live", "ended", "blocked"] as const;
export type LiveStatus = (typeof LIVE_STATUSES)[number];

/** Roles possibles pour entrer dans une salle. */
export type LiveRole = "publisher" | "viewer";
/** Resultat d'une demande d'acces. */
export type LiveAccess = LiveRole | "blocked";

const UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/* ─────────────────────────────── Titre du live ──────────────────────────── */

export interface Validation<T> {
  ok: boolean;
  value?: T;
  errors: string[];
}

export function normalizeLiveTitle(raw: unknown): Validation<string> {
  const title = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  const errors: string[] = [];

  if (title.length < LIVE_TITLE_MIN_LENGTH) {
    errors.push(`Le titre doit contenir au moins ${LIVE_TITLE_MIN_LENGTH} caractères.`);
  }
  if (title.length > LIVE_TITLE_MAX_LENGTH) {
    errors.push(`Le titre ne peut pas dépasser ${LIVE_TITLE_MAX_LENGTH} caractères.`);
  }

  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, value: title, errors: [] };
}

/* ────────────────────────────────── Chat ────────────────────────────────── */

/**
 * Mots interdits : liste VOLONTAIREMENT courte et sans variantes exotiques.
 * Le filtre attrape l'evident (insultes, arnaque explicite) ; la moderation
 * humaine (suppression par le vendeur, coupure par l'admin) reste la vraie
 * protection. Une liste trop large bloquerait des phrases innocentes.
 */
export const BANNED_WORDS = [
  "connard",
  "connasse",
  "enculé",
  "encule",
  "salope",
  "putain",
  "ntm",
  "fdp",
  "batard",
  "bâtard",
  "escroc",
  "arnaqueur",
  "voleur",
  "pédophile",
  "pedophile",
];

/** Retire les accents et la casse pour comparer sans faux negatifs. */
export function foldForModeration(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Premier mot interdit trouve, ou `null`. */
export function findBannedWord(text: string): string | null {
  const folded = foldForModeration(text);
  for (const word of BANNED_WORDS) {
    const needle = foldForModeration(word);
    // Frontieres simples : evite de bloquer un mot plus long qui contiendrait
    // la suite de caracteres par hasard, tout en attrapant « putain!!! ».
    const pattern = new RegExp(`(^|[^a-z0-9])${needle}([^a-z0-9]|$)`);
    if (pattern.test(folded)) return word;
  }
  return null;
}

/**
 * Validation d'un message de chat.
 * Regles : non vide, longueur bornee, pas de caractere de controle, pas de mot
 * interdit, pas de suite de 12 caracteres identiques (spam visuel).
 */
export function validateChatBody(raw: unknown): Validation<string> {
  if (typeof raw !== "string") {
    return { ok: false, errors: ["Le message est vide."] };
  }

  // Caracteres de controle (hors saut de ligne, ramene a une espace).
  const cleaned = raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\n+/g, " ")
    .trim();

  if (cleaned.length === 0) {
    return { ok: false, errors: ["Le message est vide."] };
  }
  if (cleaned.length > CHAT_MAX_LENGTH) {
    return {
      ok: false,
      errors: [`Le message ne peut pas dépasser ${CHAT_MAX_LENGTH} caractères.`],
    };
  }
  if (/(.)\1{11,}/u.test(cleaned)) {
    return { ok: false, errors: ["Message refusé : caractères répétés (spam)."] };
  }

  const banned = findBannedWord(cleaned);
  if (banned) {
    return {
      ok: false,
      errors: ["Message refusé : il contient un mot interdit sur IBXpress."],
    };
  }

  return { ok: true, value: cleaned, errors: [] };
}

/**
 * Limite « 1 message par seconde ».
 * Une date inconnue (jamais ecrit) autorise toujours le message.
 */
export function canPostMessage(
  lastPostedAtMs: number | null | undefined,
  nowMs: number,
  minIntervalMs = CHAT_MIN_INTERVAL_MS,
): boolean {
  if (typeof lastPostedAtMs !== "number" || !Number.isFinite(lastPostedAtMs)) return true;
  if (!Number.isFinite(nowMs)) return true;
  const interval =
    Number.isFinite(minIntervalMs) && minIntervalMs > 0 ? minIntervalMs : CHAT_MIN_INTERVAL_MS;
  return nowMs - lastPostedAtMs >= interval;
}

/**
 * Identifiant d'invité : UUID fourni par le navigateur et conservé localement.
 * Il sert UNIQUEMENT à appliquer la cadence anti-spam ; il n'est jamais affiché
 * et il n'est jamais écrit en base.
 */
export function isValidGuestId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(value)
  );
}

/** Nom affiché d'un invité : jamais choisi par lui (« Invité 3F2A »). */
export function guestAuthorName(guestId: string): string {
  const suffix = guestId.replace(/[^a-zA-Z0-9]/g, "").slice(-4).toUpperCase();
  return suffix.length === 4 ? `Invité ${suffix}` : "Invité";
}

/** Nom affiche : borne et nettoye (JAMAIS une adresse e-mail). */
export function sanitizeAuthorName(raw: unknown, fallback = "Spectateur"): string {
  const value = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  // Une valeur contenant « @ » est tronquee AVANT l'arobase : aucune adresse
  // e-mail ne doit apparaitre dans un nom public, meme si un profil en contient.
  const publicValue = value.includes("@") ? value.split("@")[0].trim() : value;
  if (publicValue.length === 0) return fallback;
  return publicValue.slice(0, 40);
}

/**
 * Message clair, en francais, pour les erreurs camera/micro les plus courantes.
 * `getUserMedia` et LiveKit renvoient des `DOMException` nommees : on traduit.
 */
export function friendlyMediaError(error: unknown): string {
  const name =
    typeof error === "object" && error !== null && "name" in error
      ? String((error as { name?: unknown }).name ?? "")
      : "";

  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Accès à la caméra ou au micro refusé. Autorisez-le dans les réglages du navigateur, puis réessayez.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "Aucune caméra ou aucun micro détecté sur cet appareil.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "La caméra est déjà utilisée par une autre application. Fermez-la puis réessayez.";
  }
  if (name === "OverconstrainedError") {
    return "Cette caméra ne prend pas en charge la qualité demandée.";
  }
  return "La connexion vidéo a échoué. Vérifiez votre réseau puis réessayez.";
}

/* ─────────────────────────── Acces / roles / salles ─────────────────────── */

export interface LiveAccessInput {
  /** La personne est-elle connectee ? */
  authenticated: boolean;
  /** Est-elle le proprietaire du live ? */
  isOwner: boolean;
  /** Est-elle un vendeur VERIFIE (jamais deduit du navigateur) ? */
  isVerifiedSeller: boolean;
  /** Statut du live en base. */
  liveStatus: LiveStatus;
  /** La personne est-elle bloquee par le vendeur ? */
  banned?: boolean;
}

/**
 * Decision d'acces, appliquee par le serveur.
 *
 *  - diffuseur : connecte ET proprietaire du live ET vendeur verifie ET live en cours ;
 *  - spectateur : tout le reste (y compris une personne non connectee) ;
 *  - bloque : banni du live, ou live termine/coupe (on ne delivre aucun jeton).
 */
export function resolveLiveAccess(input: LiveAccessInput): LiveAccess {
  if (input.banned === true) return "blocked";
  if (input.liveStatus !== "live") return "blocked";

  const canPublish =
    input.authenticated && input.isOwner && input.isVerifiedSeller && input.liveStatus === "live";

  return canPublish ? "publisher" : "viewer";
}

/** Le role obtenu autorise-t-il la publication audio/video ? */
export function roleCanPublish(role: LiveAccess): boolean {
  return role === "publisher";
}

/** Identite LiveKit stable : impossible de se faire passer pour quelqu'un d'autre. */
export function identityForUser(userId: string): string {
  return `user:${userId}`;
}

/** Identite d'un spectateur anonyme (aucun droit d'ecriture). */
export function identityForGuest(random: string): string {
  const safe = String(random).replace(/[^a-zA-Z0-9]/g, "").slice(0, 24) || "guest";
  return `guest:${safe}`;
}

/** Le nom de salle est TOUJOURS derive de l'identifiant du live. */
export function roomNameForLive(liveId: string): string {
  return `ibx-live-${liveId}`;
}

/** Verifie qu'un nom de salle est bien celui genere par IBXpress. */
export function isIbxRoomName(name: unknown): boolean {
  return typeof name === "string" && /^ibx-live-[0-9a-fA-F-]{36}$/.test(name);
}

/* ─────────────────────── Messages de donnees (temps reel) ─────────────────── */

export interface LiveChatMessage {
  id: string;
  liveId: string;
  authorId: string;
  authorName: string;
  isSeller: boolean;
  body: string;
  createdAt: string;
  isDeleted?: boolean;
}

/** Evenements envoyes par le SERVEUR aux navigateurs (jamais par un spectateur). */
/** Longueur maximale d'une URL d'avatar acceptée dans les métadonnées LiveKit. */
export const AVATAR_URL_MAX_LENGTH = 500;

/**
 * URL d'avatar SÛRE : uniquement HTTPS, jamais de `data:` ni de `javascript:`.
 * Une valeur invalide devient `null` (aucun avatar affiché).
 */
export function sanitizeAvatarUrl(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const value = input.trim();
  if (value.length === 0 || value.length > AVATAR_URL_MAX_LENGTH) return null;
  if (!/^https:\/\//i.test(value)) return null;
  return value;
}

/**
 * Message d'arrivée GROUPÉ : une personne → « X a rejoint », plusieurs → « N
 * personnes ont rejoint ». Aucun nom n'est inventé si la liste est vide.
 */
export function groupJoinNotice(names: unknown): string | null {
  if (!Array.isArray(names)) return null;
  const valid = names
    .map((name) => sanitizeAuthorName(name, ""))
    .filter((name) => name.length > 0);
  if (valid.length === 0) return null;
  if (valid.length === 1) return `${valid[0]} a rejoint le live`;
  return `${valid.length} personnes ont rejoint le live`;
}

/** Étiquettes AUTORISÉES sur la carte produit (aucun texte libre). */
export const LIVE_LABELS = [
  "Livraison offerte",
  "Stock limité",
  "Nouveau",
  "Prix du live",
] as const;

export type LiveLabel = (typeof LIVE_LABELS)[number];

/** Tableau de tailles : texte borné, une ligne par taille. */
export function sanitizeSizeGuideText(input: unknown): string {
  if (typeof input !== "string") return "";
  const cleaned = input
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, 15)
    .join("\n");
  return cleaned.slice(0, 400);
}

/** Garde uniquement les étiquettes de la liste fermée, sans doublon. */
export function sanitizeLiveLabels(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const allowed = LIVE_LABELS as readonly string[];
  return [
    ...new Set(
      input.filter(
        (value): value is string => typeof value === "string" && allowed.includes(value),
      ),
    ),
  ];
}

/** Annonce mobile du vendeur : texte + position RELATIVE (0..1) sur la vidéo. */
export interface LiveOverlay {
  text: string;
  x: number;
  y: number;
  visible: boolean;
}

export const LIVE_OVERLAY_MAX_TEXT = 120;

/**
 * Nettoie une annonce reçue du client : jamais de HTML, jamais de position hors
 * écran, jamais un texte vide. `null` = aucune annonce.
 */
export function sanitizeLiveOverlay(input: unknown): LiveOverlay | null {
  if (!input || typeof input !== "object") return null;
  const value = input as Record<string, unknown>;

  const rawText = typeof value.text === "string" ? value.text : "";
  const text = rawText.replace(/\s+/g, " ").trim().slice(0, LIVE_OVERLAY_MAX_TEXT);
  if (text.length === 0) return null;

  const clamp = (amount: unknown, fallback: number) => {
    const number = typeof amount === "number" && Number.isFinite(amount) ? amount : fallback;
    return Math.min(1, Math.max(0, Number(number.toFixed(4))));
  };

  return {
    text,
    x: clamp(value.x, 0.5),
    y: clamp(value.y, 0.22),
    visible: value.visible !== false,
  };
}

/**
 * MÉDIAS DU PRODUIT PRÉSENTÉ (galerie + clip), à partir des trois sources
 * réelles : `products.image_url`, `products.images[]` (historique) puis
 * `product_media` (ordre `position`). Sans doublon, uniquement des URL
 * publiques (`https://`). Les vidéos ne sont jamais prises pour des images.
 *
 * Fonction PURE (aucune base, aucun réseau) : elle est donc testable et c'est
 * elle qui décide de ce que le vendeur peut sélectionner.
 */
export function buildProductMedia(input: {
  mainImage?: unknown;
  legacyImages?: unknown;
  videoUrl?: unknown;
  mediaRows?: Array<{ public_url?: unknown; media_type?: unknown }>;
}): { images: string[]; videoUrl: string | null } {
  const images: string[] = [];

  const add = (raw: unknown) => {
    const url = sanitizeAvatarUrl(raw);
    if (url && !images.includes(url)) images.push(url);
  };

  add(input.mainImage);

  const legacy = Array.isArray(input.legacyImages) ? input.legacyImages : [];
  for (const raw of legacy) add(raw);

  let videoUrl = sanitizeAvatarUrl(input.videoUrl);

  for (const row of input.mediaRows ?? []) {
    const url = sanitizeAvatarUrl(row?.public_url);
    if (!url) continue;
    if (row?.media_type === "image") {
      if (!images.includes(url)) images.push(url);
    } else if (row?.media_type === "video") {
      if (!videoUrl) videoUrl = url;
    }
  }

  return { images: images.slice(0, 12), videoUrl };
}

export type LiveEvent =
  | { type: "featured"; productId: string | null }
  | { type: "chat"; message: LiveChatMessage }
  | { type: "chat-deleted"; messageId: string }
  | { type: "pinned"; message: LiveChatMessage | null }
  | { type: "overlay"; overlay: LiveOverlay | null }
  | { type: "presentation"; sizeGuide: string; labels: string[]; productImageUrl: string | null; clipUrl: string | null }
  | { type: "like"; total: number }
  | { type: "ended"; reason?: string }
  | { type: "kicked"; userId: string };

/**
 * Analyse d'un message de chat reçu par le canal de données. Tolérante : toute
 * charge inattendue donne `null` plutôt qu'une exception.
 */
function parseChatMessage(raw: unknown): LiveChatMessage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.body !== "string") return null;

  return {
    id: row.id,
    liveId: typeof row.liveId === "string" ? row.liveId : "",
    authorId: typeof row.authorId === "string" ? row.authorId : "",
    authorName: sanitizeAuthorName(row.authorName),
    isSeller: row.isSeller === true,
    body: row.body.slice(0, CHAT_MAX_LENGTH),
    createdAt: typeof row.createdAt === "string" ? row.createdAt : new Date().toISOString(),
  };
}

/**
 * Analyse TOLERANTE d'un message de donnees : l'interface ne doit jamais
 * planter a cause d'une charge inattendue (autre application, version future).
 */
export function parseLiveEvent(raw: unknown): LiveEvent | null {
  if (typeof raw !== "string" || raw.length === 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;

  const value = parsed as Record<string, unknown>;
  switch (value.type) {
    case "featured":
      return {
        type: "featured",
        productId: typeof value.productId === "string" ? value.productId : null,
      };
    case "chat": {
      const message = parseChatMessage(value.message);
      return message ? { type: "chat", message } : null;
    }
    case "pinned": {
      // `null` = l'épinglage a été retiré.
      if (value.message === null || value.message === undefined) {
        return { type: "pinned", message: null };
      }
      return { type: "pinned", message: parseChatMessage(value.message) };
    }
    case "overlay": {
      // `null` (ou un contenu invalide) = l'annonce mobile est retirée.
      return {
        type: "overlay",
        overlay: value.overlay ? sanitizeLiveOverlay(value.overlay) : null,
      };
    }
    case "presentation":
      return {
        type: "presentation",
        sizeGuide: sanitizeSizeGuideText(value.sizeGuide),
        labels: sanitizeLiveLabels(value.labels),
        productImageUrl: sanitizeAvatarUrl(value.productImageUrl),
        clipUrl: sanitizeAvatarUrl(value.clipUrl),
      };
    case "chat-deleted":
      return typeof value.messageId === "string"
        ? { type: "chat-deleted", messageId: value.messageId }
        : null;
    case "like": {
      const total = Number(value.total);
      return { type: "like", total: Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0 };
    }
    case "ended":
      return {
        type: "ended",
        reason: typeof value.reason === "string" ? value.reason.slice(0, 200) : undefined,
      };
    case "kicked":
      return typeof value.userId === "string" ? { type: "kicked", userId: value.userId } : null;
    default:
      return null;
  }
}

/* ───────────────────── Repli HTTP (canal de données) ─────────────────────── */

/**
 * Faut-il activer le sondage HTTP de repli ?
 *
 * Le temps réel LiveKit est la source normale. Le sondage ne doit démarrer QUE
 * si le canal de données ne peut pas faire son travail : connexion perdue, en
 * reconnexion, ou qualité réseau « poor »/« lost » (les messages de données
 * peuvent alors être perdus). Sinon : aucun appel périodique.
 *
 * Les valeurs sont comparées en minuscules pour ne dépendre d'aucun enum
 * runtime : la même règle s'applique au navigateur et aux tests.
 */
export function shouldFallbackToPolling(status: string, connectionQuality: string): boolean {
  const state = String(status ?? "").toLowerCase();
  const quality = String(connectionQuality ?? "").toLowerCase();

  if (state === "disconnected" || state === "reconnecting") return true;
  if (quality === "poor" || quality === "lost") return true;
  return false;
}

/* ───────────────────────── Estimation de la data ─────────────────────────── */

/**
 * Estimation SIMPLE de la consommation, pour l'avertissement « data limitee ».
 * Volontairement approximative : on prefere un ordre de grandeur honnete a une
 * fausse precision. `kbps` = debit moyen suppose.
 */
export function estimateDataUsageMb(minutes: number, kbps: number): number {
  const safeMinutes = Number.isFinite(minutes) && minutes > 0 ? minutes : 0;
  const safeKbps = Number.isFinite(kbps) && kbps > 0 ? kbps : 0;
  const megabytes = (safeKbps * 1000 * safeMinutes * 60) / 8 / 1_000_000;
  return Math.round(megabytes * 10) / 10;
}
