/**
 * IBXpress – IBX AI : CONTEXTE DE SESSION (serveur).
 *
 * Construit UNE fois par requête, à partir de la session vérifiée :
 *   userId (session), rôle, fiche vendeur, plan actif, droits, client Supabase.
 *
 * Aucune de ces valeurs ne vient du corps de la requête. C'est la seule source
 * d'identité utilisée par les outils.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { createServiceClient, requireUser, type AuthenticatedUser } from "../../supabaseServer";
import { loadToolPricing, type ToolPricing } from "../tools/pricing";
import type { SessionContext } from "../tools/types";
import { ensureMonthlyGrant } from "../credits/creditsService";
import { listPlans } from "../subscriptions/plansService";
import { resolveUserAccess } from "../subscriptions/subscriptionService";
import type { IbxAiAccessState, IbxAiPlan } from "../subscriptions/types";
import { DEFAULT_CAPABILITIES } from "../permissions/catalog";
import { getPermissions } from "../permissions/permissionsService";

export interface IbxAiSession extends SessionContext {
  user: AuthenticatedUser;
  pricing: Map<string, ToolPricing>;
  /** Ordre des plans (code → rang) : sert à comparer les niveaux. */
  planOrder: Map<string, number>;
  plans: IbxAiPlan[];
}

async function loadSellerId(supabase: SupabaseClient, userId: string): Promise<string | null> {
  const { data } = await supabase
    .from("seller_profiles")
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();

  return data?.id ? String(data.id) : null;
}

async function loadProfileRole(supabase: SupabaseClient, userId: string): Promise<string> {
  const { data } = await supabase.from("profiles").select("role").eq("id", userId).maybeSingle();
  return String((data as { role?: string } | null)?.role ?? "buyer");
}

/**
 * Contexte complet d'une requête IBX AI authentifiée.
 *
 * Effet de bord volontaire et idempotent : la dotation mensuelle du plan est
 * versée au premier appel du mois (clé `plan:<code>:<AAAA-MM>` unique).
 */
export async function loadIbxAiSession(request: Request): Promise<IbxAiSession> {
  const user = await requireUser(request);
  const supabase = createServiceClient();

  const [access, sellerId, pricing, plans, role, permissions] = await Promise.all([
    resolveUserAccess(supabase, user.id).catch((error: unknown) => {
      /* Migration 118 absente : on renvoie un accès fermé plutôt qu'une 500. */
      console.warn("[ibx-ai] abonnement illisible :", error instanceof Error ? error.message : error);
      return {
        plan: null,
        subscription: null,
        status: "none" as const,
        hasAccess: false,
        inGrace: false,
        endsAt: null,
        isFreePlan: false,
        entitlements: {},
      } as unknown as IbxAiAccessState;
    }),
    loadSellerId(supabase, user.id),
    loadToolPricing(supabase),
    listPlans(supabase, { activeOnly: true }).catch(() => [] as IbxAiPlan[]),
    loadProfileRole(supabase, user.id),
    getPermissions(supabase, user.id).catch(() => ({
      assistantEnabled: true,
      grants: { ...DEFAULT_CAPABILITIES },
      updatedAt: null,
    })),
  ]);

  const planOrder = new Map(plans.map((plan) => [plan.code, plan.displayOrder]));

  /* Dotation mensuelle : jamais bloquante pour la conversation. */
  if (access.plan && access.plan.monthlyCredits > 0) {
    await ensureMonthlyGrant(supabase, {
      userId: user.id,
      planCode: access.plan.code,
      monthlyCredits: access.plan.monthlyCredits,
    }).catch((error: unknown) => {
      console.warn("[ibx-ai] dotation non versée :", error instanceof Error ? error.message : error);
    });
  }

  return {
    user,
    userId: user.id,
    role,
    sellerId,
    /**
     * L'assistant n'accorde AUCUN privilège d'administration : un admin qui
     * utilise IBX AI agit sur son propre compte, comme tout le monde.
     */
    isAdmin: false,
    plan: access.plan,
    access,
    permissions,
    supabase,
    pricing,
    planOrder,
    plans,
  };
}
