/**
 * IBXpress – IBX AI : autorisations accordées par l'utilisateur.
 *
 * GET  /api/ibx-ai/permissions
 *   → { assistantEnabled, grants, groups, role, updatedAt }
 *
 * PUT  /api/ibx-ai/permissions
 *   { assistantEnabled?, grants?: { [capacité]: boolean } }
 *
 * L'identité vient UNIQUEMENT de la session : un utilisateur ne peut modifier
 * que SES autorisations. Les valeurs par défaut sont sûres (écriture refusée).
 */

import { HttpError, handleApiError, jsonOk, readJsonBody } from "../../../lib/http";
import { assertIbxAiEnabled } from "../../../lib/ibx-ai/flags";
import { CAPABILITY_GROUPS, groupsForRole } from "../../../lib/ibx-ai/permissions/catalog";
import {
  getPermissions,
  setPermissions,
} from "../../../lib/ibx-ai/permissions/permissionsService";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

/** Rôle IBX AI : « seller » seulement si une fiche vendeur existe. */
async function readRole(
  supabase: ReturnType<typeof createServiceClient>,
  userId: string,
): Promise<"buyer" | "seller"> {
  const { data } = await supabase
    .from("seller_profiles")
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();
  return data?.id ? "seller" : "buyer";
}

export async function GET(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();
    const user = await requireUser(request);
    const supabase = createServiceClient();

    const [permissions, role] = await Promise.all([
      getPermissions(supabase, user.id),
      readRole(supabase, user.id),
    ]);

    return jsonOk({
      ...permissions,
      role,
      /** Groupes déjà filtrés par rôle : l'app n'affiche rien d'irréaliste. */
      groups: groupsForRole(role),
      allGroups: CAPABILITY_GROUPS,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request: Request): Promise<Response> {
  return handleUpdate(request);
}

/** Même opération en PATCH (le client mobile utilise PATCH). */
export async function PATCH(request: Request): Promise<Response> {
  return handleUpdate(request);
}

async function handleUpdate(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();
    const user = await requireUser(request);
    const supabase = createServiceClient();

    const body = await readJsonBody(request);

    if (body.assistantEnabled !== undefined && typeof body.assistantEnabled !== "boolean") {
      throw new HttpError(400, "Valeur invalide pour l'autorisation générale.");
    }
    if (body.grants !== undefined && (body.grants === null || typeof body.grants !== "object")) {
      throw new HttpError(400, "Valeur invalide pour les autorisations.");
    }

    const permissions = await setPermissions(supabase, {
      userId: user.id,
      assistantEnabled: body.assistantEnabled as boolean | undefined,
      grants: (body.grants ?? {}) as Record<string, unknown>,
    });

    const role = await readRole(supabase, user.id);

    return jsonOk({
      ...permissions,
      role,
      groups: groupsForRole(role),
      message: "Autorisations IBX AI enregistrées.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
