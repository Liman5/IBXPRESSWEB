/**
 * IBXpress – Stockage objet (Cloudflare R2) : configuration serveur.
 *
 * SERVEUR UNIQUEMENT : ce module lit les secrets R2. Il ne doit jamais être
 * importé par un composant client (aucun `NEXT_PUBLIC_*` ici).
 *
 * Variables d'environnement réellement utilisées (déjà présentes dans `.env.local`) :
 *   CLOUDFLARE_R2_ACCOUNT_ID        identifiant de compte Cloudflare
 *   CLOUDFLARE_R2_ACCESS_KEY_ID     clé d'accès S3 (R2)
 *   CLOUDFLARE_R2_SECRET_ACCESS_KEY clé secrète S3 (R2)
 *   CLOUDFLARE_R2_BUCKET_NAME       bucket PUBLIC (fichiers affichables)
 *   CLOUDFLARE_R2_PUBLIC_URL        base d'URL publique du bucket public
 *                                   (`https://cdn.ibxpress.com` en production,
 *                                   ou la Public Development URL r2.dev)
 *
 * Deux variables sont ajoutées par cette migration (voir README_STORAGE.md) :
 *   CLOUDFLARE_R2_PRIVATE_BUCKET_NAME  bucket PRIVÉ (documents, preuves)
 *
 * Les deux buckets sont fournis par Cloudflare ; IBXpress n'en crée pas de
 * nouveau. Le domaine public n'est jamais codé en dur dans les composants.
 */

export const STORAGE_BUCKETS = {
  /** Bucket public : images/vidéos produits, catégories, enseignes, bannières. */
  PUBLIC: "public",
  /** Bucket privé : documents vendeurs/livreurs, preuves, litiges, admin. */
  PRIVATE: "private",
} as const;

export type StorageBucketId = (typeof STORAGE_BUCKETS)[keyof typeof STORAGE_BUCKETS];

export interface R2Settings {
  accountId: string | null;
  accessKeyId: string | null;
  secretAccessKey: string | null;
  publicBucket: string | null;
  privateBucket: string | null;
  /** Base publique normalisée, sans slash final. */
  publicBaseUrl: string | null;
}

