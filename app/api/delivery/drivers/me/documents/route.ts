/**
 * IBXpress – Livraison : documents du livreur (§8 étape 4, §33, §34).
 *
 * GET    : URL signée TEMPORAIRE pour consulter un de ses documents
 *          (jamais d'URL publique, jamais de `storage_path` renvoyé).
 * POST   : dépôt d'un document (multipart/form-data) dans un bucket privé.
 * DELETE : retrait d'un document encore en attente de vérification.
 *
 * Le dépôt d'un document par un livreur déjà approuvé le replace en
 * vérification : ses documents ne sont plus couverts par la vérification
 * précédente (politique centralisée dans DELIVERY_CONFIG.driverOnboarding).
 */

import {
  HttpError,
  getQueryParam,
  handleApiError,
  jsonError,
  jsonOk,
} from "../../../../../lib/http";
import { assertDbOk, createServiceClient, requireDriver } from "../../../../../lib/supabaseServer";
import { DELIVERY_CONFIG } from "../../../../../lib/delivery/config";
import { validateDocumentUploadMeta } from "../../../../../lib/delivery/driverDocuments";
import { mapDriverDocumentRow, toDriverDocumentRow } from "../../../../../lib/delivery/driverMappers";
import {
  createDocumentSignedUrl,
  loadDriverDocument,
  removeDocumentFile,
} from "../../../../../lib/delivery/driverQueries";
import { STORAGE_SCOPES, uploadFile } from "../../../../../lib/storage";
import {
  canDriverUploadDocuments,
  driverStatusAfterDocumentChange,
  isDriverStatus,
} from "../../../../../lib/delivery/driverWorkflow";
import { validateDriverDocumentMetaInput } from "../../../../../lib/delivery/validation";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const { driverId } = await requireDriver(request);
    const documentId = getQueryParam(request, "docId");
    if (!documentId) throw new HttpError(400, "Identifiant de document requis.");

    const supabase = createServiceClient();
    const document = await loadDriverDocument(supabase, driverId, documentId);
    if (!document) return jsonError(404, "Document introuvable.");

    const signed = await createDocumentSignedUrl(supabase, document.storagePath);
    return jsonOk(signed);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const { driverId, status } = await requireDriver(request);

    if (!isDriverStatus(status) || !canDriverUploadDocuments(status)) {
      return jsonError(
        403,
        "Le dépôt de documents n'est pas autorisé avec le statut actuel de votre compte.",
        { status },
      );
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new HttpError(400, "Envoi de fichier invalide.");
    }

    const file = form.get("file");
    if (!(file instanceof File)) throw new HttpError(400, "Fichier manquant.");

    const metaValidation = validateDriverDocumentMetaInput({
      docType: form.get("docType"),
      expiresAt: form.get("expiresAt"),
    });
    if (!metaValidation.ok || !metaValidation.value) {
      return jsonError(400, "Document invalide.", metaValidation.errors);
    }

    const uploadValidation = validateDocumentUploadMeta({
      mimeType: file.type,
      sizeBytes: file.size,
    });
    if (!uploadValidation.ok) {
      return jsonError(400, "Fichier refusé.", uploadValidation.errors);
    }

    const { docType, expiresAt } = metaValidation.value;

    const supabase = createServiceClient();

    // Remplacement : on note l'ancien fichier pour le supprimer après succès.
    const previousRes = await supabase
      .from("driver_documents")
      .select("id, storage_path")
      .eq("driver_id", driverId)
      .eq("doc_type", docType)
      .maybeSingle();
    assertDbOk(previousRes.error, "driver_documents");
    const previousPath =
      previousRes.data && typeof previousRes.data.storage_path === "string"
        ? previousRes.data.storage_path
        : null;

    // STOCKAGE : Cloudflare R2, bucket privé « IBXpress Private ». La clé d'objet
    // est construite par le serveur (`drivers/{id}/documents/{fichier}`) et la
    // taille réelle est relue depuis le stockage après envoi.
    const buffer = await file.arrayBuffer();
    const stored = await uploadFile({
      scope: STORAGE_SCOPES.DRIVER_DOCUMENT,
      resourceId: driverId,
      body: buffer,
      mimeType: file.type,
      sizeBytes: file.size,
      originalName: file.name ?? null,
    });

    const { data, error } = await supabase
      .from("driver_documents")
      .upsert(
        toDriverDocumentRow({
          driverId,
          docType,
          storagePath: stored.objectKey,
          bucket: stored.bucket,
          expiresAt,
        }),
        { onConflict: "driver_id,doc_type" },
      )
      .select(
        "id, driver_id, doc_type, status, expires_at, review_note, reviewed_at, created_at",
      )
      .maybeSingle();

    assertDbOk(error, "driver_documents");
    if (!data) throw new HttpError(500, "Le document n'a pas pu être enregistré.");

    if (previousPath && previousPath !== stored.objectKey) {
      await removeDocumentFile(supabase, previousPath);
    }

    // Re-vérification si nécessaire (livreur approuvé ou expiré).
    const nextStatus = driverStatusAfterDocumentChange(status);
    if (nextStatus !== status) {
      const update = await supabase
        .from("delivery_drivers")
        .update({ status: nextStatus })
        .eq("id", driverId);
      assertDbOk(update.error, "delivery_drivers");
    }

    return jsonOk(
      {
        document: mapDriverDocumentRow(data),
        driverStatus: nextStatus,
        maxSizeBytes: DELIVERY_CONFIG.driverOnboarding.maxDocumentSizeBytes,
        message:
          nextStatus !== status
            ? "Document déposé. Votre dossier repasse en vérification par IBXpress."
            : "Document déposé. Il sera vérifié par IBXpress.",
      },
      201,
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const { driverId } = await requireDriver(request);
    const documentId = getQueryParam(request, "docId");
    if (!documentId) throw new HttpError(400, "Identifiant de document requis.");

    const supabase = createServiceClient();
    const document = await loadDriverDocument(supabase, driverId, documentId);
    if (!document) return jsonError(404, "Document introuvable.");

    // Un document déjà traité ne peut pas être retiré (le livreur en dépose un nouveau).
    if (document.status !== "pending") {
      return jsonError(
        403,
        "Ce document a déjà été traité. Déposez un nouveau fichier pour le remplacer.",
      );
    }

    const { error } = await supabase
      .from("driver_documents")
      .delete()
      .eq("id", document.id)
      .eq("driver_id", driverId);
    assertDbOk(error, "driver_documents");

    await removeDocumentFile(supabase, document.storagePath);

    return jsonOk({ deleted: true, id: document.id });
  } catch (error) {
    return handleApiError(error);
  }
}

