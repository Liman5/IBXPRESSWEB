/**
 * IBXpress – Photo de profil (§9, §33).
 *
 * POST /api/profile/avatar
 *   { objectKey }
 * Enregistre dans `profiles.avatar_url` une image stockée dans le bucket public
 * `IBXpress Storage` (`avatars/{userId}/…`).
 *
 * DELETE : retire l'avatar (fichier du stockage + colonne remise à NULL).
 *
 * L'utilisateur vient de la session ; la clé d'objet doit appartenir à SON
 * dossier : personne ne peut publier l'avatar d'un autre.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import {
  STORAGE_BUCKETS,
  STORAGE_SCOPES,
  analyzeStoredUrl,
  objectKeyBelongsTo,
  publicUrlFor,
  removeFile,
  verifyUploadedFile,
} from "../../../lib/storage";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();

    const { data, error } = await supabase
      .from("profiles")
      .select("avatar_url, full_name, email")
      .eq("id", user.id)
      .maybeSingle();

    if (error) return jsonError(500, `Lecture du profil impossible : ${error.message}`);

    const stored = typeof data?.avatar_url === "string" ? data.avatar_url : null;

    /**
     * RÉPARATION AUTOMATIQUE.
     *
     * Une URL signée (ou un point d'accès S3) s'affiche quelques minutes puis
     * cesse de fonctionner : c'est le symptôme « la photo disparaît après
     * rechargement ». On recalcule donc l'URL PERMANENTE à partir de la clé
     * d'objet déduite du chemin, et on corrige la valeur en base une fois pour
     * toutes. Le fichier lui-même n'est jamais touché.
     */
    let avatarUrl = stored;
    const analysis = stored ? analyzeStoredUrl(stored) : null;

    if (analysis && analysis.kind !== "public_permanent" && analysis.objectKey) {
      const belongsToUser = objectKeyBelongsTo(analysis.objectKey, {
        scope: STORAGE_SCOPES.PROFILE_AVATAR,
        resourceId: user.id,
      });
      const canonical = belongsToUser
        ? publicUrlFor(STORAGE_BUCKETS.PUBLIC, analysis.objectKey)
        : null;

      if (canonical) {
        avatarUrl = canonical;
        const { error: repairError } = await supabase
          .from("profiles")
          .update({ avatar_url: canonical })
          .eq("id", user.id);
        if (repairError) {
          console.error("[profile] réparation de l'URL de la photo:", repairError.message);
        }
      }
    }

    return jsonOk({
      avatarUrl,
      repaired: avatarUrl !== stored,
      storedKind: analysis?.kind ?? null,
      fullName: data?.full_name ?? null,
      email: data?.email ?? user.email ?? null,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const payload = await readJsonBody(request);

    const objectKey = typeof payload.objectKey === "string" ? payload.objectKey : "";
    if (!objectKey) return jsonError(400, "Fichier manquant.");

    if (
      !objectKeyBelongsTo(objectKey, {
        scope: STORAGE_SCOPES.PROFILE_AVATAR,
        resourceId: user.id,
      })
    ) {
      return jsonError(400, "Ce fichier n'appartient pas à votre profil.");
    }

    // Vérification réelle dans le stockage : taille et type relus depuis R2.
    const stored = await verifyUploadedFile({ bucket: "public", objectKey });
    if (!stored.publicUrl) {
      return jsonError(
        503,
        "CLOUDFLARE_R2_PUBLIC_URL n'est pas configurée : l'URL publique de la photo ne peut pas être calculée.",
      );
    }

    /**
     * GARDE-FOU : on n'enregistre JAMAIS en base une URL qui expirera.
     * Une URL signée ou pointant vers le point d'accès S3 fonctionne quelques
     * minutes puis casse (image invisible après rechargement) : on refuse la
     * valeur et on explique quoi corriger.
     */
    const urlAnalysis = analyzeStoredUrl(stored.publicUrl);
    if (urlAnalysis.kind !== "public_permanent") {
      return jsonError(
        503,
        urlAnalysis.kind === "signed"
          ? "CLOUDFLARE_R2_PUBLIC_URL contient une signature (URL temporaire) : utilisez le domaine public permanent du bucket, sinon la photo disparaîtra."
          : "CLOUDFLARE_R2_PUBLIC_URL n'est pas un domaine public exploitable (point d'accès S3 ou valeur invalide) : renseignez le domaine public du bucket (r2.dev ou cdn.ibxpress.com).",
      );
    }

    const supabase = createServiceClient();

    // L'ancien avatar est supprimé APRÈS la mise à jour réussie.
    const { data: previous } = await supabase
      .from("profiles")
      .select("avatar_url")
      .eq("id", user.id)
      .maybeSingle();

    const { error } = await supabase
      .from("profiles")
      .update({ avatar_url: stored.publicUrl })
      .eq("id", user.id);

    if (error) return jsonError(500, `Enregistrement de la photo impossible : ${error.message}`);

    /**
     * SUPPRESSION DE L'ANCIENNE PHOTO.
     *
     * Sans cette étape, chaque changement de photo laisserait un fichier orphelin
     * dans le stockage. On ne supprime que si :
     *   - l'ancienne URL appartenait bien à ce profil (`avatars/{userId}/…`) ;
     *   - elle diffère de la nouvelle clé (on ne supprime jamais le fichier courant).
     */
    let previousDeleted = false;
    const previousUrl = typeof previous?.avatar_url === "string" ? previous.avatar_url : "";
    if (previousUrl && previousUrl !== stored.publicUrl) {
      const previousAnalysis = analyzeStoredUrl(previousUrl);
      const previousKey = previousAnalysis.objectKey;

      if (
        previousKey &&
        previousKey !== stored.objectKey &&
        objectKeyBelongsTo(previousKey, {
          scope: STORAGE_SCOPES.PROFILE_AVATAR,
          resourceId: user.id,
        })
      ) {
        // `removeFile` renvoie false si le stockage refuse : on ne prétend pas
        // avoir supprimé l'ancien avatar dans ce cas.
        previousDeleted = await removeFile({ bucket: STORAGE_BUCKETS.PUBLIC, objectKey: previousKey });
      }
    }

    return jsonOk(
      { avatarUrl: stored.publicUrl, objectKey: stored.objectKey, previousDeleted },
      201,
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();

    const { data } = await supabase
      .from("profiles")
      .select("avatar_url")
      .eq("id", user.id)
      .maybeSingle();

    const { error } = await supabase
      .from("profiles")
      .update({ avatar_url: null })
      .eq("id", user.id);

    if (error) return jsonError(500, `Suppression impossible : ${error.message}`);

    // Nettoyage du fichier : seulement si l'URL pointait vers notre stockage.
    const base = String(process.env.CLOUDFLARE_R2_PUBLIC_URL ?? "").replace(/\/+$/, "");
    const avatarUrl = typeof data?.avatar_url === "string" ? data.avatar_url : "";
    if (base && avatarUrl.startsWith(`${base}/`)) {
      const objectKey = avatarUrl.slice(base.length + 1);
      if (objectKeyBelongsTo(objectKey, { scope: STORAGE_SCOPES.PROFILE_AVATAR, resourceId: user.id })) {
        await removeFile({ bucket: "public", objectKey });
      }
    }

    return jsonOk({ avatarUrl: null });
  } catch (error) {
    return handleApiError(error);
  }
}
