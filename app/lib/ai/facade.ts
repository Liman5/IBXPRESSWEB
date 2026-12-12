/**
 * IBXpress – IBX AI Core : FACADE / orchestrateur (SERVEUR UNIQUEMENT).
 *
 * C'est le point d'entree UNIQUE des agents. Aucune route, aucun ecran, aucun
 * agent n'appelle un fournisseur directement : tout passe par `runAiTask`.
 *
 * Enchainement (chaque etape peut refuser, toujours avec un motif lisible) :
 *   1. validation de l'entree ;
 *   2. lecture des reglages (table `ai_settings`, repli environnement) ;
 *   3. routage : kill switch, fonction coupee, fournisseur choisi ;
 *   4. garde-fou de budget — refus AVANT consommation ;
 *   5. appel du fournisseur (aucune exception ne remonte) ;
 *   6. estimation du cout depuis les prix enregistres (`null` si inconnu) ;
 *   7. journalisation (ne fait jamais echouer la requete utilisateur).
 */

import {
  AI_LIMITS,
  AI_PROVIDER_LABELS,
  AI_REASONS,
  AI_STATUS,
  AI_SURFACES,
  type AiProviderName,
  type AiStatus,
  type AiSurface,
  type AiTaskName,
} from "./constants";
import { checkAiBudget } from "./costGuard";
import { loadAiSpendContext, recordAiUsage } from "./meter";
import { estimateCallCeiling, estimateCost } from "./pricing";
import { sanitizeModelText } from "./promptGuards";
import { getProviderAdapter, listProviderAvailability } from "./providers/registry";
import { availableProviders, resolveModel, routeAiTask } from "./router";
import { loadAiPrices, loadAiSettings } from "./settingsService";
import type { AiRunResult, AiServiceClient, AiUsageAmounts } from "./types";

export interface RunAiTaskInput {
  categoryQuote?: {provider:string;model:string;usd:number};
  task: AiTaskName;
  /** Texte transmis au modele (deja la demande de l'utilisateur). */
  text: string;
  /** Consigne systeme : role et interdictions (voir `promptGuards`). */
  system: string;
  supabase: AiServiceClient;
  /** Personne a l'origine de la demande (quotas individuels, journal). */
  userId?: string | null;
  surface?: AiSurface;
  maxOutputTokens?: number;
  timeoutMs?: number;
  /**
   * Modele impose pour CET appel (ex. `IBX_AI_IMAGE_EDIT_MODEL`).
   *
   * Il ne remplace pas le choix de l'administration : il s'applique APRES le
   * routage, pour un usage precis (ici la retouche d'image, qui n'utilise pas le
   * meme modele qu'une creation pure).
   */
  modelOverride?: string | null;
  /**
   * Image a LIRE par le modele (recherche par photo, fiche depuis une photo).
   * En base64, jamais un lien public : l'image de l'utilisateur ne doit pas
   * devenir accessible chez un tiers par une URL devinable.
   */
  image?: { mimeType: string; dataBase64: string } | null;
}

