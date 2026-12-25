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
import { canPrepare } from "../tools/campaigns";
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
  /** Nom public de la boutique quand le compte est vendeur (sinon null). */
  sellerShopName: string | null;
}

/**
 * Fiche vendeur de la SESSION.
 *
 * ⚠️ Règle métier importante : un compte peut avoir une fiche vendeur ET un
 * usage acheteur. Dès qu'une fiche vendeur existe pour l'utilisateur connecté,
 * c'est ELLE qui définit le contexte principal — on ne « retombe » jamais sur
 * un rôle acheteur simplement parce que `profiles.role` n'est pas à jour.
 */
async function loadSellerProfile(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ id: string; shopName: string | null } | null> {
  const { data } = await supabase
    .from("seller_profiles")
    .select("id, shop_name")
    .eq("user_id", userId)
    .maybeSingle();

  if (!data?.id) return null;
  return {
    id: String(data.id),
    shopName: data.shop_name ? String(data.shop_name) : null,
  };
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

  const [access, sellerProfile, pricing, plans, profileRole, permissions, canManageCampaigns] = await Promise.all([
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
    loadSellerProfile(supabase, user.id),
    loadToolPricing(supabase),
    listPlans(supabase, { activeOnly: true }).catch(() => [] as IbxAiPlan[]),
    loadProfileRole(supabase, user.id),
    getPermissions(supabase, user.id).catch(() => ({
      assistantEnabled: true,
      grants: { ...DEFAULT_CAPABILITIES },
      updatedAt: null,
    })),
    canPrepare(supabase,user.id).catch(()=>false),
  ]);

  /**
   * RÔLE EFFECTIF — la fiche vendeur fait foi.
   *
   * Un compte vendeur possède presque toujours un usage acheteur : se fier à
   * `profiles.role` ferait passer un vendeur pour un acheteur. Ici :
   *   * fiche vendeur trouvée → rôle « seller » (contexte principal) ;
   *   * sinon → rôle du profil (« admin », « delivery_driver », « buyer »).
   */
  const sellerId = sellerProfile?.id ?? null;
  const role = sellerId ? "seller" : profileRole;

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
    isAdmin: false,canManageCampaigns,
    plan: access.plan,
    access,
    permissions,
    supabase,
    pricing,
    planOrder,
    plans,
    sellerShopName: sellerProfile?.shopName ?? null,
  };
}
