/**
 * IBXpress – Stockage : politique de validation des fichiers.
 *
 * Module PUR (aucun accès réseau, aucun secret) : les mêmes règles servent au
 * serveur (autorisation d'upload, vérification après upload) et aux tests.
 *
 * Règles IBXpress (§7) :
 *  - vidéo produit : 30 secondes maximum, contrôlées côté client ET côté serveur ;
 *  - type MIME et extension doivent correspondre ;
 *  - taille maximale par catégorie de fichier.
 */

import { STORAGE_SCOPES, type StorageScope, type StorageScopeKind } from "./types";

/** Durée maximale d'une vidéo produit (secondes) — limite fonctionnelle IBXpress. */
export const PRODUCT_VIDEO_MAX_DURATION_SECONDS = 30;

export const MAX_VIDEO_DURATION_SECONDS = PRODUCT_VIDEO_MAX_DURATION_SECONDS;

export interface ScopePolicy {
  kind: StorageScopeKind;
  /** Préfixe de dossier dans le bucket public ou privé. */
  folder: string;
  bucket: "public" | "private";
  mimeTypes: readonly string[];
  maxSizeBytes: number;
  /** Nombre maximum de fichiers de ce type par ressource. */
  maxPerResource: number;
  extension: (mimeType: string) => string;
}

const IMAGE_MIME = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
const VIDEO_MIME = ["video/mp4", "video/quicktime", "video/webm"] as const;
const DOC_MIME = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;

const MB = 1024 * 1024;

function extFromMap(map: Record<string, string>, mimeType: string): string {
  return map[mimeType] ?? "bin";
}

const IMAGE_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

const VIDEO_EXT: Record<string, string> = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};

const DOC_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

/**
 * Politique des pièces jointes de CHAT : images + PDF (voir
 * `SCOPE_POLICIES.chat_attachment`). Volontairement plus étroite que `DOC_MIME`
 * (pas de GIF côté document, pas de PDF côté avatar produit).
 */
const CHAT_MIME = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  /* Médias du chat : vocaux et courts extraits vidéo (demande produit). */
  "audio/mp4",
  "audio/mpeg",
  "audio/webm",
  "audio/ogg",
  "video/mp4",
  "video/quicktime",
  "video/webm",
] as const;

const CHAT_EXT: Record<string, string> = {
  ...IMAGE_EXT,
  "application/pdf": "pdf",
  "audio/mp4": "m4a",
  "audio/mpeg": "mp3",
  "audio/webm": "weba",
  "audio/ogg": "ogg",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};

