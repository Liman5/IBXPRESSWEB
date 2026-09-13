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
import { STORAGE_SCOPES, objectKeyBelongsTo, removeFile, verifyUploadedFile } from "../../../lib/storage";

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

    return jsonOk({
      avatarUrl: typeof data?.avatar_url === "string" ? data.avatar_url : null,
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

    return jsonOk({ avatarUrl: stored.publicUrl, objectKey: stored.objectKey }, 201);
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
