/**
 * IBXpress – IBX AI : CATALOGUE DES COÛTS D'OUTILS (serveur).
 *
 * Les coûts en crédits vivent en base (`ibx_ai_tool_catalog`, migration 119) et
 * sont modifiables par l'administration. Ce fichier ne contient AUCUN prix :
 * seulement un repli technique si la table n'est pas encore installée, afin que
 * l'interface puisse afficher un coût au lieu d'une erreur.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { isMissingTable } from "../credits/creditsService";
import type { IbxAiPlan } from "../subscriptions/types";

export interface ToolPricing {
  name: string;
  label: string;
  kind: "read" | "draft" | "write";
  credits: number;
  isEnabled: boolean;
  requiresApproval: boolean;
  minPlanCode: string | null;
  dailyLimit: number;
}

/**
 * Repli utilisé UNIQUEMENT si la table des coûts est absente : valeurs alignées
 * sur le catalogue livré par la migration. Dès que la table existe, elle fait foi.
 */
const FALLBACK: readonly ToolPricing[] = [
  { name: "answer", label: "Question simple", kind: "read", credits: 1, isEnabled: true, requiresApproval: false, minPlanCode: null, dailyLimit: 0 },
  { name: "account.me", label: "Identité du compte", kind: "read", credits: 0, isEnabled: true, requiresApproval: false, minPlanCode: null, dailyLimit: 0 },
  { name: "actions.recent", label: "Historique de mes actions", kind: "read", credits: 0, isEnabled: true, requiresApproval: false, minPlanCode: null, dailyLimit: 0 },
  { name: "search.products", label: "Recherche de produits", kind: "read", credits: 1, isEnabled: true, requiresApproval: false, minPlanCode: null, dailyLimit: 0 },
  { name: "products.compare", label: "Comparaison de produits", kind: "read", credits: 2, isEnabled: true, requiresApproval: false, minPlanCode: null, dailyLimit: 0 },
  { name: "sellers.search", label: "Recherche de boutiques", kind: "read", credits: 1, isEnabled: true, requiresApproval: false, minPlanCode: null, dailyLimit: 0 },
  { name: "categories.list", label: "Catégories du catalogue", kind: "read", credits: 1, isEnabled: true, requiresApproval: false, minPlanCode: null, dailyLimit: 0 },
  { name: "cart.prepare", label: "Préparation d'un panier", kind: "read", credits: 1, isEnabled: true, requiresApproval: false, minPlanCode: null, dailyLimit: 0 },
  { name: "reviews.product", label: "Avis d'un produit", kind: "read", credits: 1, isEnabled: true, requiresApproval: false, minPlanCode: null, dailyLimit: 0 },
  { name: "orders.list", label: "Consultation des commandes", kind: "read", credits: 1, isEnabled: true, requiresApproval: false, minPlanCode: null, dailyLimit: 0 },
  { name: "orders.analyze", label: "Analyse des commandes", kind: "read", credits: 2, isEnabled: true, requiresApproval: false, minPlanCode: null, dailyLimit: 0 },
  { name: "inventory.list", label: "Consultation du stock", kind: "read", credits: 1, isEnabled: true, requiresApproval: false, minPlanCode: "essentiel", dailyLimit: 0 },
  { name: "sales.stats", label: "Analyse des ventes", kind: "read", credits: 2, isEnabled: true, requiresApproval: false, minPlanCode: "essentiel", dailyLimit: 0 },
  { name: "chat.context", label: "Lecture d'une conversation client", kind: "read", credits: 1, isEnabled: true, requiresApproval: false, minPlanCode: "essentiel", dailyLimit: 0 },
  { name: "products.draft", label: "Préparation d'une fiche produit", kind: "draft", credits: 2, isEnabled: true, requiresApproval: false, minPlanCode: "essentiel", dailyLimit: 0 },
  { name: "products.variantsDraft", label: "Préparation des variantes", kind: "draft", credits: 2, isEnabled: true, requiresApproval: false, minPlanCode: "essentiel", dailyLimit: 0 },
  { name: "chat.draftReply", label: "Préparation d'une réponse client", kind: "draft", credits: 1, isEnabled: true, requiresApproval: false, minPlanCode: "essentiel", dailyLimit: 0 },
  { name: "invoices.draft", label: "Préparation d'une facture", kind: "draft", credits: 2, isEnabled: true, requiresApproval: false, minPlanCode: "pro", dailyLimit: 0 },
  { name: "products.publish", label: "Publication d'un produit", kind: "write", credits: 2, isEnabled: true, requiresApproval: true, minPlanCode: "essentiel", dailyLimit: 0 },
  { name: "products.variants", label: "Enregistrement des variantes", kind: "write", credits: 2, isEnabled: true, requiresApproval: true, minPlanCode: "essentiel", dailyLimit: 0 },
  { name: "chat.send", label: "Envoi d'une réponse client", kind: "write", credits: 1, isEnabled: true, requiresApproval: true, minPlanCode: "essentiel", dailyLimit: 0 },
  { name: "invoices.create", label: "Création d'une facture", kind: "write", credits: 2, isEnabled: true, requiresApproval: true, minPlanCode: "pro", dailyLimit: 0 },
];

function mapRow(row: Record<string, unknown>): ToolPricing {
  return {
    name: String(row.name),
    label: String(row.label ?? row.name),
    kind: String(row.kind ?? "read") as ToolPricing["kind"],
    credits: Number(row.credits ?? 0),
    isEnabled: row.is_enabled !== false,
    requiresApproval: row.requires_approval === true,
    minPlanCode: (row.min_plan_code as string | null) ?? null,
    dailyLimit: Number(row.daily_limit ?? 0),
  };
}

/** Charge les coûts depuis la base (repli local si la table manque). */
export async function loadToolPricing(
  supabase: SupabaseClient,
): Promise<Map<string, ToolPricing>> {
  const { data, error } = await supabase
    .from("ibx_ai_tool_catalog")
    .select("name, label, kind, credits, is_enabled, requires_approval, min_plan_code, daily_limit");

  if (error) {
    if (isMissingTable(error)) return new Map(FALLBACK.map((row) => [row.name, row]));
    throw error;
  }

  const map = new Map<string, ToolPricing>();
  for (const row of data ?? []) {
    const pricing = mapRow(row as Record<string, unknown>);
    map.set(pricing.name, pricing);
  }

  /* Un outil ajouté au code mais absent de la base garde son coût de repli. */
  for (const fallback of FALLBACK) {
    if (!map.has(fallback.name)) map.set(fallback.name, fallback);
  }

  return map;
}

/**
 * Le plan autorise-t-il cet outil ?
 * Ordre des plans lu depuis `displayOrder` : un plan « supérieur » ouvre les
 * outils des plans inférieurs. Sans information d'ordre, on exige l'égalité.
 */
export function planAllowsTool(
  pricing: ToolPricing,
  plan: IbxAiPlan | null,
  planOrder: Map<string, number>,
): boolean {
  if (!pricing.minPlanCode) return true;
  if (!plan) return false;

  const required = planOrder.get(pricing.minPlanCode);
  const current = planOrder.get(plan.code);

  if (required === undefined || current === undefined) {
    return pricing.minPlanCode === plan.code;
  }
  return current >= required;
}

/** Coût affiché pour une opération (0 si l'outil est inconnu du catalogue). */
export function toolCost(pricing: Map<string, ToolPricing>, name: string): number {
  return pricing.get(name)?.credits ?? 0;
}