export const SCOPE_POLICIES: Record<StorageScope, ScopePolicy> = {
  [STORAGE_SCOPES.PRODUCT_IMAGE]: {
    kind: "image",
    folder: "products",
    bucket: "public",
    mimeTypes: IMAGE_MIME,
    maxSizeBytes: 5 * MB,
    maxPerResource: 8,
    extension: (mime) => extFromMap(IMAGE_EXT, mime),
  },
  [STORAGE_SCOPES.PRODUCT_VIDEO]: {
    kind: "video",
    folder: "products",
    bucket: "public",
    mimeTypes: VIDEO_MIME,
    maxSizeBytes: 60 * MB,
    maxPerResource: 1,
    extension: (mime) => extFromMap(VIDEO_EXT, mime),
  },
  [STORAGE_SCOPES.CATEGORY_IMAGE]: {
    kind: "image",
    folder: "categories",
    bucket: "public",
    mimeTypes: IMAGE_MIME,
    maxSizeBytes: 5 * MB,
    maxPerResource: 1,
    extension: (mime) => extFromMap(IMAGE_EXT, mime),
  },
  [STORAGE_SCOPES.SHOP_BANNER]: {
    kind: "image",
    folder: "shops",
    bucket: "public",
    mimeTypes: IMAGE_MIME,
    maxSizeBytes: 8 * MB,
    maxPerResource: 1,
    extension: (mime) => extFromMap(IMAGE_EXT, mime),
  },
  [STORAGE_SCOPES.SHOP_LOGO]: {
    kind: "image",
    folder: "shops",
    bucket: "public",
    mimeTypes: IMAGE_MIME,
    maxSizeBytes: 4 * MB,
    maxPerResource: 1,
    extension: (mime) => extFromMap(IMAGE_EXT, mime),
  },
  [STORAGE_SCOPES.SHOP_GALLERY]: {
    kind: "image",
    folder: "shops",
    bucket: "public",
    mimeTypes: IMAGE_MIME,
    maxSizeBytes: 8 * MB,
    maxPerResource: 6,
    extension: (mime) => extFromMap(IMAGE_EXT, mime),
  },
  [STORAGE_SCOPES.SELLER_AVATAR]: {
    kind: "image",
    folder: "sellers",
    bucket: "public",
    mimeTypes: IMAGE_MIME,
    maxSizeBytes: 4 * MB,
    maxPerResource: 1,
    extension: (mime) => extFromMap(IMAGE_EXT, mime),
  },
  [STORAGE_SCOPES.PROFILE_AVATAR]: {
    kind: "image",
    folder: "avatars",
    bucket: "public",
    mimeTypes: IMAGE_MIME,
    maxSizeBytes: 4 * MB,
    maxPerResource: 1,
    extension: (mime) => extFromMap(IMAGE_EXT, mime),
  },
  [STORAGE_SCOPES.SELLER_DOCUMENT]: {
    kind: "document",
    folder: "sellers",
    bucket: "private",
    mimeTypes: DOC_MIME,
    maxSizeBytes: 10 * MB,
    maxPerResource: 20,
    extension: (mime) => extFromMap(DOC_EXT, mime),
  },
  [STORAGE_SCOPES.DRIVER_DOCUMENT]: {
    kind: "document",
    folder: "drivers",
    bucket: "private",
    mimeTypes: DOC_MIME,
    maxSizeBytes: 10 * MB,
    maxPerResource: 20,
    extension: (mime) => extFromMap(DOC_EXT, mime),
  },
  [STORAGE_SCOPES.ORDER_PROOF]: {
    kind: "image",
    folder: "orders",
    bucket: "private",
    mimeTypes: IMAGE_MIME,
    maxSizeBytes: 8 * MB,
    maxPerResource: 30,
    extension: (mime) => extFromMap(IMAGE_EXT, mime),
  },
  /**
   * Photo de conversation : comme les preuves de livraison — bucket PRIVÉ,
   * types et taille imposés par le serveur, clé construite dans le dossier du
   * fil (`chat/{conversationId}/`). Le client ne choisit jamais le chemin.
   */
  [STORAGE_SCOPES.CHAT_ATTACHMENT]: {
    kind: "image",
    folder: "chat",
    bucket: "private",
    /**
     * Pièces jointes de conversation : images ET **PDF**.
     * Demande produit explicite : un acheteur doit pouvoir envoyer un devis ou
     * une facture au format PDF. Rien d'exécutable n'est accepté (pas de zip,
     * pas d'office) : la surface reste étroite et sûre.
     */
    mimeTypes: CHAT_MIME,
    /* Plafond du scope ; les limites PAR TYPE sont appliquées dans le message
       (8 Mo image/PDF, 10 Mo audio, 25 Mo vidéo). */
    maxSizeBytes: 25 * MB,
    maxPerResource: 60,
    extension: (mime) => extFromMap(CHAT_EXT, mime),
  },
  [STORAGE_SCOPES.DISPUTE_FILE]: {
    kind: "document",
    folder: "disputes",
    bucket: "private",
    mimeTypes: [...DOC_MIME,"video/mp4"],
    maxSizeBytes: 10 * MB,
    maxPerResource: 20,
    extension: (mime) => mime==="video/mp4"?"mp4":extFromMap(DOC_EXT, mime),
  },
  [STORAGE_SCOPES.BANNER_IMAGE]: {
    kind: "image",
    folder: "banners",
    bucket: "public",
    mimeTypes: IMAGE_MIME,
    maxSizeBytes: 8 * MB,
    maxPerResource: 1,
    extension: (mime) => extFromMap(IMAGE_EXT, mime),
  },
  [STORAGE_SCOPES.ADMIN_FILE]: {
    kind: "document",
    folder: "admin",
    bucket: "private",
    mimeTypes: DOC_MIME,
    maxSizeBytes: 10 * MB,
    maxPerResource: 20,
    extension: (mime) => extFromMap(DOC_EXT, mime),
  },
  /*
   * Visuel d'article du blog : PUBLIC (il s'affiche sur `/blog`), 5 Mo maximum,
   * images seulement. Le fichier est déposé par l'administration seule — le
   * contrôle d'accès se fait dans la route d'upload, pas ici.
   */
  [STORAGE_SCOPES.BLOG_IMAGE]: {
    kind: "image",
    folder: "blog",
    bucket: "public",
    mimeTypes: IMAGE_MIME,
    maxSizeBytes: 5 * MB,
    maxPerResource: 1,
    extension: (mime) => extFromMap(IMAGE_EXT, mime),
  },
};

