/**
 * IBXpress – Plateforme : gestion des administrateurs (SERVEUR, §30, §33).
 *
 * `public.admins` est la source de vérité ; un trigger synchronise
 * `profiles.role` ('admin' tant que la ligne est active). Chaque décision est
 * tracée dans `admin_audit_log` (append-only).
 *
 * Aucune nomination implicite : le compte ciblé doit exister. Aucun
 * administrateur n'est créé par défaut.
 */

import { HttpError } from "../http";
import { assertDbOk } from "../supabaseServer";
import {
  ADMIN_LEVELS,
  ADMIN_PERMISSIONS,
  canManageTrustAccess,
  canGrantAdmin,
  canRevokeAdmin,
  canUpdateAdmin,
  isAdminLevel,
  resolveAdminPermissions,
  validateAdminInput,
  type AdminLevel,
} from "../delivery/adminPolicy";
import type { ServiceClient } from "../delivery/missionService";
import type { DbRow } from "../delivery/mappers";

export interface AdminRecord {
  id: string;
  userId: string;
  email: string;
  fullName: string | null;
  level: AdminLevel;
  permissions: string[];
  effectivePermissions: string[];
  isActive: boolean;
  grantedAt: string;
  grantedBy: string | null;
  revokedAt: string | null;
  notes: string | null;
  createdAt: string;
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function mapAdminRow(row: DbRow): AdminRecord {
  const level = isAdminLevel(row.level) ? row.level : ADMIN_LEVELS.SUPPORT;
  const rawPermissions = Array.isArray(row.permissions)
    ? (row.permissions as unknown[]).filter((value): value is string => typeof value === "string")
    : [];

  return {
    id: String(row.id),
    userId: String(row.user_id),
    email: String(row.email ?? ""),
    fullName: asText(row.full_name),
    level,
    permissions: rawPermissions,
    effectivePermissions: resolveAdminPermissions(level, rawPermissions),
    isActive: row.is_active === true,
    grantedAt: asText(row.granted_at) ?? "",
    grantedBy: asText(row.granted_by),
    revokedAt: asText(row.revoked_at),
    notes: asText(row.notes),
    createdAt: asText(row.created_at) ?? "",
  };
}

export interface AdminListResult {
  admins: AdminRecord[];
  activeOwners: number;
}

export async function listAdmins(supabase: ServiceClient): Promise<AdminListResult> {
  const { data, error } = await supabase
    .from("admins")
    .select("*")
    .order("created_at", { ascending: true });

  assertDbOk(error, "admins");

  const admins = ((data ?? []) as DbRow[]).map(mapAdminRow);
  const activeOwners = admins.filter(
    (admin) => admin.isActive && admin.level === ADMIN_LEVELS.OWNER,
  ).length;

  return { admins, activeOwners };
}

export interface AuditEntry {
  id: string;
  actorEmail: string | null;
  action: string;
  targetEmail: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export async function listAuditLog(
  supabase: ServiceClient,
  limit = 50,
): Promise<AuditEntry[]> {
  const { data, error } = await supabase
    .from("admin_audit_log")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);

  assertDbOk(error, "admin_audit_log");

  return ((data ?? []) as DbRow[]).map((row) => ({
    id: String(row.id),
    actorEmail: asText(row.actor_email),
    action: String(row.action ?? "other"),
    targetEmail: asText(row.target_email),
    metadata:
      row.metadata && typeof row.metadata === "object"
        ? (row.metadata as Record<string, unknown>)
        : {},
    createdAt: asText(row.created_at) ?? "",
  }));
}

export async function writeAudit(
  supabase: ServiceClient,
  params: {
    actorId: string;
    actorEmail: string | null;
    action: string;
    targetUserId?: string | null;
    targetEmail?: string | null;
    metadata: Record<string, unknown>;
  },
): Promise<void> {
  const { error } = await supabase.from("admin_audit_log").insert({
    actor_id: params.actorId,
    actor_email: params.actorEmail,
    action: params.action,
    target_user_id: params.targetUserId ?? null,
    target_email: params.targetEmail ?? null,
    metadata: params.metadata,
  });

  if (error) {
    console.error("[admin] audit:", error.message);
  }
}

/* ───────────────────────── Nomination / modification ────────────────────── */

async function findProfileByEmail(
  supabase: ServiceClient,
  email: string,
): Promise<{ id: string; email: string; full_name: string | null } | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, full_name")
    .ilike("email", email)
    .maybeSingle();

  if (error) {
    console.error("[admin] recherche profil:", error.message);
    return null;
  }
  if (!data?.id) return null;

  return {
    id: String(data.id),
    email: String(data.email ?? email),
    full_name: data.full_name ? String(data.full_name) : null,
  };
}

