/**
 * IBXpress – Plateforme : équipe d'administration (§30, §33).
 *
 * GET  : liste des administrateurs + journal d'audit + mon propre accès.
 * POST : { action: "grant",  email, level, permissions?, notes? }
 *        { action: "update", userId, level?, permissions?, notes? }
 *        { action: "revoke", userId, reason? }
 *
 * Lecture réservée aux administrateurs ; nomination et révocation exigent la
 * permission `admins.manage` (niveaux owner / admin). Toute décision est
 * journalisée (append-only). Aucun administrateur n'est créé par défaut.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireAdminManager, requireActivePermission } from "../../../lib/supabaseServer";
import { grantAdmin, listAdmins, listAuditLog, revokeAdmin, updateAdmin } from "../../../lib/admin/adminService";
import { ADMIN_LEVEL_PERMISSIONS, ADMIN_LEVEL_VALUES } from "../../../lib/delivery/adminPolicy";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function GET(request: Request): Promise<Response> {
  try {
    const context = await requireAdminManager(request);
    const supabase = createServiceClient();

    const [{ admins, activeOwners }, audit] = await Promise.all([
      listAdmins(supabase),
      listAuditLog(supabase, 50),
    ]);

    return jsonOk({
      admins,
      activeOwners,
      audit,
      me: {
        userId: context.user.id,
        email: context.user.email,
        level: context.level,
        permissions: context.permissions,
      },
      levels: ADMIN_LEVEL_VALUES.map((level) => ({
        value: level,
        permissions: ADMIN_LEVEL_PERMISSIONS[level],
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const context = await requireAdminManager(request);
    await requireActivePermission(request, "admins.manage");
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    const action = typeof payload.action === "string" ? payload.action : "";
    if (Array.isArray(payload.permissions) && payload.permissions.some(p=>String(p).startsWith("trust.")) &&
        context.level !== "owner") {
      return jsonError(403, "Le propriétaire attribue les habilitations du centre de confiance.");
    }

    if (action === "grant") {
      const admin = await grantAdmin(supabase, {
        actorId: context.user.id,
        actorEmail: context.user.email,
        actorLevel: context.level,
        input: {
          email: payload.email,
          level: payload.level,
          permissions: payload.permissions,
          notes: payload.notes,
        },
      });

      return jsonOk({ admin }, 201);
    }

    const userId = typeof payload.userId === "string" ? payload.userId : "";
    if (!UUID_RE.test(userId)) {
      return jsonError(400, "Identifiant d'utilisateur invalide.");
    }

    if (action === "update") {
      const admin = await updateAdmin(supabase, {
        actorId: context.user.id,
        actorEmail: context.user.email,
        actorLevel: context.level,
        userId,
        input: {
          level: payload.level,
          permissions: payload.permissions,
          notes: payload.notes,
        },
      });

      return jsonOk({ admin });
    }

    if (action === "revoke") {
      const admin = await revokeAdmin(supabase, {
        actorId: context.user.id,
        actorLevel: context.level,
        actorEmail: context.user.email,
        userId,
        reason: typeof payload.reason === "string" ? payload.reason : null,
      });

      return jsonOk({ admin });
    }

    return jsonError(400, "Action inconnue : utilisez « grant », « update » ou « revoke ».");
  } catch (error) {
    return handleApiError(error);
  }
}
