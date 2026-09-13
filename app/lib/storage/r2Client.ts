/**
 * IBXpress – Stockage : accès Cloudflare R2 via l'API S3 (serveur uniquement).
 *
 * R2 expose une API compatible S3 : le SDK AWS v3 est utilisé avec l'endpoint
 * `https://{account}.r2.cloudflarestorage.com`. Aucun secret ne sort d'ici.
 */

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import { HttpError } from "../http";
import {
  isPrivateBucketConfigured,
  isR2Configured,
  r2Endpoint,
  readR2Settings,
  resolveBucketName,
  type R2Settings,
  type StorageBucketId,
} from "./config";
import { isSafeObjectKey } from "./paths";

/** Erreur lisible quand le stockage public n'est pas configuré. */
export function storageNotConfiguredError(): HttpError {
  return new HttpError(
    503,
    "Stockage R2 non configuré : renseignez CLOUDFLARE_R2_ACCOUNT_ID, CLOUDFLARE_R2_ACCESS_KEY_ID, CLOUDFLARE_R2_SECRET_ACCESS_KEY et CLOUDFLARE_R2_BUCKET_NAME.",
  );
}

export function privateStorageNotConfiguredError(): HttpError {
  return new HttpError(
    503,
    "Stockage privé non configuré : renseignez CLOUDFLARE_R2_PRIVATE_BUCKET_NAME (bucket « IBXpress Private »). Les fichiers privés ne sont jamais écrits dans le bucket public.",
  );
}

let cachedClient: S3Client | null = null;
let cachedSignature: string | null = null;

function settingsSignature(settings: R2Settings): string {
  return [settings.accountId, settings.accessKeyId ? "k" : "-", r2Endpoint(settings)].join("|");
}

function client(settings: R2Settings = readR2Settings()): S3Client {
  if (!isR2Configured(settings)) throw storageNotConfiguredError();

  const signature = settingsSignature(settings);
  if (cachedClient && cachedSignature === signature) return cachedClient;

  cachedClient = new S3Client({
    region: "auto",
    endpoint: r2Endpoint(settings) as string,
    credentials: {
      accessKeyId: settings.accessKeyId as string,
      secretAccessKey: settings.secretAccessKey as string,
    },
    // R2 n'accepte pas les en-têtes de checksum ajoutés par défaut par le SDK v3.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  cachedSignature = signature;
  return cachedClient;
}

/** Résout le bucket logique en nom réel ; échoue clairement si non configuré. */
export function requireBucket(
  bucket: StorageBucketId | string,
  settings: R2Settings = readR2Settings(),
): { id: StorageBucketId; name: string } {
  if (!isR2Configured(settings)) throw storageNotConfiguredError();

  const resolved = resolveBucketName(bucket, settings);
  if (resolved) return resolved;

  const key = String(bucket).trim().toLowerCase();
  if (key === "private" || key === "delivery-proofs" || key === "driver-documents") {
    throw privateStorageNotConfiguredError();
  }
  throw new HttpError(500, "Bucket de stockage inconnu.");
}

function assertKey(objectKey: string): string {
  if (!isSafeObjectKey(objectKey)) {
    throw new HttpError(400, "Chemin de fichier refusé.");
  }
  return objectKey;
}

export interface ObjectHead {
  sizeBytes: number;
  mimeType: string;
}

/** Écrit un objet (cas des petits fichiers transmis à l'API). */
export async function putObject(params: {
  bucket: StorageBucketId | string;
  objectKey: string;
  body: ArrayBuffer | Uint8Array;
  mimeType: string;
}): Promise<void> {
  const target = requireBucket(params.bucket);
  const key = assertKey(params.objectKey);

  try {
    await client().send(
      new PutObjectCommand({
        Bucket: target.name,
        Key: key,
        Body: params.body instanceof Uint8Array ? params.body : new Uint8Array(params.body),
        ContentType: params.mimeType,
      }),
    );
  } catch (error) {
    console.error("[storage] put:", error instanceof Error ? error.message : error);
    throw new HttpError(502, "Le fichier n'a pas pu être stocké.");
  }
}

/** Vérifie l'existence d'un objet dans un bucket DONNÉ PAR SON NOM RÉEL.
 *
 * Réservé au diagnostic : permet de savoir si un fichier se trouve dans le bucket
 * configuré ou dans un autre (par exemple un ancien nom de bucket), ce qui
 * explique une URL publique qui ne s'affiche pas alors que le fichier existe.
 */
export async function headObjectInBucket(
  bucketName: string,
  objectKey: string,
): Promise<ObjectHead | null> {
  if (!isR2Configured()) throw storageNotConfiguredError();

  const name = String(bucketName).trim();
  if (!name || !isSafeObjectKey(objectKey)) {
    throw new HttpError(400, "Bucket ou chemin de fichier refusé.");
  }

  try {
    const result = await client().send(new HeadObjectCommand({ Bucket: name, Key: objectKey }));
    return {
      sizeBytes: Number(result.ContentLength ?? 0),
      mimeType: String(result.ContentType ?? "application/octet-stream"),
    };
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "";
    if (errorName === "NotFound" || errorName === "NoSuchKey") return null;
    if (errorName === "NoSuchBucket") {
      return null;
    }
    console.error("[storage] head (bucket brut):", error instanceof Error ? error.message : error);
    throw new HttpError(502, "Vérification du fichier impossible.");
  }
}

/** Vérifie l'existence et les caractéristiques RÉELLES d'un objet. */
export async function headObject(params: {
  bucket: StorageBucketId | string;
  objectKey: string;
}): Promise<ObjectHead | null> {
  const target = requireBucket(params.bucket);
  const key = assertKey(params.objectKey);

  try {
    const result = await client().send(new HeadObjectCommand({ Bucket: target.name, Key: key }));
    return {
      sizeBytes: Number(result.ContentLength ?? 0),
      mimeType: String(result.ContentType ?? "application/octet-stream"),
    };
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "NotFound" || name === "NoSuchKey") return null;
    console.error("[storage] head:", error instanceof Error ? error.message : error);
    throw new HttpError(502, "Vérification du fichier impossible.");
  }
}

/** Supprime un objet. Une absence n'est pas une erreur (opération idempotente). */
export async function deleteObjectFile(params: {
  bucket: StorageBucketId | string;
  objectKey: string;
}): Promise<void> {
  const target = requireBucket(params.bucket);
  const key = assertKey(params.objectKey);

  try {
    await client().send(new DeleteObjectCommand({ Bucket: target.name, Key: key }));
  } catch (error) {
    console.error("[storage] delete:", error instanceof Error ? error.message : error);
  }
}

/** Lit un objet (rare : uniquement si un traitement serveur est nécessaire). */
export async function getObjectBody(params: {
  bucket: StorageBucketId | string;
  objectKey: string;
}): Promise<Uint8Array | null> {
  const target = requireBucket(params.bucket);
  const key = assertKey(params.objectKey);

  try {
    const result = await client().send(new GetObjectCommand({ Bucket: target.name, Key: key }));
    const body = result.Body as { transformToByteArray?: () => Promise<Uint8Array> } | undefined;
    if (!body?.transformToByteArray) return null;
    return await body.transformToByteArray();
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "NoSuchKey" || name === "NotFound") return null;
    console.error("[storage] get:", error instanceof Error ? error.message : error);
    throw new HttpError(502, "Lecture du fichier impossible.");
  }
}

