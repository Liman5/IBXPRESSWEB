/**
 * IBXpress – IBX AI Core : MODEL ROUTER (PUR, testable).
 *
 * C'est la piece qui rend la plateforme INDEPENDANTE du fournisseur. Aucun agent
 * n'ecrit « IBX -> DeepSeek » : il declare une FONCTION, et le routeur choisit
 * l'outil adapte parmi ceux qui sont configures et autorises.
 *
 * Ordre des refus (chacun avec un motif lisible, jamais un silence) :
 *   1. fonction inconnue ;
 *   2. IA coupee globalement (interrupteur de l'administration) ;
 *   3. fonction coupee par l'administration ;
 *   4. fonction pas encore branchee (lot non livre) ;
 *   5. aucun fournisseur configure pour cette capacite ;
 *   6. fournisseur prevu par le routage non autorise / non configure.
 *
 * Ce module ne connait AUCUNE cle d'API et ne fait AUCUN appel reseau : il decide.
 */

import { AI_REASONS, type AiCapability, type AiProviderName } from "./constants";
import { getTaskRequirements } from "./tasks";
import type {
  AiProviderAvailability,
  AiSettings,
  AiTaskRequirements,
} from "./types";

type RouterSettings = Pick<
  AiSettings,
  "enabled" | "disabledTasks" | "enabledProviders" | "routing"
>;

export interface AiRouterInput {
  task: string;
  settings: RouterSettings;
  /** Etat reel des fournisseurs (calcule depuis l'environnement du serveur). */
  availability: readonly AiProviderAvailability[];
}

export interface AiRouterDecision {
  ok: boolean;
  status: "ok" | "skipped";
  requirements: AiTaskRequirements | null;
  provider: AiProviderName | null;
  model: string | null;
  capability: AiCapability | null;
  reason: string;
}

/** Un fournisseur est-il autorise par l'administration ? (liste vide = tous). */
export function isProviderAllowed(
  provider: AiProviderName,
  enabledProviders: readonly string[],
): boolean {
  if (enabledProviders.length === 0) return true;
  return enabledProviders.includes(provider);
}

/**
 * Fournisseurs reellement utilisables pour une capacite : configures (cle
 * presente), capables (fonctionnalite implementee) et autorises.
 */
export function availableProviders(
  availability: readonly AiProviderAvailability[],
  capability: AiCapability,
  enabledProviders: readonly string[] = [],
): AiProviderAvailability[] {
  return availability.filter(
    (entry) =>
      entry.configured &&
      entry.capabilities.includes(capability) &&
      isProviderAllowed(entry.provider, enabledProviders),
  );
}

/** Modele a utiliser : celui demande, sinon celui declare par le fournisseur. */
export function resolveModel(
  entry: AiProviderAvailability,
  capability: AiCapability,
  override?: string | null,
): string | null {
  const forced = typeof override === "string" ? override.trim() : "";
  if (forced.length > 0) return forced;
  const declared = entry.models[capability];
  return typeof declared === "string" && declared.trim().length > 0 ? declared.trim() : null;
}

function skip(
  requirements: AiTaskRequirements | null,
  reason: string,
  capability: AiCapability | null = null,
): AiRouterDecision {
  return {
    ok: false,
    status: "skipped",
    requirements,
    provider: null,
    model: null,
    capability,
    reason,
  };
}

/** Rappel des variables d'environnement absentes, pour aller les renseigner. */
function missingKeysHint(availability: readonly AiProviderAvailability[]): string {
  const keys = new Set<string>();
  for (const entry of availability) {
    for (const key of entry.missingKeys) keys.add(key);
  }
  return keys.size === 0 ? "" : ` Clés attendues : ${[...keys].join(", ")}.`;
}