function readEnv(name: string): string | null {
  const value = process.env[name];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function normalizeBaseUrl(value: string | null): string | null {
  if (!value) return null;
  const withProtocol = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  return withProtocol.replace(/\/+$/, "");
}

/**
 * Buckets acceptés pour un identifiant logique.
 *
 * `delivery-proofs` et `driver-documents` sont les anciens noms de buckets
 * Supabase Storage : ils restent reconnus pour que les lignes déjà en base
 * (colonne `storage_bucket`) continuent de fonctionner après la migration.
 */
const LEGACY_PRIVATE_BUCKETS = [
  "private",
  "delivery-proofs",
  "driver-documents",
  "ibxpress-private",
  "ibxpress private",
];
const LEGACY_PUBLIC_BUCKETS = ["public", "ibxpress", "ibxpress-storage", "ibxpress storage"];

export function readR2Settings(): R2Settings {
  return {
    accountId: readEnv("CLOUDFLARE_R2_ACCOUNT_ID"),
    accessKeyId: readEnv("CLOUDFLARE_R2_ACCESS_KEY_ID"),
    secretAccessKey: readEnv("CLOUDFLARE_R2_SECRET_ACCESS_KEY"),
    publicBucket: readEnv("CLOUDFLARE_R2_BUCKET_NAME"),
    privateBucket: readEnv("CLOUDFLARE_R2_PRIVATE_BUCKET_NAME"),
    publicBaseUrl: normalizeBaseUrl(readEnv("CLOUDFLARE_R2_PUBLIC_URL")),
  };
}

/** Point d'accès S3 de R2 (dérivé du compte, surchargeable si besoin). */
export function r2Endpoint(settings: R2Settings): string | null {
  const override = readEnv("CLOUDFLARE_R2_ENDPOINT");
  if (override) return override.replace(/\/+$/, "");
  if (!settings.accountId) return null;
  return `https://${settings.accountId}.r2.cloudflarestorage.com`;
}

/** Vrai si les identifiants S3 permettent d'écrire/lire dans R2. */
export function isR2Configured(settings: R2Settings = readR2Settings()): boolean {
  return Boolean(
    settings.accessKeyId && settings.secretAccessKey && r2Endpoint(settings) && settings.publicBucket,
  );
}

/** Vrai si le bucket PRIVÉ est utilisable (aucun repli vers le bucket public). */
export function isPrivateBucketConfigured(settings: R2Settings = readR2Settings()): boolean {
  return isR2Configured(settings) && Boolean(settings.privateBucket);
}

/**
 * Résout un identifiant logique (ou un ancien nom de bucket) vers le nom réel du
 * bucket R2. Renvoie `null` si la configuration manque : l'appelant doit alors
 * échouer explicitement plutôt que d'écrire dans le mauvais bucket.
 */
export function resolveBucketName(
  bucket: StorageBucketId | string,
  settings: R2Settings = readR2Settings(),
): { id: StorageBucketId; name: string } | null {
  const key = String(bucket).trim().toLowerCase();

  if (LEGACY_PRIVATE_BUCKETS.includes(key)) {
    return settings.privateBucket
      ? { id: STORAGE_BUCKETS.PRIVATE, name: settings.privateBucket }
      : null;
  }
  if (LEGACY_PUBLIC_BUCKETS.includes(key)) {
    return settings.publicBucket
      ? { id: STORAGE_BUCKETS.PUBLIC, name: settings.publicBucket }
      : null;
  }
  // Nom explicite : il doit correspondre au bucket configuré, sinon on refuse.
  if (settings.privateBucket && key === settings.privateBucket.toLowerCase()) {
    return { id: STORAGE_BUCKETS.PRIVATE, name: settings.privateBucket };
  }
  if (settings.publicBucket && key === settings.publicBucket.toLowerCase()) {
    return { id: STORAGE_BUCKETS.PUBLIC, name: settings.publicBucket };
  }
  return null;
}

/**
 * État du stockage, exposé par `GET /api/storage/status` pour que le front
 * indique clairement ce qui manque au lieu de deviner.
 */
export interface StorageStatus {
  provider: "cloudflare-r2";
  /** Bucket public + URL publique : nécessaires pour afficher les médias. */
  publicReady: boolean;
  /** Bucket privé : nécessaire pour documents et preuves. */
  privateReady: boolean;
  publicBucketConfigured: boolean;
  privateBucketConfigured: boolean;
  publicUrlConfigured: boolean;
  /** Messages prêts à afficher, en français, sans exposer de secret. */
  messages: string[];
}

export function getStorageStatus(settings: R2Settings = readR2Settings()): StorageStatus {
  const credentialsReady = Boolean(
    settings.accessKeyId && settings.secretAccessKey && r2Endpoint(settings),
  );
  const publicReady = credentialsReady && Boolean(settings.publicBucket);
  const privateReady = credentialsReady && Boolean(settings.privateBucket);

  const messages: string[] = [];
  if (!credentialsReady) {
    messages.push(
      "Identifiants R2 incomplets (CLOUDFLARE_R2_ACCOUNT_ID, CLOUDFLARE_R2_ACCESS_KEY_ID, CLOUDFLARE_R2_SECRET_ACCESS_KEY).",
    );
  }
  if (!settings.publicBucket) {
    messages.push(
      "CLOUDFLARE_R2_BUCKET_NAME n'est pas défini : impossible d'écrire dans le bucket public.",
    );
  }
  if (!settings.publicBaseUrl) {
    messages.push(
      "CLOUDFLARE_R2_PUBLIC_URL est vide : les fichiers seront stockés, mais leur URL publique ne peut pas être calculée. Indiquez le domaine public du bucket (cdn.ibxpress.com ou l'URL de développement r2.dev).",
    );
  }
  if (!settings.privateBucket) {
    messages.push(
      "CLOUDFLARE_R2_PRIVATE_BUCKET_NAME n'est pas défini : les documents privés et les preuves ne peuvent pas être stockés (ils ne seront JAMAIS écrits dans le bucket public).",
    );
  }

  return {
    provider: "cloudflare-r2",
    publicReady,
    privateReady,
    publicBucketConfigured: Boolean(settings.publicBucket),
    privateBucketConfigured: Boolean(settings.privateBucket),
    publicUrlConfigured: Boolean(settings.publicBaseUrl),
    messages,
  };
}
