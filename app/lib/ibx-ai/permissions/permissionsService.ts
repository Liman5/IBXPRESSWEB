/**
 * IBXpress – IBX AI : lecture/écriture des autorisations (serveur).
 *
 * Aucune décision n'est prise ici depuis le client : l'API lit la session, puis
 * appelle ces fonctions. `assertCapability` est la vérification utilisée AVANT
 * chaque outil.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { HttpError } from "../../http";
import {
  IBX_AI_CAPABILITIES,
  capabilityLabel,
  normalizeCapabilities,
  type IbxAiCapability,
  type IbxAiPermissions,
} from "./catalog";

type PermRow = { assistant_enabled?: boolean; grants?: unknown; updated_at?: string | null };

function toPermissions(row: PermRow | null | undefined): IbxAiPermissions {
  return {
    assistantEnabled: row?.assistant_enabled !== false,
    grants: normalizeCapabilities(row?.grants),
    updatedAt: row?.updated_at ?? null,
  };
}

/** Vrai lorsque migration 124 absente : on applique les défauts SÉCURISÉS. */
function isMissingFunction(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    String(error.code ?? "") === "42883" ||
    /could not find the function|does not exist|schema cache/i.test(error.message ?? "")
  );
}

/** Lit le réglage (défauts du produit si l'utilisateur n'a jamais réglé). */
export async function getPermissions(
  supabase: SupabaseClient,
  userId: string,
): Promise<IbxAiPermissions> {
  const { data, error } = await supabase.rpc("ibx_ai_permissions_get", { p_user: userId });

  if (error) {
    if (isMissingFunction(error)) return toPermissions(null);
    throw new HttpError(500, `Autorisations IBX AI illisibles : ${error.message}`);
  }

  return toPermissions((Array.isArray(data) ? data[0] : data) as PermRow | undefined);
}

/** Enregistre le réglage (fusion avec l'existant, clés inconnues ignorées). */
export async function setPermissions(
  supabase: SupabaseClient,
  input: {
    userId: string;
    assistantEnabled?: boolean;
    grants?: Record<string, unknown>;
  },
): Promise<IbxAiPermissions> {
  const current = await getPermissions(supabase, input.userId);
  const merged: Record<string, boolean> = { ...current.grants };

  for (const [key, value] of Object.entries(input.grants ?? {})) {
    if ((IBX_AI_CAPABILITIES as readonly string[]).includes(key) && typeof value === "boolean") {
      merged[key] = value;
    }
  }

  const { data, error } = await supabase.rpc("ibx_ai_permissions_set", {
    p_user: input.userId,
    p_enabled: input.assistantEnabled ?? current.assistantEnabled,
    p_grants: merged,
  });

  if (error) {
    if (isMissingFunction(error)) {
      throw new HttpError(
        503,
        "Les autorisations IBX AI ne sont pas encore activées sur ce serveur. Contactez le support IBXpress.",
        { code: "permissions_not_installed" },
      );
    }
    throw new HttpError(500, `Enregistrement des autorisations impossible : ${error.message}`);
  }

  return toPermissions((Array.isArray(data) ? data[0] : data) as PermRow | undefined);
}

/**
 * VÉRIFICATION SERVEUR — appelée avant chaque outil.
 *
 * * assistant désactivé → tout outil est refusé (même la lecture) ;
 * * capacité non accordée → refus explicite et actionable.
 */
export function assertCapability(
  permissions: IbxAiPermissions,
  capability: IbxAiCapability,
  kind: "read" | "draft" | "write",
): void {
  if (!permissions.assistantEnabled) {
    throw new HttpError(
      403,
      "IBX AI n'est pas autorisé à utiliser les fonctionnalités de votre compte. " +
        "Ouvrez Paramètres → Autorisations de l'assistant, activez « Autoriser IBX AI à utiliser mon compte », puis redemandez.",
      { code: "assistant_disabled" },
    );
  }

  if (permissions.grants[capability] === true) return;

  const label = capabilityLabel(capability);

  throw new HttpError(
    403,
    kind === "read"
      ? `Vous n'avez pas autorisé IBX AI à consulter « ${label} ». Ouvrez Paramètres → Autorisations de l'assistant pour l'activer.`
      : `L'autorisation « ${label} » est désactivée dans vos paramètres IBX AI. Ouvrez Paramètres → Autorisations de l'assistant, activez-la, puis redemandez : vous confirmerez l'action avant son exécution.`,
    { code: "capability_denied", capability, capabilityLabel: label },
  );
}
