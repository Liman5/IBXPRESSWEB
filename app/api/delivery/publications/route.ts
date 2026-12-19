import { requireUser, requireAdmin, requireActivePermission, createServiceClient, assertDbOk } from "../../../lib/supabaseServer";
import { jsonError, jsonOk, readJsonBody, handleApiError } from "../../../lib/http";
import { writeAudit } from "../../../lib/admin/adminService";
import { uploadFile, STORAGE_SCOPES } from "../../../lib/storage";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const query = new URL(request.url).searchParams;
    const admin = query.has("admin");
    const user = await (admin ? requireAdmin : requireUser)(request);
    const db = createServiceClient();
    const list = await db
      .from(admin ? "delivery_rules" : "delivery_current_rules")
      .select(query.has("index") ? "id,topic,title,version,required,effective_at" : "*")
      .order("topic")
      .order("version", { ascending: false });
    assertDbOk(list.error, "delivery_rules");
    if (admin) return jsonOk({ rules: list.data });
    const receipts = await db.from("delivery_rule_receipts").select("rule_id").eq("user_id", user.id);
    assertDbOk(receipts.error, "delivery_rule_receipts");
    return jsonOk({ rules: list.data, accepted: receipts.data?.map((r) => r.rule_id) });
  } catch (e) {
    return handleApiError(e);
  }
}
export async function POST(request: Request) {
  try {
    const db = createServiceClient();
    if (request.headers.get("content-type")?.includes("multipart/form-data")) {
      const admin = await requireAdmin(request);
      const file = (await request.formData()).get("file");
      if (!(file instanceof File) || file.type !== "image/webp" || file.size > 300000)
        return jsonError(400, "Image WebP requise, 300 Ko maximum.");
      const stored = await uploadFile({
        resourceId: admin.id,
        scope: STORAGE_SCOPES.BANNER_IMAGE,
        mimeType: file.type,
        sizeBytes: file.size,
        body: await file.arrayBuffer(),
        originalName: file.name,
      });
      if (!stored.publicUrl) return jsonError(500, "Domaine R2 manquant.");
      await writeAudit(db, {
        actorId: admin.id,
        actorEmail: admin.email,
        action: "delivery.banner.upload",
        metadata: { key: stored.objectKey },
      });
      return jsonOk({ url: stored.publicUrl });
    }
    const b = await readJsonBody(request),
      id = String(b.id);
    if (b.action === "accept") {
      const user = await requireUser(request);
      const r = await db.from("delivery_current_rules").select("id").eq("id", id).maybeSingle();
      if (!r.data) return jsonError(409, "Version remplacée. Actualisez les règlements.");
      const receipt = await db
        .from("delivery_rule_receipts")
        .upsert(
          { rule_id: id, user_id: user.id },
          { onConflict: "user_id,rule_id", ignoreDuplicates: true },
        );
      assertDbOk(receipt.error, "delivery_rule_receipts");
      return jsonOk({ ok: true });
    }
    const admin = await requireActivePermission(request, "trust.edit");
    if (b.action === "publish" || b.action === "archive") {
      const owner = await db.from("admins").select("user_id").eq("user_id",admin.id)
        .eq("level","owner").eq("is_active",true).maybeSingle();
      if (!owner.data || (b.action === "publish" && process.env.TRUST_LEGACY_PUBLICATION !== "enabled"))
        return jsonError(403, "Publication ou archivage non autorisé.");
      if (b.action === "publish" && Date.parse(String(b.effective)) < Date.now())
        return jsonError(400, "L’entrée en vigueur ne peut pas être rétroactive.");
    }
    const current = await db.from("delivery_rules").select("*").eq("id", id).single();
    if (!current.data) return jsonError(404, "Version introuvable.");
    const row = current.data;
    const now = new Date().toISOString();
    let result;
    if (b.action === "draft") {
      const body = String(b.body ?? "").trim();
      if (!body || body.length > 50000) return jsonError(400, "Texte vide ou trop long.");
      const newest = await db
        .from("delivery_rules")
        .select("version")
        .eq("topic", row.topic)
        .order("version", { ascending: false })
        .limit(1)
        .single();
      result = await db
        .from("delivery_rules")
        .insert({
          topic: row.topic,
          title: row.title,
          version: Number(newest.data?.version) + 1,
          body,
          required: b.required === true,
        })
        .select("id")
        .single();
    } else if (
      b.action === "publish" &&
      b.confirm === true &&
      Number.isFinite(Date.parse(String(b.effective)))
    ) {
      result = await db
        .from("delivery_rules")
        .update({
          state: "published",
          published_at: now,
          effective_at: new Date(String(b.effective)).toISOString(),
        })
        .eq("id", id)
        .eq("state", "draft")
        .select("id")
        .single();
    } else if (b.action === "archive") {
      result = await db
        .from("delivery_rules")
        .update({ state: "archived", archived_at: now })
        .eq("id", id)
        .neq("state", "archived")
        .select("id")
        .single();
    } else return jsonError(400, "Action ou date invalide.");
    if (!result.data) return jsonError(409, "Version indisponible. Actualisez le document.");
    await writeAudit(db, {
      actorId: admin.id,
      actorEmail: admin.email,
      action: "delivery.rules." + b.action,
      metadata: { source: id, id: result.data.id },
    });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleApiError(e);
  }
}
