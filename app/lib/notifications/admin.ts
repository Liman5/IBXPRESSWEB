/**
 * IBXpress – Notifications : administration des règles (P5).
 *
 * Deux responsabilités :
 *   1. PUR  : valider une modification (`parseRulePatch`) et fusionner catalogue
 *             + surcharges (`buildRuleViews`) — testables sans base ;
 *   2. I/O  : lire/écrire `notification_rules` et journaliser dans
 *             `notification_admin_log`.
 *
 * Les événements critiques sont refusés AVANT toute écriture (`assertRuleModifiable`).
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  ALL_NOTIFICATION_EVENTS,
  isCriticalLevel,
  type NotificationChannel,
  type NotificationEventSpec,
} from "./catalog";
import { NotificationRuleError, assertRuleModifiable, isChannelSupported } from "./guards";
import { resolveNotificationRule, type NotificationRuleOverride } from "./rules";

type ServiceClient = SupabaseClient;

export interface NotificationRuleView {
  eventKey: string;
  category: string;
  level: string;
  priority: string;
  channels: NotificationChannel[];
  retentionDays: number;
  isEnabled: boolean;
  /** true = non modifiable (paiement, sécurité). */
  locked: boolean;
  /** true = une surcharge existe en base pour cet événement. */
  overridden: boolean;
  audiences: readonly string[];
  groupKey?: string;
  noImage: boolean;
}

export interface RulePatch {
  channels?: NotificationChannel[];
  retentionDays?: number;
  isEnabled?: boolean;
}

const ALLOWED_CHANNELS: readonly NotificationChannel[] = ["in_app", "push", "email"];

/** Fusionne le catalogue et les surcharges en une liste prête à afficher. */
export function buildRuleViews(
  overrides: readonly NotificationRuleOverride[] = [],
): NotificationRuleView[] {
  const byKey = new Map(overrides.map((row) => [row.eventKey, row]));

  return ALL_NOTIFICATION_EVENTS.map((spec: NotificationEventSpec) => {
    const override = byKey.get(spec.key) ?? null;
    const rule = resolveNotificationRule(spec.key, override);

    return {
      eventKey: spec.key,
      category: spec.category,
      level: spec.level,
      priority: spec.priority,
      channels: (rule?.channels ?? spec.channels) as NotificationChannel[],
      retentionDays: rule?.retentionDays ?? spec.retentionDays,
      isEnabled: rule?.isEnabled ?? true,
      locked: isCriticalLevel(spec.level),
      overridden: override !== null,
      audiences: spec.audiences,
      groupKey: spec.groupKey,
      noImage: spec.noImage === true,
    };
  });
}

export interface RulePatchParsing {
  ok: boolean;
  errors: string[];
  value: RulePatch;
}

/** Validation PURE d'une modification (aucune écriture). */
export function parseRulePatch(payload: Record<string, unknown>): RulePatchParsing {
  const errors: string[] = [];
  const value: RulePatch = {};

  if (payload.channels !== undefined) {
    if (!Array.isArray(payload.channels)) {
      errors.push("« channels » doit être une liste.");
    } else {
      const channels = payload.channels
        .filter((item): item is string => typeof item === "string")
        .filter((item): item is NotificationChannel =>
          (ALLOWED_CHANNELS as readonly string[]).includes(item),
        )
        .filter((item) => isChannelSupported(item));

      const unique = [...new Set(channels)];
      if (unique.length === 0) {
        errors.push("Au moins un canal valide est requis (in_app, push, email).");
      }
      value.channels = unique;
    }
  }

  if (payload.retentionDays !== undefined) {
    const days = Number(payload.retentionDays);
    if (!Number.isFinite(days) || days < 1 || days > 3650) {
      errors.push("« retentionDays » doit être un entier entre 1 et 3650.");
    } else {
      value.retentionDays = Math.trunc(days);
    }
  }

  if (payload.isEnabled !== undefined) {
    if (typeof payload.isEnabled !== "boolean") {
      errors.push("« isEnabled » doit être true ou false.");
    } else {
      value.isEnabled = payload.isEnabled;
    }
  }

  if (Object.keys(value).length === 0 && errors.length === 0) {
    errors.push("Aucune modification fournie.");
  }

  return { ok: errors.length === 0, errors, value };
}

/* ─────────────────────────── Accès base (I/O) ────────────────────────────── */

/** Lit les surcharges en base (tolérant si la migration 99 manque). */
export async function loadRuleOverrides(
  supabase: ServiceClient,
): Promise<NotificationRuleOverride[]> {
  const { data, error } = await supabase
    .from("notification_rules")
    .select("event_key, channels, retention_days, is_enabled");

  if (error) return [];

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    eventKey: String(row.event_key ?? ""),
    channels: Array.isArray(row.channels) ? (row.channels as never[]) : null,
    retentionDays: typeof row.retention_days === "number" ? row.retention_days : null,
    isEnabled: typeof row.is_enabled === "boolean" ? row.is_enabled : null,
  }));
}

/** Liste complète pour l'administration (`available: false` = migration absente). */
export async function listRulesForAdmin(
  supabase: ServiceClient,
): Promise<{ rules: NotificationRuleView[]; available: boolean }> {
  const probe = await supabase
    .from("notification_rules")
    .select("event_key")
    .limit(1);

  const overrides = await loadRuleOverrides(supabase);
  return { rules: buildRuleViews(overrides), available: !probe.error };
}

/**
 * Applique une modification de règle.
 * @throws NotificationRuleError (critique verrouillé, événement inconnu, base indisponible)
 */
export async function applyRulePatch(
  supabase: ServiceClient,
  input: { eventKey: string; patch: RulePatch; adminId: string },
): Promise<NotificationRuleView> {
  assertRuleModifiable(input.eventKey);

  const spec = ALL_NOTIFICATION_EVENTS.find((item) => item.key === input.eventKey);
  if (!spec) throw new NotificationRuleError("unknown_event", "Événement inconnu.");

  const previous =
    (await loadRuleOverrides(supabase)).find((row) => row.eventKey === input.eventKey) ?? null;

  const base = resolveNotificationRule(input.eventKey, previous);
  const channels =
    input.patch.channels ?? ((base?.channels as NotificationChannel[] | undefined) ?? ["in_app"]);
  const retentionDays = input.patch.retentionDays ?? base?.retentionDays ?? spec.retentionDays;
  const isEnabled = input.patch.isEnabled ?? base?.isEnabled ?? true;

  const { error } = await supabase.from("notification_rules").upsert(
    {
      event_key: input.eventKey,
      channels,
      retention_days: retentionDays,
      is_enabled: isEnabled,
      updated_by: input.adminId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "event_key" },
  );

  if (error) {
    throw new NotificationRuleError(
      "db_unavailable",
      "Enregistrement impossible : la table des règles n'est pas disponible (migration 99).",
    );
  }

  /* Journal avant/après : un échec de journal ne bloque pas la modification. */
  try {
    await supabase.from("notification_admin_log").insert({
      admin_id: input.adminId,
      event_key: input.eventKey,
      action: "rule_upsert",
      before: previous ? { ...previous } : {},
      after: { channels, retentionDays, isEnabled },
    });
  } catch {
    /* ignoré volontairement */
  }

  const views = buildRuleViews(await loadRuleOverrides(supabase));
  const view = views.find((item) => item.eventKey === input.eventKey);
  if (!view) throw new NotificationRuleError("unknown_event", "Événement introuvable.");
  return view;
}

