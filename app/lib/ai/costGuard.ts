/**
 * IBXpress – IBX AI Core : garde-fou de budget (PUR, testable).
 *
 * POURQUOI CE MODULE
 *   Un monitoring qui se contente d'OBSERVER ne protege rien : il constate la
 *   depense une fois qu'elle est faite. Ici, la decision est prise AVANT l'appel :
 *   si le plafond (jour ou mois) est atteint, ou si l'estimation de l'appel sur le
 *   point d'etre lance ne tient plus dans ce qu'il reste, l'appel est REFUSE et
 *   consigne comme `refused` avec un motif lisible.
 *
 * DEUX PRECAUTIONS DELIBEREES
 *   1. `null` n'est jamais traite comme `0` : un cout inconnu ne fait pas croire a
 *      une depense nulle, il est signale a part (voir `unknown_cost_calls`).
 *   2. Un plafond `null` signifie « aucune limite fixee » : c'est l'administration
 *      qui choisit de borner, jamais le code a sa place.
 */

import type { AiBudgetCheck, AiBudgetSpent, AiSettings } from "./types";

/** Formatage lisible d'un montant en dollars (« 1,2345 $ »). */
export function formatUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${value.toLocaleString("fr-FR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  })} $`;
}

export interface AiBudgetInput {
  settings: Pick<
    AiSettings,
    "dailyBudgetUsd" | "monthlyBudgetUsd" | "userDailyRequestLimit"
  >;
  spent: AiBudgetSpent;
  /** Cout maximal estime de l'appel sur le point d'etre lance (`null` = inconnu). */
  projectedCostUsd: number | null;
  /** Y a-t-il une personne identifiee ? Sans elle, aucun quota individuel. */
  hasUser: boolean;
}

/**
 * Decision d'autorisation d'un appel IA.
 *
 * L'ordre des controles va du moins couteux au plus couteux a expliquer :
 *   1. quota individuel (aucun appel n'aurait de sens) ;
 *   2. plafond du jour (le plus reactif en cas d'abus) ;
 *   3. plafond du mois (la vue longue).
 */
export function checkAiBudget(input: AiBudgetInput): AiBudgetCheck {
  const { settings, spent, projectedCostUsd, hasUser } = input;

  const spentToday = spent.todayUsd ?? 0;
  const spentMonth = spent.monthUsd ?? 0;

  const remainingDay =
    settings.dailyBudgetUsd === null
      ? null
      : Math.max(0, settings.dailyBudgetUsd - spentToday);
  const remainingMonth =
    settings.monthlyBudgetUsd === null
      ? null
      : Math.max(0, settings.monthlyBudgetUsd - spentMonth);

  const remainingUsd =
    remainingDay === null
      ? remainingMonth
      : remainingMonth === null
        ? remainingDay
        : Math.min(remainingDay, remainingMonth);

  // 1) Quota d'appels par personne et par jour.
  if (hasUser && settings.userDailyRequestLimit > 0) {
    if (spent.todayRequests >= settings.userDailyRequestLimit) {
      return {
        allowed: false,
        reason:
          `Quota quotidien d'IA atteint pour cette personne : ${spent.todayRequests} appel(s) ` +
          `sur ${settings.userDailyRequestLimit}. Réessayez demain.`,
        remainingUsd,
        spentTodayUsd: spent.todayUsd,
        spentMonthUsd: spent.monthUsd,
      };
    }
  }

  // 2) Plafond du jour.
  if (settings.dailyBudgetUsd !== null) {
    if (spentToday >= settings.dailyBudgetUsd) {
      return {
        allowed: false,
        reason:
          `Plafond de dépense IA du jour atteint : ${formatUsd(spentToday)} estimés ` +
          `sur ${formatUsd(settings.dailyBudgetUsd)}. Les appels IA sont suspendus jusqu'à demain.`,
        remainingUsd,
        spentTodayUsd: spent.todayUsd,
        spentMonthUsd: spent.monthUsd,
      };
    }
    if (
      projectedCostUsd !== null &&
      spentToday + projectedCostUsd > settings.dailyBudgetUsd
    ) {
      return {
        allowed: false,
        reason:
          `Cet appel dépasserait le plafond du jour : ${formatUsd(projectedCostUsd)} estimés, ` +
          `il reste ${formatUsd(remainingDay)} sur ${formatUsd(settings.dailyBudgetUsd)}.`,
        remainingUsd,
        spentTodayUsd: spent.todayUsd,
        spentMonthUsd: spent.monthUsd,
      };
    }
  }

  // 3) Plafond du mois.
  if (settings.monthlyBudgetUsd !== null) {
    if (spentMonth >= settings.monthlyBudgetUsd) {
      return {
        allowed: false,
        reason:
          `Plafond de dépense IA du mois atteint : ${formatUsd(spentMonth)} estimés ` +
          `sur ${formatUsd(settings.monthlyBudgetUsd)}. Vérifiez le Centre de contrôle IA avant de continuer.`,
        remainingUsd,
        spentTodayUsd: spent.todayUsd,
        spentMonthUsd: spent.monthUsd,
      };
    }
    if (
      projectedCostUsd !== null &&
      spentMonth + projectedCostUsd > settings.monthlyBudgetUsd
    ) {
      return {
        allowed: false,
        reason:
          `Cet appel dépasserait le plafond du mois : ${formatUsd(projectedCostUsd)} estimés, ` +
          `il reste ${formatUsd(remainingMonth)} sur ${formatUsd(settings.monthlyBudgetUsd)}.`,
        remainingUsd,
        spentTodayUsd: spent.todayUsd,
        spentMonthUsd: spent.monthUsd,
      };
    }
  }

  return {
    allowed: true,
    reason: "",
    remainingUsd,
    spentTodayUsd: spent.todayUsd,
    spentMonthUsd: spent.monthUsd,
  };
}

/**
 * Debut de journee (00:00) et debut de mois, en ISO.
 * Exportes ici pour que le serveur et le monitoring comptent EXACTEMENT de la meme
 * facon : deux calculs differents donneraient deux chiffres differents a l'ecran.
 */
export function startOfDayIso(now: Date): string {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return start.toISOString();
}

export function startOfMonthIso(now: Date): string {
  const start = new Date(now);
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  return start.toISOString();
}