/** Autorisation d'upload direct (PUT présigné) : le fichier ne transite pas par Next.js. */
export async function presignPut(params: {
  bucket: StorageBucketId | string;
  objectKey: string;
  mimeType: string;
  expiresInSeconds?: number;
}): Promise<{ uploadUrl: string; expiresInSeconds: number }> {
  const target = requireBucket(params.bucket);
  const key = assertKey(params.objectKey);
  const expiresIn = Math.min(Math.max(params.expiresInSeconds ?? 600, 60), 3600);

  try {
    const uploadUrl = await getSignedUrl(
      client(),
      new PutObjectCommand({ Bucket: target.name, Key: key, ContentType: params.mimeType }),
      { expiresIn },
    );
    return { uploadUrl, expiresInSeconds: expiresIn };
  } catch (error) {
    console.error("[storage] presign put:", error instanceof Error ? error.message : error);
    throw new HttpError(502, "Autorisation d'upload impossible.");
  }
}

/** URL signée TEMPORAIRE pour consulter un fichier privé (§11). */
export async function presignGet(params: {
  bucket: StorageBucketId | string;
  objectKey: string;
  ttlSeconds?: number;
  downloadName?: string | null;
}): Promise<{ url: string; expiresInSeconds: number }> {
  const target = requireBucket(params.bucket);
  const key = assertKey(params.objectKey);
  const ttl = Math.min(Math.max(params.ttlSeconds ?? 300, 30), 3600);

  try {
    const url = await getSignedUrl(
      client(),
      new GetObjectCommand({
        Bucket: target.name,
        Key: key,
        ...(params.downloadName
          ? {
              ResponseContentDisposition: `attachment; filename="${params.downloadName.replace(/"/g, "")}"`,
            }
          : {}),
      }),
      { expiresIn: ttl },
    );
    return { url, expiresInSeconds: ttl };
  } catch (error) {
    console.error("[storage] presign get:", error instanceof Error ? error.message : error);
    throw new HttpError(502, "Génération de l'accès temporaire impossible.");
  }
}

export { isPrivateBucketConfigured, isR2Configured };
