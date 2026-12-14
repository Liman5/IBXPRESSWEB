/**
 * IBXpress – Stockage : API de haut niveau utilisée par le code métier.
 *
 * Le reste du projet ne doit PAS appeler le SDK R2 directement : tout passe par
 * ce module (upload, suppression, URL publique, URL signée, vérification).
 *
 * Règle de sécurité : le bucket est déduit de la POLITIQUE du scope, jamais
 * fourni par le client.
 */

import { HttpError } from "../http";
import { STORAGE_BUCKETS, readR2Settings, type StorageBucketId } from "./config";
import { buildObjectKey, newFileId } from "./paths";
import { deleteObjectFile, headObject, presignGet, presignPut, putObject } from "./r2Client";
import { SCOPE_POLICIES, validateFileForScope } from "./validation";
import { normalizeMimeType } from "./mime";
import type { SignedFileUrl, StorageScope, StoredFile, UploadTicket } from "./types";

/** Base publique configurée (jamais codée en dur dans les composants). */
export function publicBaseUrl(): string | null {
  return readR2Settings().publicBaseUrl;
}

/**
 * URL publique d'un fichier. Renvoie `null` si le domaine public n'est pas
 * configuré : l'appelant doit alors afficher un message clair plutôt qu'une URL
 * inventée (`r2.dev` n'est jamais construit automatiquement).
 */
export function publicUrlFor(bucket: StorageBucketId, objectKey: string): string | null {
  if (bucket !== STORAGE_BUCKETS.PUBLIC) return null;
  const base = publicBaseUrl();
  if (!base) return null;
  return `${base}/${objectKey.replace(/^\/+/, "")}`;
}

/** Bucket imposé par la politique du scope. */
export function bucketForScope(scope: StorageScope): StorageBucketId {
  return SCOPE_POLICIES[scope].bucket === "private"
    ? STORAGE_BUCKETS.PRIVATE
    : STORAGE_BUCKETS.PUBLIC;
}

/**
 * Type MIME SANS PARAMÈTRES (voir `mime.ts` : module partagé avec le navigateur).
 */
export { normalizeMimeType } from "./mime";

export interface UploadRequest {
  voiceKey?:string;
  scope: StorageScope;
  /** Propriétaire du fichier, issu de l'identité VÉRIFIÉE côté serveur. */
  resourceId: string;
  slug?: string | null;
  mimeType: string;
  sizeBytes: number;
  originalName?: string | null;
}

/**
 * Prépare un upload et renvoie le chemin + l'autorisation d'écriture.
 * Le fichier est ensuite envoyé DIRECTEMENT au stockage (pas de transit complet
 * par Next.js) ; `verifyUploadedFile` vérifie ensuite qu'il existe réellement.
 */
export async function prepareUpload(request: UploadRequest): Promise<UploadTicket> {
  /* Type normalisé (sans `;codecs=…`) : la liste blanche compare des types de base. */
  const cleanMime = normalizeMimeType(request.mimeType);

  const validation = validateFileForScope(request.scope, {
    mimeType: cleanMime,
    sizeBytes: request.sizeBytes,
  });
  if (!validation.ok) {
    throw new HttpError(400, validation.errors[0] ?? "Fichier refusé.", {
      errors: validation.errors,
    });
  }

  const bucket = bucketForScope(request.scope);
  const mimeType = cleanMime;
  const objectKey = buildObjectKey(
    { scope: request.scope, resourceId: request.resourceId, slug: request.slug ?? null },
    request.voiceKey??newFileId(),
    mimeType,
  );

  const { uploadUrl, expiresInSeconds } = await presignPut({ bucket, objectKey, mimeType,exclusive:!!request.voiceKey });
  const exists=request.voiceKey?!!await headObject({bucket,objectKey}):false;

  return {
    bucket,
    objectKey,
    uploadUrl,
    method: "PUT",
    headers: { "Content-Type": mimeType,...(request.voiceKey?{"If-None-Match":"*"}:{}) },
    ...(exists?{alreadyUploaded:true}:{}),
    expiresInSeconds,
    publicUrl: publicUrlFor(bucket, objectKey),
    maxSizeBytes: SCOPE_POLICIES[request.scope].maxSizeBytes,
  };
}

/**
 * Vérifie auprès du stockage que le fichier annoncé existe bien, puis renvoie sa
 * description. Le serveur ne fait JAMAIS confiance aux métadonnées du client :
 * type et taille sont relus depuis R2.
 */
export async function verifyUploadedFile(params: {
  bucket: StorageBucketId;
  objectKey: string;
  expectedMimeType?: string | null;
  originalName?: string | null;
}): Promise<StoredFile> {
  const head = await headObject({ bucket: params.bucket, objectKey: params.objectKey });
  if (!head) {
    throw new HttpError(
      409,
      "Le fichier n'a pas été trouvé dans le stockage : l'envoi a échoué ou la session a expiré.",
    );
  }

  const mimeType = head.mimeType || params.expectedMimeType || "application/octet-stream";
  if (params.expectedMimeType && params.expectedMimeType.toLowerCase() !== mimeType.toLowerCase()) {
    throw new HttpError(
      400,
      `Le type réel du fichier (${mimeType}) ne correspond pas au type annoncé.`,
    );
  }

  return {
    bucket: params.bucket,
    objectKey: params.objectKey,
    publicUrl: publicUrlFor(params.bucket, params.objectKey),
    mimeType,
    sizeBytes: head.sizeBytes,
    originalName: params.originalName ?? null,
  };
}

/** Upload serveur d'un petit fichier (aucune présignature nécessaire). */
export async function uploadFile(params: {
  scope: StorageScope;
  resourceId: string;
  slug?: string | null;
  body: ArrayBuffer | Uint8Array;
  mimeType: string;
  sizeBytes: number;
  originalName?: string | null;
}): Promise<StoredFile> {
  const validation = validateFileForScope(params.scope, {
    mimeType: params.mimeType,
    sizeBytes: params.sizeBytes,
  });
  if (!validation.ok) {
    throw new HttpError(400, validation.errors[0] ?? "Fichier refusé.", {
      errors: validation.errors,
    });
  }

  const bucket = bucketForScope(params.scope);
  const mimeType = params.mimeType.trim().toLowerCase();
  const objectKey = buildObjectKey(
    { scope: params.scope, resourceId: params.resourceId, slug: params.slug ?? null },
    newFileId(),
    mimeType,
  );

  await putObject({ bucket, objectKey, body: params.body, mimeType });

  const head = await headObject({ bucket, objectKey });
  if (!head) throw new HttpError(502, "Le fichier n'a pas pu être vérifié après envoi.");

  return {
    bucket,
    objectKey,
    publicUrl: publicUrlFor(bucket, objectKey),
    mimeType: head.mimeType || mimeType,
    sizeBytes: head.sizeBytes || params.sizeBytes,
    originalName: params.originalName ?? null,
  };
}

/**
 * Suppression d'un fichier (idempotente).
 *
 * Renvoie `true` si l'objet n'existe plus, `false` si le stockage a refusé :
 * l'appelant peut alors informer l'utilisateur au lieu de supposer le succès.
 */
export async function removeFile(file: {
  bucket: StorageBucketId | string;
  objectKey: string;
}): Promise<boolean> {
  return deleteObjectFile({ bucket: file.bucket, objectKey: file.objectKey });
}

/** URL signée temporaire pour consulter un fichier privé. */
export async function signedUrlFor(file: {
  bucket: StorageBucketId | string;
  objectKey: string;
  ttlSeconds?: number;
  downloadName?: string | null;
}): Promise<SignedFileUrl> {
  return presignGet(file);
}
