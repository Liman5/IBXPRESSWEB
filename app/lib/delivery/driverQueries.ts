/**
 * IBXpress – Livraison : accès serveur aux données des livreurs (SERVEUR UNIQUEMENT).
 *
 * Ce module utilise le client service-role et n'est importé que par des Route
 * Handlers. Il garantit deux choses :
 *  - le `storage_path` des documents n'est jamais renvoyé tel quel au client ;
 *  - le bucket des documents est PRIVÉ et l'accès se fait par URL signée (§33).
 */

import { HttpError } from "../http";
import { STORAGE_BUCKETS, removeFile, signedUrlFor } from "../storage";
import { assertDbOk, createServiceClient } from "../supabaseServer";
import { DELIVERY_CONFIG } from "./config";
import type { DriverDocumentType } from "./driverDocuments";
import { missingRequiredDocuments, submittedRequiredDocuments } from "./driverDocuments";
import { getDriverLevelDefinition } from "./driverLevels";
import {
  mapDriverDocumentRow,
  mapDriverRow,
  mapDriverScoreRow,
  mapDriverVehicleRow,
} from "./driverMappers";
import type {
  DriverDocument,
  DriverLevelDefinition,
  DriverProfile,
  DriverScoreSummary,
  DriverVehicle,
} from "./types";

type ServiceClient = ReturnType<typeof createServiceClient>;

export interface DriverBundle {
  driver: DriverProfile;
  documents: DriverDocument[];
  vehicles: DriverVehicle[];
  score: DriverScoreSummary;
  /** Documents exigés non validés. */
  missingDocuments: DriverDocumentType[];
  /** Documents exigés déposés (hors refusés). */
  submittedDocuments: DriverDocumentType[];
  levelDefinition: DriverLevelDefinition | null;
}

/** Charge la fiche complète d'un livreur (profil, documents, véhicules, score). */
export async function loadDriverBundle(
  supabase: ServiceClient,
  driverId: string,
): Promise<DriverBundle | null> {
  const driverRes = await supabase
    .from("delivery_drivers")
    .select("*")
    .eq("id", driverId)
    .maybeSingle();
  assertDbOk(driverRes.error, "delivery_drivers");
  if (!driverRes.data) return null;

  const driver = mapDriverRow(driverRes.data);

  const [docsRes, vehiclesRes, scoreRes] = await Promise.all([
    supabase
      .from("driver_documents")
      .select("id, driver_id, doc_type, status, expires_at, review_note, reviewed_at, created_at")
      .eq("driver_id", driverId)
      .order("doc_type", { ascending: true }),
    supabase
      .from("driver_vehicles")
      .select("*")
      .eq("driver_id", driverId)
      .order("created_at", { ascending: false }),
    supabase.from("driver_scores").select("*").eq("driver_id", driverId).maybeSingle(),
  ]);

  assertDbOk(docsRes.error, "driver_documents");
  assertDbOk(vehiclesRes.error, "driver_vehicles");
  assertDbOk(scoreRes.error, "driver_scores");

  const documents = (docsRes.data ?? []).map((row) => mapDriverDocumentRow(row));
  const refs = documents.map((document) => ({ docType: document.docType, status: document.status }));

  return {
    driver,
    documents,
    vehicles: (vehiclesRes.data ?? []).map((row) => mapDriverVehicleRow(row)),
    score: mapDriverScoreRow(scoreRes.data ?? null, driver.createdAt),
    missingDocuments: missingRequiredDocuments(refs),
    submittedDocuments: submittedRequiredDocuments(refs),
    levelDefinition: getDriverLevelDefinition(driver.level),
  };
}

/**
 * URL signée TEMPORAIRE vers un fichier privé (§33).
 *
 * STOCKAGE : Cloudflare R2, bucket privé « IBXpress Private ». Les anciens noms
 * de buckets Supabase (`driver-documents`, `delivery-proofs`) restent acceptés
 * pour que les lignes déjà en base continuent de fonctionner.
 */
export async function createSignedPathUrl(
  _supabase: ServiceClient,
  bucket: string,
  storagePath: string,
  ttlSeconds: number,
): Promise<{ url: string; expiresInSeconds: number }> {
  return signedUrlFor({ bucket, objectKey: storagePath, ttlSeconds });
}

/** Suppression d'un fichier (remplacement ou retrait) — idempotente. */
export async function removeStorageFile(
  _supabase: ServiceClient,
  bucket: string,
  storagePath: string,
): Promise<void> {
  await removeFile({ bucket, objectKey: storagePath });
}

/**
 * Bucket PRIVÉ des documents livreurs.
 * R2 n'a pas de « création de bucket » : les deux buckets existent déjà côté
 * Cloudflare. La fonction est conservée pour ne rien casser et renvoie
 * l'identifiant LOGIQUE du bucket privé.
 */
export async function ensureDocumentBucket(_supabase?: ServiceClient): Promise<string> {
  return STORAGE_BUCKETS.PRIVATE;
}

/**
 * URL signée temporaire d'un document livreur (§33).
 * Aucune URL publique n'est jamais stockée en base : le bucket privé n'est pas
 * exposé et l'accès passe toujours par une signature à durée limitée.
 */
export async function createDocumentSignedUrl(
  _supabase: ServiceClient,
  storagePath: string,
  ttlSeconds?: number,
): Promise<{ url: string; expiresInSeconds: number }> {
  const ttl = ttlSeconds ?? DELIVERY_CONFIG.driverOnboarding.signedUrlTtlSeconds;
  return signedUrlFor({
    bucket: STORAGE_BUCKETS.PRIVATE,
    objectKey: storagePath,
    ttlSeconds: ttl,
  });
}

/** Suppression d'un fichier du bucket privé (remplacement ou retrait). */
export async function removeDocumentFile(
  _supabase: ServiceClient,
  storagePath: string,
): Promise<void> {
  await removeFile({ bucket: STORAGE_BUCKETS.PRIVATE, objectKey: storagePath });
}


export interface DriverDocumentRecord {
  id: string;
  driverId: string;
  docType: string;
  status: string;
  storagePath: string;
  storageBucket: string;
}

/**
 * Charge la ligne brute d'un document (avec son chemin privé).
 * Réservé au serveur : utilisé pour générer une URL signée ou supprimer un fichier.
 */
export async function loadDriverDocument(
  supabase: ServiceClient,
  driverId: string,
  documentId: string,
): Promise<DriverDocumentRecord | null> {
  const { data, error } = await supabase
    .from("driver_documents")
    .select("id, driver_id, doc_type, status, storage_path, storage_bucket")
    .eq("id", documentId)
    .eq("driver_id", driverId)
    .maybeSingle();

  assertDbOk(error, "driver_documents");
  if (!data) return null;

  return {
    id: String(data.id),
    driverId: String(data.driver_id),
    docType: String(data.doc_type),
    status: String(data.status),
    storagePath: String(data.storage_path),
    storageBucket: String(data.storage_bucket),
  };
}
