/**
 * IBXpress – Journal du moteur et événements de risque (SERVEUR).
 *
 * Ces écritures sont APPEND-ONLY (trigger en base) : elles ne se modifient ni ne
 * se suppriment. Un échec de journalisation ne doit jamais faire échouer une
 * opération déjà enregistrée au registre — c'est pourquoi ces fonctions avalent
 * l'erreur après l'avoir signalée dans les journaux serveur.
 */

import type { ServiceClient } from "./walletService";

export async function recordWalletAudit(
  supabase: ServiceClient,
  params: {
    actorId: string | null;
    walletId: string | null;
    action: string;
    entityType?: string;
    entityId?: string;
    details: Record<string, unknown>;
    ip?: string | null;
    device?: string | null;
  },
): Promise<void> {
  try {
    const { error } = await supabase.from("wallet_audit_log").insert({
      actor_id: params.actorId,
      action: params.action,
      wallet_id: params.walletId,
      entity_type: params.entityType ?? null,
      entity_id: params.entityId ?? null,
      details: params.details,
      ip: params.ip ?? null,
      device: params.device ?? null,
    });

    if (error) console.error("[wallet] journal:", error.message);
  } catch (error) {
    console.error("[wallet] journal:", error);
  }
}

export async function recordRiskEvent(
  supabase: ServiceClient,
  params: {
    userId: string | null;
    walletId: string | null;
    kind:
      | "withdrawal_new_destination"
      | "withdrawal_large"
      | "withdrawal_velocity"
      | "login_new_device"
      | "payout_detail_change"
      | "manual_review";
    severity: "low" | "medium" | "high";
    score: number;
    details: Record<string, unknown>;
  },
): Promise<void> {
  try {
    const { error } = await supabase.from("risk_events").insert({
      user_id: params.userId,
      wallet_id: params.walletId,
      kind: params.kind,
      severity: params.severity,
      score: params.score,
      details: params.details,
    });

    if (error) console.error("[wallet] risque:", error.message);
  } catch (error) {
    console.error("[wallet] risque:", error);
  }
}

/** D'où vient une requête (utile pour tracer un ajustement ou un retrait). */
export function requestFingerprint(request: Request): { ip: string | null; device: string | null } {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded ? forwarded.split(",")[0]!.trim() : request.headers.get("x-real-ip");
  const device = request.headers.get("user-agent");

  return {
    ip: ip && ip.length > 0 ? ip.slice(0, 60) : null,
    device: device ? device.slice(0, 200) : null,
  };
}
