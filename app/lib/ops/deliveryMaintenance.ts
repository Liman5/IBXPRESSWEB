/**
 * IBXpress – Automatisation de l'exploitation livraison (E9). SERVEUR UNIQUEMENT.
 *
 * Quatre tâches, exécutées par le CRON QUOTIDIEN EXISTANT
 * (`/api/cron/maintenance`) — aucune infrastructure supplémentaire, aucun
 * planificateur payant. Chaque tâche :
 *   * est INDÉPENDANTE (une erreur n'empêche pas les autres) ;
 *   * fonctionne en simulation (`apply: false`) ;
 *   * renvoie des compteurs et quelques exemples, jamais un silence.
 *
 * Les décisions viennent du module PUR `retentionPolicy` (testé unitairement).
 */

import { HttpError } from "../http";
import type { ServiceClient } from "../delivery/missionService";
import {
  DEFAULT_HOLD_HOURS,
  DEFAULT_LOCATION_RETENTION_DAYS,
  canAutoReleaseEarning,
  cutoffIso,
  shouldPurgeCode,
  shouldPurgeLocation,
  shouldExpireMission,
} from "./retentionPolicy";

type DbRow = Record<string, unknown>;

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function num(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function nullable(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export interface TaskReport {
  task: string;
  dryRun: boolean;
  candidates: number;
  done: number;
  skipped: number;
  failed: number;
  samples: string[];
  error: string | null;
}

function emptyReport(task: string, dryRun: boolean): TaskReport {
  return { task, dryRun, candidates: 0, done: 0, skipped: 0, failed: 0, samples: [], error: null };
}

/* ═══════════════════════════════════════════════════════════════════════════════
 * 1. MISSIONS JAMAIS CONFIRMÉES (`created`)
 *
 * Une mission créée par le vendeur mais jamais confirmée n'entre jamais dans le
 * pool : la commande ne bouge plus. Après 72 h on l'annule avec une trace, ce
 * qui permet de recréer une expédition propre.
 * ═══════════════════════════════════════════════════════════════════════════════ */

export async function expireUnconfirmedMissions(
  supabase: ServiceClient,
  options: { apply?: boolean; nowMs?: number } = {},
): Promise<TaskReport> {
  const nowMs = Number.isFinite(options.nowMs) ? Number(options.nowMs) : Date.now();
  const report = emptyReport("missions_expirees", options.apply !== true);

  const cutoff = cutoffIso(nowMs, 72);
  const { data, error } = await supabase
    .from("delivery_orders")
    .select("id, order_id, status, created_at")
    .eq("status", "created")
    .lt("created_at", cutoff)
    .limit(50);

  if (error) throw new HttpError(500, `Missions illisibles : ${error.message}`);

  const missions = (data ?? []) as DbRow[];
  report.candidates = missions.length;

  for (const mission of missions) {
    const id = str(mission.id);
    if (!shouldExpireMission({ status: str(mission.status), createdAt: nullable(mission.created_at) }, { nowMs })) {
      report.skipped += 1;
      continue;
    }
    if (options.apply !== true) {
      report.samples.push(id.slice(0, 8));
      continue;
    }

    /* Mise à jour conditionnelle : si un autre processus l'a confirmée entre
     * temps, `select` revient vide → on ne l'annule pas. */
    const { data: updated, error: updateError } = await supabase
      .from("delivery_orders")
      .update({ status: "cancelled" })
      .eq("id", id)
      .eq("status", "created")
      .select("id")
      .maybeSingle();

    if (updateError || !updated) {
      report.failed += 1;
      continue;
    }

    const { error: eventError } = await supabase.from("delivery_events").insert({
      delivery_id: id,
      order_id: str(mission.order_id),
      event_type: "MISSION_EXPIRED",
      actor_type: "system",
      actor_id: null,
      status_from: "created",
      status_to: "cancelled",
      source: "cron",
      metadata: { reason: "mission jamais confirmée après 72 h", automated: true },
    });
    if (eventError) console.warn(`[cron] événement MISSION_EXPIRED non écrit : ${eventError.message}`);

    report.done += 1;
    report.samples.push(id.slice(0, 8));
  }

  return report;
}

/* ═══════════════════════════════════════════════════════════════════════════════
 * 2. RÉMUNÉRATIONS LIVREUR DÛES
 *
 * Le délai de sécurité (24 h) et l'absence de dossier ouvert sont vérifiés AVANT
 * l'appel : on ne libère jamais dans le doute. La libération elle-même passe par
 * la fonction SQL existante (`delivery_release_driver_earning`), qui re-vérifie
 * tout et journalise l'événement `DRIVER_EARNING_AVAILABLE`.
 * ═══════════════════════════════════════════════════════════════════════════════ */

export async function releaseDueEarnings(
  supabase: ServiceClient,
  options: { apply?: boolean; nowMs?: number; holdHours?: number } = {},
): Promise<TaskReport> {
  const nowMs = Number.isFinite(options.nowMs) ? Number(options.nowMs) : Date.now();
  const holdHours = num(options.holdHours, DEFAULT_HOLD_HOURS);
  const report = emptyReport("gains_livres", options.apply !== true);

  const { data, error } = await supabase
    .from("delivery_payouts")
    .select("id, delivery_id, status")
    .eq("status", "pending")
    .limit(100);

  if (error) throw new HttpError(500, `Rémunérations illisibles : ${error.message}`);

  const payouts = (data ?? []) as DbRow[];
  report.candidates = payouts.length;
  if (payouts.length === 0) return report;

  const deliveryIds = [...new Set(payouts.map((row) => str(row.delivery_id)))];

  const [missionsRes, incidentsRes, disputesRes, returnsRes] = await Promise.all([
    supabase.from("delivery_orders").select("id, status, delivered_at").in("id", deliveryIds),
    supabase.from("delivery_incidents").select("delivery_id, status").in("delivery_id", deliveryIds),
    supabase.from("delivery_disputes").select("delivery_id, status").in("delivery_id", deliveryIds),
    supabase.from("delivery_returns").select("delivery_id, status").in("delivery_id", deliveryIds),
  ]);

  if ([missionsRes, incidentsRes, disputesRes, returnsRes].some((result) => result.error)) {
    throw new HttpError(503, "Libération suspendue. Impossible de vérifier tous les dossiers liés.");
  }
  const missions = new Map<string, DbRow>();
  for (const row of (missionsRes.data ?? []) as DbRow[]) missions.set(str(row.id), row);

  /* Un dossier est « ouvert » tant qu'il n'est pas résolu/fermé/rejeté/annulé. */
  const CLOSED = ["resolved", "closed", "rejected", "cancelled", "refunded"];
  const openCases = new Map<string, number>();
  for (const result of [incidentsRes, disputesRes, returnsRes]) {
    for (const row of (result.data ?? []) as DbRow[]) {
      const key = str(row.delivery_id);
      const status = str(row.status, "open").toLowerCase();
      if (CLOSED.includes(status)) continue;
      openCases.set(key, (openCases.get(key) ?? 0) + 1);
    }
  }

  for (const payout of payouts) {
    const deliveryId = str(payout.delivery_id);
    const mission = missions.get(deliveryId);
    if (!mission) {
      report.skipped += 1;
      continue;
    }

    const eligible = canAutoReleaseEarning(
      {
        payoutStatus: str(payout.status),
        missionStatus: str(mission.status),
        deliveredAt: nullable(mission.delivered_at),
        openCases: openCases.get(deliveryId) ?? 0,
      },
      { nowMs, holdHours },
    );

    if (!eligible) {
      report.skipped += 1;
      continue;
    }
    if (options.apply !== true) {
      report.samples.push(deliveryId.slice(0, 8));
      continue;
    }

    const { error: releaseError } = await supabase.rpc("delivery_release_driver_earning", {
      p_delivery_id: deliveryId,
      /* `null` = action SYSTÈME : la fonction enregistre `actor_type = 'system'`. */
      p_actor_id: null,
      p_hold_hours: holdHours,
      p_force: false,
      p_note: "Libération automatique après le délai de sécurité (cron IBXpress).",
    });

    if (releaseError) {
      /* Retenue, déjà libérée, litige ouvert… : on ne casse pas la tâche. */
      report.failed += 1;
      console.warn(`[cron] gain ${deliveryId.slice(0, 8)} non libéré : ${releaseError.message}`);
      continue;
    }

    report.done += 1;
    report.samples.push(deliveryId.slice(0, 8));
  }

  return report;
}


/* ═══════════════════════════════════════════════════════════════════════════════
 * 3. POSITIONS GPS ANCIENNES
 *
 * Une position n'a de valeur que pour : le suivi en direct (mission active) et
 * la preuve en cas de litige. Mission terminée + 90 jours + aucun dossier ouvert
 * ⇒ suppression. Rien d'autre n'est touché.
 * ═══════════════════════════════════════════════════════════════════════════════ */

export async function purgeOldLocations(
  supabase: ServiceClient,
  options: { apply?: boolean; nowMs?: number; retentionDays?: number } = {},
): Promise<TaskReport> {
  const nowMs = Number.isFinite(options.nowMs) ? Number(options.nowMs) : Date.now();
  const retentionDays = num(options.retentionDays, DEFAULT_LOCATION_RETENTION_DAYS);
  const report = emptyReport("positions_gps", options.apply !== true);

  const cutoff = cutoffIso(nowMs, retentionDays * 24);
  const { data, error } = await supabase
    .from("delivery_locations")
    .select("id, delivery_id, recorded_at")
    .lt("recorded_at", cutoff)
    .limit(500);

  if (error) throw new HttpError(500, `Positions illisibles : ${error.message}`);

  const rows = (data ?? []) as DbRow[];
  report.candidates = rows.length;
  if (rows.length === 0) return report;

  const deliveryIds = [...new Set(rows.map((row) => str(row.delivery_id)))];

  const [missionsRes, incidentsRes, disputesRes] = await Promise.all([
    supabase.from("delivery_orders").select("id, status").in("id", deliveryIds),
    supabase.from("delivery_incidents").select("delivery_id, status").in("delivery_id", deliveryIds),
    supabase.from("delivery_disputes").select("delivery_id, status").in("delivery_id", deliveryIds),
  ]);

  const missionStatus = new Map<string, string>();
  for (const row of (missionsRes.data ?? []) as DbRow[]) {
    missionStatus.set(str(row.id), str(row.status));
  }

  const CLOSED = ["resolved", "closed", "rejected", "cancelled", "refunded"];
  const openCases = new Map<string, number>();
  for (const result of [incidentsRes, disputesRes]) {
    for (const row of (result.data ?? []) as DbRow[]) {
      const key = str(row.delivery_id);
      const status = str(row.status, "open").toLowerCase();
      if (CLOSED.includes(status)) continue;
      openCases.set(key, (openCases.get(key) ?? 0) + 1);
    }
  }

  const toDelete: string[] = [];
  for (const row of rows) {
    const deliveryId = str(row.delivery_id);
    const purge = shouldPurgeLocation(
      {
        recordedAt: nullable(row.recorded_at),
        missionStatus: missionStatus.get(deliveryId) ?? "unknown",
        openCases: openCases.get(deliveryId) ?? 0,
      },
      { nowMs, retentionDays },
    );
    if (purge) toDelete.push(str(row.id));
    else report.skipped += 1;
  }

  if (toDelete.length === 0) return report;
  if (options.apply !== true) {
    report.samples = toDelete.slice(0, 10);
    return report;
  }

  /* Suppression par lots (PostgREST limite la taille d'une requête). */
  for (let index = 0; index < toDelete.length; index += 100) {
    const chunk = toDelete.slice(index, index + 100);
    const { error: deleteError } = await supabase.from("delivery_locations").delete().in("id", chunk);
    if (deleteError) {
      report.failed += chunk.length;
      console.warn(`[cron] purge GPS partielle : ${deleteError.message}`);
      continue;
    }
    report.done += chunk.length;
  }
  report.samples = toDelete.slice(0, 10);

  return report;
}

/* ═══════════════════════════════════════════════════════════════════════════════
 * 4. CODES EXPIRÉS NON UTILISÉS
 *
 * Un code consommé est une preuve de remise : il RESTE. Seuls les codes jamais
 * utilisés, expirés depuis plus de 7 jours, sont supprimés.
 * ═══════════════════════════════════════════════════════════════════════════════ */

export async function purgeExpiredCodes(
  supabase: ServiceClient,
  options: { apply?: boolean; nowMs?: number; graceDays?: number } = {},
): Promise<TaskReport> {
  const nowMs = Number.isFinite(options.nowMs) ? Number(options.nowMs) : Date.now();
  const report = emptyReport("codes_expires", options.apply !== true);

  /* Marge large côté requête ; la décision finale reste dans le module PUR. */
  const cutoff = cutoffIso(nowMs, 7 * 24);
  const { data, error } = await supabase
    .from("delivery_codes")
    .select("id, expires_at, consumed_at")
    .lt("expires_at", cutoff)
    .is("consumed_at", null)
    .limit(500);

  if (error) throw new HttpError(500, `Codes illisibles : ${error.message}`);

  const rows = (data ?? []) as DbRow[];
  report.candidates = rows.length;

  const ids = rows
    .filter((row) =>
      shouldPurgeCode(
        { expiresAt: nullable(row.expires_at), consumedAt: nullable(row.consumed_at) },
        { nowMs },
      ),
    )
    .map((row) => str(row.id));

  report.skipped = rows.length - ids.length;
  if (ids.length === 0) return report;
  if (options.apply !== true) {
    report.samples = ids.slice(0, 10);
    return report;
  }

  for (let index = 0; index < ids.length; index += 100) {
    const chunk = ids.slice(index, index + 100);
    const { error: deleteError } = await supabase.from("delivery_codes").delete().in("id", chunk);
    if (deleteError) {
      report.failed += chunk.length;
      continue;
    }
    report.done += chunk.length;
  }
  report.samples = ids.slice(0, 10);

  return report;
}


/* ═══════════════════════════════════════════════════════════════════════════════
 * ORCHESTRATION
 *
 * Les quatre tâches sont INDÉPENDANTES : chacune capture son erreur, ce qui
 * garantit qu'un schéma incomplet (table absente) n'empêche pas les autres
 * nettoyages. Le rapport est toujours renvoyé, jamais une exception globale.
 * ═══════════════════════════════════════════════════════════════════════════════ */

export interface DeliveryMaintenanceReport {
  tasks: TaskReport[];
  dryRun: boolean;
}

async function runTask(task: string, dryRun: boolean, action: () => Promise<TaskReport>): Promise<TaskReport> {
  try {
    return await action();
  } catch (error) {
    const report = emptyReport(task, dryRun);
    report.error = error instanceof Error ? error.message : "Tâche impossible.";
    console.error(`[cron] tâche ${task} :`, report.error);
    return report;
  }
}

export async function runDeliveryMaintenance(
  supabase: ServiceClient,
  options: { apply?: boolean; nowMs?: number } = {},
): Promise<DeliveryMaintenanceReport> {
  const apply = options.apply === true;
  const nowMs = Number.isFinite(options.nowMs) ? Number(options.nowMs) : Date.now();
  const dryRun = !apply;

  const tasks: TaskReport[] = [];

  tasks.push(
    await runTask("missions_expirees", dryRun, () =>
      expireUnconfirmedMissions(supabase, { apply, nowMs }),
    ),
  );
  tasks.push(
    await runTask("gains_livres", dryRun, () => releaseDueEarnings(supabase, { apply, nowMs })),
  );
  tasks.push(
    await runTask("positions_gps", dryRun, () => purgeOldLocations(supabase, { apply, nowMs })),
  );
  tasks.push(
    await runTask("codes_expires", dryRun, () => purgeExpiredCodes(supabase, { apply, nowMs })),
  );

  return { tasks, dryRun };
}

