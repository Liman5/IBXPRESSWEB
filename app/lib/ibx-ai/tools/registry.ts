/**
 * IBXpress – IBX AI : REGISTRE DES OUTILS (serveur uniquement).
 *
 * Le modèle ne reçoit que la LISTE des outils autorisés et leur schéma. Il ne
 * peut pas en inventer un : tout nom inconnu est refusé. Aucun outil ne prend
 * d'identifiant de compte en entrée (l'identité vient de la session).
 */

import { HttpError } from "../../http";
import { assertCapability } from "../permissions/permissionsService";
import { capabilityForTool } from "../permissions/toolCapabilities";
import type { IbxAiPlan } from "../subscriptions/types";
import {benefitsTool} from "./benefits";
import {campaignsTool} from "./campaigns";
import { BUYER_TOOLS } from "./buyer";
import { CONTEXT_TOOLS } from "./context";
import { MARKETPLACE_TOOLS } from "./marketplace";
import { planAllowsTool, type ToolPricing } from "./pricing";
import { SELLER_TOOLS } from "./seller";
import { validateToolInput, type IbxTool, type SessionContext, type ToolResult } from "./types";
import { WRITE_TOOLS } from "./writes";

/** Noms des outils d'écriture : jamais exécutés par l'assistant lui-même. */
const WRITE_TOOL_NAMES = new Set(WRITE_TOOLS);

export const ALL_TOOLS: readonly IbxTool[] = [
  benefitsTool,campaignsTool,...MARKETPLACE_TOOLS,
  ...BUYER_TOOLS,
  ...SELLER_TOOLS,
  ...CONTEXT_TOOLS,
];

const BY_NAME = new Map(ALL_TOOLS.map((tool) => [tool.name, tool]));

export function findTool(name: string): IbxTool | null {
  return BY_NAME.get(String(name ?? "").trim()) ?? null;
}

/** Outils réellement proposables au modèle pour ce compte. */
export function availableTools(
  ctx: SessionContext,
  pricing: Map<string, ToolPricing>,
  planOrder: Map<string, number>,
): IbxTool[] {
  return ALL_TOOLS.filter((tool) => {
    if(tool.name===campaignsTool.name&&!ctx.canManageCampaigns)return false;
    const price = pricing.get(tool.name);
    if (!price || !price.isEnabled) return false;
    if (tool.requiredRole === "seller" && !ctx.sellerId) return false;
    if (!ctx.access.hasAccess) return false;
    return planAllowsTool(price, ctx.plan, planOrder);
  });
}

/** Description textuelle injectée dans la consigne système. */
export function describeToolsForPrompt(tools: readonly IbxTool[]): string {
  if (tools.length === 0) return "(aucun outil disponible pour ce compte)";

  return tools
    .map((tool) => {
      const fields = Object.entries(tool.fields)
        .map(([field, type]) => `${field}:${type}${(tool.required ?? []).includes(field) ? "!" : ""}`)
        .join(", ");
      return `- ${tool.name} — ${tool.description} | args: { ${fields || "aucun"} }`;
    })
    .join("\n");
}

export interface ToolRunOutcome {
  result: ToolResult;
  credits: number;
  tool: IbxTool;
}

/**
 * Exécute un outil après TOUS les contrôles : nom connu, activé, plan autorisé,
 * rôle respecté, arguments valides. Une erreur ici est explicite et n'expose
 * jamais de détail interne.
 */
export async function runTool(
  ctx: SessionContext,
  name: string,
  rawInput: unknown,
  pricing: Map<string, ToolPricing>,
  planOrder: Map<string, number>,
): Promise<ToolRunOutcome> {
  const requested = String(name ?? "").trim();

  /* Une écriture connue du catalogue est refusée AVANT tout autre contrôle. */
  if (WRITE_TOOL_NAMES.has(requested)) {
    throw new HttpError(
      409,
      "Cette écriture doit être préparée puis confirmée : l'assistant ne l'exécute jamais directement.",
      { code: "approval_required", tool: requested },
    );
  }

  const tool = findTool(requested);
  if (!tool) throw new HttpError(400, `Outil IBX AI inconnu : ${requested}.`, { code: "unknown_tool" });

  const price = pricing.get(tool.name);
  if(tool.name===benefitsTool.name&&!price)throw new HttpError(403,"Outil indisponible.");
  if(tool.name===campaignsTool.name&&(!price||!ctx.canManageCampaigns))throw new HttpError(403,"Accès aux campagnes indisponible.");
  if (price && !price.isEnabled) {
    throw new HttpError(403, "Cet outil IBX AI est désactivé par l'administration.", {
      code: "tool_disabled",
    });
  }
  if (tool.kind === "write") {
    throw new HttpError(409, "Une écriture ne peut pas être exécutée directement par l'assistant.", {
      code: "approval_required",
    });
  }
  if (tool.requiredRole === "seller" && !ctx.sellerId) {
    throw new HttpError(403, "Cet outil est réservé aux vendeurs.", { code: "seller_required" });
  }
  if (!ctx.access.hasAccess) {
    throw new HttpError(403, "Votre abonnement IBX AI ne donne pas accès à cet outil.", {
      code: "plan_required",
    });
  }
  if (price && !planAllowsTool(price, ctx.plan, planOrder)) {
    throw new HttpError(403, "Votre plan IBX AI n'inclut pas cet outil.", {
      code: "plan_required",
      required: price.minPlanCode,
    });
  }

  const validation = validateToolInput(tool, rawInput);
  if (!validation.ok || !validation.value) {
    throw new HttpError(400, "Arguments invalides pour cet outil.", validation.errors);
  }

  /* DERNIER CONTRÔLE AVANT EXÉCUTION : autorisation accordée par l'utilisateur.
     C'est ici — côté serveur — que la décision est prise, jamais dans l'app. */
  const capability = capabilityForTool(tool.name);
  if (capability) {
    assertCapability(ctx.permissions, capability, tool.kind);
  } else if (!ctx.permissions.assistantEnabled) {
    assertCapability(ctx.permissions, "search_products", "read");
  }

  const result = await tool.run(ctx, validation.value);
  return { result, credits: price?.credits ?? 0, tool };
}

/** Carte publique du catalogue (nom, coût, activation) — sans secret. */
export function publicToolList(
  pricing: Map<string, ToolPricing>,
  plan: IbxAiPlan | null,
  planOrder: Map<string, number>,
): Array<Omit<ToolPricing, "minPlanCode"> & { allowed: boolean }> {
  return [...pricing.values()]
    .filter((price) => price.isEnabled)
    .map((price) => ({
      name: price.name,
      label: price.label,
      kind: price.kind,
      credits: price.credits,
      isEnabled: price.isEnabled,
      requiresApproval: price.requiresApproval,
      dailyLimit: price.dailyLimit,
      allowed: planAllowsTool(price, plan, planOrder),
    }))
    .sort((a, b) => a.credits - b.credits || a.label.localeCompare(b.label));
}