export async function grantAdmin(
  supabase: ServiceClient,
  params: {
    actorId: string;
    actorEmail: string | null;
    actorLevel: AdminLevel;
    input: { email?: unknown; level?: unknown; permissions?: unknown; notes?: unknown };
  },
): Promise<AdminRecord> {
  const validation = validateAdminInput(params.input);
  if (!validation.ok || !validation.email || !validation.level) {
    throw new HttpError(400, validation.errors[0] ?? "Nomination invalide.", {
      errors: validation.errors,
    });
  }

  if (!canManageTrustAccess(params.actorLevel, [], validation.permissions ?? []))
    throw new HttpError(403, "Habilitations réservées au propriétaire.");
  const profile = await findProfileByEmail(supabase, validation.email);
  const { admins } = await listAdmins(supabase);
  const alreadyAdmin = admins.some(
    (admin) => admin.email.toLowerCase() === validation.email && admin.isActive,
  );

  const decision = canGrantAdmin({
    actorLevel: params.actorLevel,
    targetLevel: validation.level,
    targetHasAccount: Boolean(profile),
    targetAlreadyAdmin: alreadyAdmin,
  });

  if (!decision.allowed) {
    throw new HttpError(409, decision.reason ?? "Nomination refusée.");
  }

  const { data, error } = await supabase
    .from("admins")
    .insert({
      user_id: profile?.id,
      email: profile?.email ?? validation.email,
      full_name: profile?.full_name ?? null,
      level: validation.level,
      permissions: validation.permissions ?? [],
      is_active: true,
      granted_by: params.actorId,
      notes: validation.notes ?? null,
    })
    .select("*")
    .maybeSingle();

  if (error) {
    if (/duplicate|unique/i.test(error.message)) {
      throw new HttpError(409, "Ce compte est déjà administrateur : modifiez son niveau.");
    }
    console.error("[admin] nomination:", error.message);
    throw new HttpError(500, "La nomination n'a pas abouti.");
  }
  if (!data) throw new HttpError(500, "La nomination n'a pas abouti.");

  const created = mapAdminRow(data as DbRow);

  await writeAudit(supabase, {
    actorId: params.actorId,
    actorEmail: params.actorEmail,
    action: "admin_granted",
    targetUserId: created.userId,
    targetEmail: created.email,
    metadata: { level: created.level, permissions: created.permissions },
  });

  return created;
}

export async function updateAdmin(
  supabase: ServiceClient,
  params: {
    actorId: string;
    actorEmail: string | null;
    actorLevel: AdminLevel;
    userId: string;
    input: { level?: unknown; permissions?: unknown; notes?: unknown };
  },
): Promise<AdminRecord> {
  const { admins, activeOwners } = await listAdmins(supabase);
  const target = admins.find((admin) => admin.userId === params.userId);

  if (!target) throw new HttpError(404, "Cet administrateur n'existe pas.");

  if (!target.isActive || target.userId === params.actorId)
    throw new HttpError(403, "Modification de ce compte refusée.");
  const newLevel = isAdminLevel(params.input.level) ? params.input.level : target.level;

  const decision = canUpdateAdmin({
    actorLevel: params.actorLevel,
    targetLevel: target.level,
    newLevel,
    activeOwners,
  });

  if (!decision.allowed) {
    throw new HttpError(409, decision.reason ?? "Modification refusée.");
  }

  const permissions = Array.isArray(params.input.permissions)
    ? (params.input.permissions as unknown[]).filter(
        (value): value is string => typeof value === "string",
      )
    : target.permissions;
  if (permissions.some(permission => !ADMIN_PERMISSIONS.includes(permission)))
    throw new HttpError(400, "Habilitation inconnue.");
  if (!canManageTrustAccess(params.actorLevel, target.permissions, permissions))
    throw new HttpError(403, "Accès réservé au propriétaire pour ce compte.");

  const { data, error } = await supabase
    .from("admins")
    .update({
      level: newLevel,
      permissions,
      notes:
        typeof params.input.notes === "string"
          ? params.input.notes.trim().slice(0, 500)
          : target.notes,
    })
    .eq("user_id", params.userId)
    .eq("level", target.level)
    .eq("is_active", true)
    .eq("permissions", "{" + target.permissions.join(",") + "}")
    .select("*")
    .maybeSingle();

  assertDbOk(error, "admins");
  if (!data) throw new HttpError(409, "Habilitations modifiées. Actualisez l’équipe.");

  const updated = mapAdminRow(data as DbRow);

  await writeAudit(supabase, {
    actorId: params.actorId,
    actorEmail: params.actorEmail,
    action: "admin_updated",
    targetUserId: updated.userId,
    targetEmail: updated.email,
    metadata: { from: target.level, to: updated.level, permissions: updated.permissions },
  });

  return updated;
}

export async function revokeAdmin(
  supabase: ServiceClient,
  params: { actorId: string; actorLevel: AdminLevel; actorEmail: string | null; userId: string; reason: string | null },
): Promise<AdminRecord> {
  const { admins, activeOwners } = await listAdmins(supabase);
  const target = admins.find((admin) => admin.userId === params.userId);

  if (!target) throw new HttpError(404, "Cet administrateur n'existe pas.");
  if (!target.isActive) return target;
  if (!canManageTrustAccess(params.actorLevel, target.permissions, []) ||
      !canUpdateAdmin({actorLevel:params.actorLevel,targetLevel:target.level,newLevel:target.level,activeOwners}).allowed)
    throw new HttpError(403, "Révocation de ce compte refusée.");

  const decision = canRevokeAdmin({
    actorUserId: params.actorId,
    targetUserId: params.userId,
    targetLevel: target.level,
    activeOwners,
  });

  if (!decision.allowed) {
    throw new HttpError(409, decision.reason ?? "Révocation refusée.");
  }

  const { data, error } = await supabase
    .from("admins")
    .update({
      is_active: false,
      revoked_at: new Date().toISOString(),
      revoked_by: params.actorId,
      notes: params.reason ?? target.notes,
    })
    .eq("user_id", params.userId)
    .eq("level", target.level)
    .eq("is_active", true)
    .eq("permissions", "{" + target.permissions.join(",") + "}")
    .select("*")
    .maybeSingle();

  assertDbOk(error, "admins");
  if (!data) throw new HttpError(500, "La révocation n'a pas abouti.");

  const revoked = mapAdminRow(data as DbRow);

  await writeAudit(supabase, {
    actorId: params.actorId,
    actorEmail: params.actorEmail,
    action: "admin_revoked",
    targetUserId: revoked.userId,
    targetEmail: revoked.email,
    metadata: { level: revoked.level, reason: params.reason },
  });

  return revoked;
}