export function getScopePolicy(scope: StorageScope): ScopePolicy {
  return SCOPE_POLICIES[scope];
}

export function isKnownScope(value: unknown): value is StorageScope {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(SCOPE_POLICIES, value);
}

export interface FileValidation {
  ok: boolean;
  errors: string[];
}

/** Vérifie le type MIME et la taille. Aucune confiance dans le nom du fichier. */
export function validateFileForScope(
  scope: StorageScope,
  params: { mimeType: unknown; sizeBytes: unknown },
): FileValidation {
  const policy = SCOPE_POLICIES[scope];
  const errors: string[] = [];

  const mimeType = typeof params.mimeType === "string" ? params.mimeType.trim().toLowerCase() : "";
  if (!mimeType) {
    errors.push("Type de fichier manquant.");
  } else if (!policy.mimeTypes.includes(mimeType)) {
    errors.push(
      `Format non accepté pour ce type de fichier. Formats autorisés : ${policy.mimeTypes.join(", ")}.`,
    );
  }

  const size = typeof params.sizeBytes === "number" ? params.sizeBytes : Number(params.sizeBytes);
  if (!Number.isFinite(size) || size <= 0) {
    errors.push("Taille de fichier invalide.");
  } else if (size > policy.maxSizeBytes) {
    errors.push(
      `Fichier trop volumineux : ${Math.round(size / (1024 * 1024))} Mo (maximum ${Math.round(
        policy.maxSizeBytes / (1024 * 1024),
      )} Mo).`,
    );
  }

  return { ok: errors.length === 0, errors };
}

export interface VideoValidation extends FileValidation {
  durationSeconds: number | null;
}

/**
 * Vérification d'une vidéo produit : type, taille ET durée (30 s maximum).
 * La durée est mesurée côté client (métadonnée vidéo) puis revérifiée côté
 * serveur ; une durée absente est refusée pour ne pas accepter n'importe quoi.
 */
export function validateProductVideo(params: {
  mimeType: unknown;
  sizeBytes: unknown;
  durationSeconds?: unknown;
}): VideoValidation {
  const base = validateFileForScope(STORAGE_SCOPES.PRODUCT_VIDEO, {
    mimeType: params.mimeType,
    sizeBytes: params.sizeBytes,
  });

  const errors = [...base.errors];
  const duration =
    typeof params.durationSeconds === "number"
      ? params.durationSeconds
      : Number(params.durationSeconds);

  if (!Number.isFinite(duration) || duration <= 0) {
    errors.push("Durée de la vidéo illisible : envoyez une vidéo exploitable.");
  } else if (duration > MAX_VIDEO_DURATION_SECONDS) {
    errors.push(
      `Vidéo trop longue : ${Math.round(duration)} s (maximum ${MAX_VIDEO_DURATION_SECONDS} s).`,
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    durationSeconds: Number.isFinite(duration) ? duration : null,
  };
}