/** Identifiant de la tentative : il relie la reponse a la ligne de journal. */
export function newRequestId(): string {
  const globalCrypto = globalThis.crypto as { randomUUID?: () => string } | undefined;
  if (globalCrypto && typeof globalCrypto.randomUUID === "function") {
    return globalCrypto.randomUUID();
  }
  return `ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

interface OutcomeInput {
  status: AiStatus;
  provider: AiProviderName | null;
  model: string | null;
  text: string | null;
  reason: string;
  usage: AiUsageAmounts;
  costUsd: number | null;
  latencyMs: number | null;
  cacheHit?: boolean;
  /** Image produite (visuel marketing), le cas echeant. */
  image?: { mimeType: string; dataBase64: string } | null;
}

const EMPTY_USAGE: AiUsageAmounts = { tokensIn: null, tokensOut: null, images: null };

/**
 * Forme minimale d'un resultat de fournisseur telle que la facade l'utilise.
 * (Evite de coupler la facade au contrat interne des adaptateurs.)
 */
type ProviderCall = {
  ok: boolean;
  status: AiStatus;
  reason: string;
  text: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  images: number | null;
  latencyMs: number | null;
  image?: { mimeType: string; dataBase64: string } | null;
};

/**
 * Consigne le resultat puis le renvoie. Le journal est un TEMOIN : s'il est
 * indisponible, la reponse part quand meme (avec le motif reel, pas un faux ok).
 */
async function finish(
  supabase: AiServiceClient,
  context: { task: AiTaskName; userId: string | null; surface: AiSurface; requestId: string },
  outcome: OutcomeInput,
): Promise<AiRunResult> {
  await recordAiUsage(supabase, {
    task: context.task,
    provider: outcome.provider,
    model: outcome.model,
    status: outcome.status,
    reason: outcome.reason,
    userId: context.userId,
    surface: context.surface,
    tokensIn: outcome.usage.tokensIn,
    tokensOut: outcome.usage.tokensOut,
    images: outcome.usage.images,
    latencyMs: outcome.latencyMs,
    costEstimateUsd: outcome.costUsd,
    cacheHit: outcome.cacheHit === true,
    requestId: context.requestId,
  });

  return {
    ok: outcome.status === AI_STATUS.OK,
    status: outcome.status,
    task: context.task,
    provider: outcome.provider,
    model: outcome.model,
    text: outcome.text,
    image: outcome.image ?? null,
    reason: outcome.reason,
    costUsd: outcome.costUsd,
    cacheHit: outcome.cacheHit === true,
    usage: outcome.usage,
  };
}

/**
 * Execute une fonction IA et renvoie TOUJOURS un resultat exploitable : soit un
 * texte, soit un motif lisible expliquant pourquoi il n'y en a pas.
 */
export async function runAiTask(input: RunAiTaskInput): Promise<AiRunResult> {
  const task = input.task;
  const userId =
    typeof input.userId === "string" && input.userId.length > 0 ? input.userId : null;
  const surface = input.surface ?? AI_SURFACES.SERVER;
  const requestId = newRequestId();
  const context = { task, userId, surface, requestId };

  const rawText = typeof input.text === "string" ? input.text : "";
  const system = typeof input.system === "string" ? input.system : "";

  // 1) Validation : rien n'est envoye a un fournisseur pour un texte vide.
  if (rawText.trim().length === 0) {
    return finish(input.supabase, context, {
      status: AI_STATUS.SKIPPED,
      provider: null,
      model: null,
      text: null,
      reason: AI_REASONS.EMPTY_INPUT,
      usage: EMPTY_USAGE,
      costUsd: null,
      latencyMs: null,
    });
  }

  if (rawText.length > AI_LIMITS.MAX_TEXT_CHARS) {
    return finish(input.supabase, context, {
      status: AI_STATUS.SKIPPED,
      provider: null,
      model: null,
      text: null,
      reason: AI_REASONS.TEXT_TOO_LONG,
      usage: EMPTY_USAGE,
      costUsd: null,
      latencyMs: null,
    });
  }

  // 2) Reglages + etat reel des fournisseurs, puis 3) routage.
  const settingsState = await loadAiSettings(input.supabase);
  const availability = listProviderAvailability();
  const decision = routeAiTask({ task, settings: settingsState.settings, availability });

  if (!decision.ok || !decision.provider || !decision.model) {
    return finish(input.supabase, context, {
      status: AI_STATUS.SKIPPED,
      provider: null,
      model: null,
      text: null,
      reason: decision.reason,
      usage: EMPTY_USAGE,
      costUsd: null,
      latencyMs: null,
    });
  }

  let provider = decision.provider;
  // Un modele peut etre impose pour CET appel (retouche d'image, par exemple) :
  // il s'applique apres le routage, sans toucher au choix de l'administration.
  const forcedModel = typeof input.modelOverride === "string" ? input.modelOverride.trim() : "";
  let model = forcedModel.length > 0 ? forcedModel : decision.model;

  // 4) Garde-fou de budget : refus AVANT toute consommation.
  const { prices } = await loadAiPrices(input.supabase);
  if(input.categoryQuote && (provider!==input.categoryQuote.provider || model!==input.categoryQuote.model ||
    !prices.some(p=>p.isActive && p.provider===provider && p.model===model && p.perImageUsd===input.categoryQuote?.usd))){
    throw Error("Tarif ou modèle modifié");
  }
  const spend = await loadAiSpendContext(input.supabase, { userId, now: new Date() });
  const maxOutputTokens = Math.max(
    1,
    Math.trunc(input.maxOutputTokens ?? AI_LIMITS.MAX_OUTPUT_TOKENS),
  );

  const ceiling = estimateCallCeiling(prices, {
    provider,
    model,
    promptText: `${system}\n${rawText}`,
    maxOutputTokens,
  });

  const budget = checkAiBudget({
    settings: settingsState.settings,
    spent: {
      todayUsd: spend.todayUsd,
      monthUsd: spend.monthUsd,
      todayRequests: spend.todayRequests,
    },
    projectedCostUsd: ceiling.costUsd,
    hasUser: userId !== null,
  });

  if (!budget.allowed) {
    return finish(input.supabase, context, {
      status: AI_STATUS.REFUSED,
      provider,
      model,
      text: null,
      reason: budget.reason,
      usage: EMPTY_USAGE,
      costUsd: null,
      latencyMs: null,
    });
  }

  const adapter = getProviderAdapter(provider);
  if (!adapter) {
    return finish(input.supabase, context, {
      status: AI_STATUS.SKIPPED,
      provider,
      model,
      text: null,
      reason: `Aucun adaptateur n'est branché pour ${AI_PROVIDER_LABELS[provider] ?? provider}.`,
      usage: EMPTY_USAGE,
      costUsd: null,
      latencyMs: null,
    });
  }

  // 5) Appel du fournisseur : la CAPACITE de la fonction decide de l'appel.
  const capability = decision.capability;
  let call: ProviderCall;

  if (capability === "image") {
    if (input.image) {
      // Une photo est fournie : c'est une RETOUCHE, pas une création. La limite est
      // explicite dans la consigne : le produit doit rester reconnaissable.
      if (!adapter.completeImageEdit) {
        return finish(input.supabase, context, {
          status: AI_STATUS.SKIPPED,
          provider,
          model,
          text: null,
          reason:
            "Ce fournisseur ne sait pas retoucher une photo existante : aucune image n'a été produite.",
          usage: EMPTY_USAGE,
          costUsd: null,
          latencyMs: null,
        });
      }
      call = await adapter.completeImageEdit({
        model,
        prompt: rawText,
        mimeType: input.image.mimeType,
        dataBase64: input.image.dataBase64,
        timeoutMs: input.timeoutMs,
      });
    } else {
      if (!adapter.completeImage) {
        return finish(input.supabase, context, {
          status: AI_STATUS.SKIPPED,
          provider,
          model,
          text: null,
          reason: "Ce fournisseur ne produit pas d'images.",
          usage: EMPTY_USAGE,
          costUsd: null,
          latencyMs: null,
        });
      }
      call = await adapter.completeImage({ ...(input.categoryQuote?{transparent:true}:{}), model, prompt: rawText, timeoutMs: input.timeoutMs });
    }
  } else if (input.image) {
    if (!adapter.completeVision) {
      return finish(input.supabase, context, {
        status: AI_STATUS.SKIPPED,
        provider,
        model,
        text: null,
        reason: "Ce fournisseur ne sait pas lire les images.",
        usage: EMPTY_USAGE,
        costUsd: null,
        latencyMs: null,
      });
    }
    call = await adapter.completeVision({
      model,
      system,
      user: rawText,
      mimeType: input.image.mimeType,
      dataBase64: input.image.dataBase64,
      maxOutputTokens,
      timeoutMs: input.timeoutMs,
    });

    /* REPLI : si ce fournisseur échoue, un autre qui sait lire les images prend le relais. */
    if (!call.ok) {
      const alternates = availableProviders(
        availability,
        "vision",
        settingsState.settings.enabledProviders,
      ).filter((entry) => entry.provider !== provider);

      for (const alternate of alternates.slice(0, 1)) {
        const alternateAdapter = getProviderAdapter(alternate.provider);
        const alternateModel = resolveModel(alternate, "vision", null);
        if (!alternateAdapter?.completeVision || !alternateModel) continue;

        const retry = await alternateAdapter.completeVision({
          model: alternateModel,
          system,
          user: rawText,
          mimeType: input.image.mimeType,
          dataBase64: input.image.dataBase64,
          maxOutputTokens,
          timeoutMs: input.timeoutMs,
        });
        if (retry.ok) {
          call = retry;
          provider = alternate.provider;
          model = alternateModel;
        }
      }
    }
  } else {
    call = await adapter.completeText({
      model,
      system,
      user: rawText,
      maxOutputTokens,
      timeoutMs: input.timeoutMs,
    });
  }

  const usage: AiUsageAmounts = {
    tokensIn: call.tokensIn,
    tokensOut: call.tokensOut,
    images: call.images,
  };

  // 6) Cout ESTIME a partir de ce que le fournisseur a reellement rapporte.
  const cost = estimateCost(prices, {
    provider,
    model,
    tokensIn: call.tokensIn,
    tokensOut: call.tokensOut,
    images: call.images,
  });

  if (!call.ok) {
    return finish(input.supabase, context, {
      status: call.status === AI_STATUS.SKIPPED ? AI_STATUS.SKIPPED : AI_STATUS.FAILED,
      provider,
      model,
      text: null,
      reason: call.reason || AI_REASONS.CALL_FAILED,
      usage,
      costUsd: cost.costUsd,
      latencyMs: call.latencyMs,
    });
  }

  // Une image produite n'a pas de texte : elle est renvoyee telle quelle.
  if (call.image) {
    return finish(input.supabase, context, {
      status: AI_STATUS.OK,
      provider,
      model,
      text: null,
      image: call.image,
      reason: "",
      usage,
      costUsd: cost.costUsd,
      latencyMs: call.latencyMs,
    });
  }

  const clean = sanitizeModelText(call.text);
  if (!clean) {
    return finish(input.supabase, context, {
      status: AI_STATUS.FAILED,
      provider,
      model,
      text: null,
      reason: "Le fournisseur a renvoyé une réponse vide ou inexploitable.",
      usage,
      costUsd: cost.costUsd,
      latencyMs: call.latencyMs,
    });
  }

  return finish(input.supabase, context, {
    status: AI_STATUS.OK,
    provider,
    model,
    text: clean,
    reason: "",
    usage,
    costUsd: cost.costUsd,
    latencyMs: call.latencyMs,
  });
}

