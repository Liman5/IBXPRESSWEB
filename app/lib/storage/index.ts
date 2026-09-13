/**
 * IBXpress – Stockage : point d'entrée unique.
 *
 * Toute la logique d'accès à Cloudflare R2 passe par ce dossier. Le code métier
 * importe depuis `app/lib/storage` et n'utilise jamais le SDK R2 directement.
 *
 * Deux buckets, une seule logique :
 *   - `IBXpress Storage` (public)  → médias affichables, URL publique
 *   - `IBXpress Private` (privé)   → documents, preuves, litiges, URL signée
 *
 * Compatibilité ascendante : les anciens noms de buckets Supabase Storage
 * (`driver-documents`, `delivery-proofs`) restent reconnus par `resolveBucketName`
 * afin que les lignes déjà en base continuent de fonctionner.
 */

export {
  STORAGE_BUCKETS,
  getStorageStatus,
  isPrivateBucketConfigured,
  isR2Configured,
  r2Endpoint,
  readR2Settings,
  resolveBucketName,
  type R2Settings,
  type StorageBucketId,
  type StorageStatus,
} from "./config";

export {
  analyzeStoredUrl,
  stripQuery,
  type StoredUrlAnalysis,
  type StoredUrlKind,
} from "./urlHealth";

export {
  STORAGE_SCOPES,
  type SignedFileUrl,
  type StorageScope,
  type StorageScopeKind,
  type StoredFile,
  type UploadTicket,
} from "./types";

export {
  MAX_VIDEO_DURATION_SECONDS,
  PRODUCT_VIDEO_MAX_DURATION_SECONDS,
  SCOPE_POLICIES,
  getScopePolicy,
  isKnownScope,
  validateFileForScope,
  validateProductVideo,
  type FileValidation,
  type ScopePolicy,
  type VideoValidation,
} from "./validation";

export {
  buildObjectKey,
  expectedPrefix,
  extensionFor,
  isSafeObjectKey,
  isSafeUuid,
  newFileId,
  objectKeyBelongsTo,
  type PathParts,
} from "./paths";

export {
  bucketForScope,
  prepareUpload,
  publicBaseUrl,
  publicUrlFor,
  removeFile,
  signedUrlFor,
  uploadFile,
  verifyUploadedFile,
  type UploadRequest,
} from "./service";

export {
  headObject,
  headObjectInBucket,
  privateStorageNotConfiguredError,
  storageNotConfiguredError,
  type ObjectHead,
} from "./r2Client";
