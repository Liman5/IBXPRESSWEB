/**
 * IBXpress – Administration : CATÉGORIES et SOUS-CATÉGORIES.
 *
 * GET    /api/admin/categories
 *   → { categories: [{ id, name, imageUrl, position, isActive, subcategories }] }
 * POST   /api/admin/categories   { type: "category" | "subcategory", name, categoryId? }
 * PATCH  /api/admin/categories   { type, id, name?, position?, isActive? }
 * DELETE /api/admin/categories?type=category|subcategory&id=…
 *
 * Import et restauration via /api/admin/categories/images.
 *
 * Les identifiants sont des TEXT : ceux déjà utilisés par le web et le mobile
 * (`phones`, `electronics`…) sont conservés, aucun lien existant ne casse.
 */

import { writeAudit } from "../../../lib/admin/adminService";
import {
  handleApiError,
  jsonError,
  jsonOk,
  readJsonBody,
} from "../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

type DbRow = Record<string, unknown>;

const MAX_NAME = 60;

function text(value: unknown, max = MAX_NAME): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** `Nom libre` → `nom-libre`. */
function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
}

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();

    const [categories, subcategories] = await Promise.all([
      supabase
        .from("categories")
        .select("*")
        .order("position", { ascending: true }),
      supabase
        .from("subcategories")
        .select("*")
        .order("position", { ascending: true }),
    ]);

    if (categories.error) {
      return jsonError(
        500,
        "Catégories illisibles : la migration 136 est-elle appliquée ?",
      );
    }
    if (subcategories.error) {
      return jsonError(
        500,
        "Sous-catégories illisibles : la migration 136 est-elle appliquée ?",
      );
    }

    const byCategory = new Map<string, DbRow[]>();
    for (const sub of (subcategories.data ?? []) as DbRow[]) {
      const key = String(sub.category_id);
      byCategory.set(key, [...(byCategory.get(key) ?? []), sub]);
    }

    return jsonOk({
      categories: ((categories.data ?? []) as DbRow[]).map((row) => ({
        id: String(row.id),
        name: String(row.name ?? ""),
        imageUrl: typeof row.image_url === "string" ? row.image_url : null,
        position: Number(row.position) || 0,
        isActive: row.is_active !== false,
        subcategories: (byCategory.get(String(row.id)) ?? []).map((sub) => ({
          id: String(sub.id),
          categoryId: String(sub.category_id),
          name: String(sub.name ?? ""),
          imageUrl: typeof sub.image_url === "string" ? sub.image_url : null,
          position: Number(sub.position) || 0,
          isActive: sub.is_active !== false,
        })),
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const actor = await requireAdmin(request);
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    const type = text(payload.type, 20) || "category";
    const name = text(payload.name);
    if (name.length < 2)
      return jsonError(400, "Le nom est obligatoire (2 caractères minimum).");

    if (payload.imageUrl)
      return jsonError(400, "Utilisez le gestionnaire de visuels.");

    if (type === "subcategory") {
      const categoryId = text(payload.categoryId, 120);
      if (!categoryId)
        return jsonError(400, "Choisissez la catégorie parente.");

      const id = text(payload.id, 120) || `${categoryId}-${slugify(name)}`;
      if (!/^[a-z0-9_-]+$/i.test(id) || id === "cover")
        return jsonError(400, "Identifiant invalide.");
      const { data: last } = await supabase
        .from("subcategories")
        .select("position")
        .eq("category_id", categoryId)
        .order("position", { ascending: false })
        .limit(1)
        .maybeSingle();

      const { error } = await supabase.from("subcategories").insert({
        id,
        category_id: categoryId,
        name,
        image_url: null,
        position: Number((last as DbRow | null)?.position ?? -1) + 1,
      });

      if (error)
        return jsonError(400, `Création impossible : ${error.message}`);
      await writeAudit(supabase, {
        actorId: actor.id,
        actorEmail: actor.email,
        action: "other",
        metadata: {
          event: "category." + request.method.toLowerCase(),
          type,
          id,
        },
      });
      return jsonOk({ id }, 201);
    }

    const id = text(payload.id, 60) || slugify(name);
    if (!/^[a-z0-9_-]+$/i.test(id))
      return jsonError(400, "Identifiant invalide.");
    if (id.length < 2) return jsonError(400, "Identifiant invalide.");

    const { data: last } = await supabase
      .from("categories")
      .select("position")
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();

    const { error } = await supabase.from("categories").insert({
      id,
      name,
      image_url: null,
      position: Number((last as DbRow | null)?.position ?? -1) + 1,
    });

    if (error) return jsonError(400, `Création impossible : ${error.message}`);
    await writeAudit(supabase, {
      actorId: actor.id,
      actorEmail: actor.email,
      action: "other",
      metadata: { event: "category." + request.method.toLowerCase(), type, id },
    });
    return jsonOk({ id }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const actor = await requireAdmin(request);
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    const type = text(payload.type, 20) || "category";
    const id = text(payload.id, 120);
    if (!id) return jsonError(400, "Élément non précisé.");

    /* Seuls les champs réellement fournis sont modifiés. */
    const update: DbRow = {};
    if (typeof payload.name === "string") {
      const name = text(payload.name);
      if (name.length < 2) return jsonError(400, "Le nom est obligatoire.");
      update.name = name;
    }
    if ("imageUrl" in payload)
      return jsonError(400, "Utilisez le gestionnaire de visuels.");
    if (
      typeof payload.position === "number" &&
      Number.isFinite(payload.position)
    ) {
      update.position = Math.max(0, Math.trunc(payload.position));
    }
    if (typeof payload.isActive === "boolean")
      update.is_active = payload.isActive;

    if (Object.keys(update).length === 0)
      return jsonError(400, "Aucun changement fourni.");

    const table = type === "subcategory" ? "subcategories" : "categories";
    const { error } = await supabase.from(table).update(update).eq("id", id);
    if (error)
      return jsonError(400, `Modification impossible : ${error.message}`);

    await writeAudit(supabase, {
      actorId: actor.id,
      actorEmail: actor.email,
      action: "other",
      metadata: { event: "category." + request.method.toLowerCase(), type, id },
    });
    return jsonOk({ id });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const actor = await requireAdmin(request);
    const url = new URL(request.url);
    const type = url.searchParams.get("type") ?? "category";
    const id = (url.searchParams.get("id") ?? "").trim();
    if (!id) return jsonError(400, "Élément non précisé.");

    const supabase = createServiceClient();

    if (type === "subcategory") {
      const { error } = await supabase
        .from("subcategories")
        .delete()
        .eq("id", id);
      if (error)
        return jsonError(400, `Suppression impossible : ${error.message}`);
      await writeAudit(supabase, {
        actorId: actor.id,
        actorEmail: actor.email,
        action: "other",
        metadata: {
          event: "category." + request.method.toLowerCase(),
          type,
          id,
        },
      });
      return jsonOk({ id });
    }

    /* Garde-fou : on ne supprime pas une catégorie qui contient encore des
       sous-catégories (la cascade effacerait tout sans confirmation). */
    const { count } = await supabase
      .from("subcategories")
      .select("id", { count: "exact", head: true })
      .eq("category_id", id);
    if ((count ?? 0) > 0) {
      return jsonError(
        409,
        "Cette catégorie contient encore des sous-catégories. Supprimez-les d'abord, ou désactivez-la.",
      );
    }

    const { error } = await supabase.from("categories").delete().eq("id", id);
    if (error)
      return jsonError(400, `Suppression impossible : ${error.message}`);
    await writeAudit(supabase, {
      actorId: actor.id,
      actorEmail: actor.email,
      action: "other",
      metadata: { event: "category." + request.method.toLowerCase(), type, id },
    });
    return jsonOk({ id });
  } catch (error) {
    return handleApiError(error);
  }
}