export function routeAiTask(input: AiRouterInput): AiRouterDecision {
  const requirements = getTaskRequirements(input.task);

  if (!requirements) return skip(null, AI_REASONS.UNKNOWN_TASK);

  if (!input.settings.enabled) return skip(requirements, AI_REASONS.DISABLED);

  if (input.settings.disabledTasks.includes(requirements.task)) {
    return skip(requirements, AI_REASONS.TASK_DISABLED);
  }

  if (!requirements.implemented) return skip(requirements, AI_REASONS.NOT_IMPLEMENTED);

  const capability = requirements.capability;
  const eligible = availableProviders(
    input.availability,
    capability,
    input.settings.enabledProviders,
  );

  if (eligible.length === 0) {
    const configured = input.availability.filter((entry) => entry.configured);
    const authorized = input.availability.filter((entry) =>
      isProviderAllowed(entry.provider, input.settings.enabledProviders),
    );

    if (configured.length === 0) {
      return skip(
        requirements,
        `${AI_REASONS.NO_PROVIDER}${missingKeysHint(input.availability)}`,
        capability,
      );
    }
    if (authorized.length === 0) {
      return skip(requirements, AI_REASONS.PROVIDER_NOT_ALLOWED, capability);
    }
    return skip(requirements, AI_REASONS.NO_PROVIDER_FOR_CAPABILITY, capability);
  }

  // Routage explicite de l'administration : il est PRIORITAIRE, et son echec est
  // SIGNALE. On ne bascule pas en silence sur un autre fournisseur : cela
  // changerait la facture et la qualite sans que personne ne le sache.
  const rules = input.settings.routing as Record<
    string,
    { provider?: AiProviderName; model?: string } | undefined
  >;
  const rule = rules[requirements.task];

  if (rule && rule.provider) {
    const match = eligible.find((entry) => entry.provider === rule.provider);
    if (!match) {
      const reason = isProviderAllowed(rule.provider, input.settings.enabledProviders)
        ? `Le fournisseur prévu pour cette fonctionnalité (${rule.provider}) n'est pas configuré.` +
          missingKeysHint(input.availability)
        : AI_REASONS.PROVIDER_NOT_ALLOWED;
      return skip(requirements, reason, capability);
    }

    const model = resolveModel(match, capability, rule.model ?? null);
    if (!model) {
      return skip(
        requirements,
        `Aucun modèle n'est défini pour ${match.provider} sur cette fonctionnalité.`,
        capability,
      );
    }

    return {
      ok: true,
      status: "ok",
      requirements,
      provider: match.provider,
      model,
      capability,
      reason: "",
    };
  }

  // Aucun routage explicite : premier fournisseur utilisable qui sait nommer un
  // modele. L'ordre est celui, stable, du registre — jamais un tirage au hasard.
  for (const entry of eligible) {
    const model = resolveModel(entry, capability, null);
    if (!model) continue;
    return {
      ok: true,
      status: "ok",
      requirements,
      provider: entry.provider,
      model,
      capability,
      reason: "",
    };
  }

  return skip(
    requirements,
    "Aucun modèle n'est défini pour les fournisseurs configurés sur cette fonctionnalité.",
    capability,
  );
}

/**
 * Fournisseur de repli APRES un echec technique (reseau, quota du fournisseur).
 *
 * Volontairement SEPARE du routage normal : un repli double potentiellement le
 * cout. Il est donc propose ici, et c'est l'appelant (un lot ulterieur) qui
 * decidera de s'en servir — jamais le routeur tout seul, en silence.
 */
export function failoverDecision(
  input: AiRouterInput,
  alreadyTried: readonly AiProviderName[],
): AiRouterDecision {
  const requirements = getTaskRequirements(input.task);
  if (!requirements) return skip(null, AI_REASONS.UNKNOWN_TASK);
  if (!input.settings.enabled) return skip(requirements, AI_REASONS.DISABLED);
  if (input.settings.disabledTasks.includes(requirements.task)) {
    return skip(requirements, AI_REASONS.TASK_DISABLED);
  }
  if (!requirements.implemented) return skip(requirements, AI_REASONS.NOT_IMPLEMENTED);

  const capability = requirements.capability;
  const eligible = availableProviders(
    input.availability,
    capability,
    input.settings.enabledProviders,
  ).filter((entry) => !alreadyTried.includes(entry.provider));

  for (const entry of eligible) {
    const model = resolveModel(entry, capability, null);
    if (!model) continue;
    return {
      ok: true,
      status: "ok",
      requirements,
      provider: entry.provider,
      model,
      capability,
      reason: "",
    };
  }

  return skip(
    requirements,
    "Aucun autre fournisseur disponible pour cette fonctionnalité.",
    capability,
  );
}

