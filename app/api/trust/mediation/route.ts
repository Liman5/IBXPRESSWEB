import { createHash } from "node:crypto";
import { documentSignature } from "@/app/lib/trust/evidence";
import sharp from "sharp";
import {
  createServiceClient,
  requireUser,
  assertDbOk,
} from "@/app/lib/supabaseServer";
import {
  jsonOk,
  jsonError,
  handleApiError,
  readJsonBody,
  HttpError,
} from "@/app/lib/http";
import {
  uploadFile,
  STORAGE_SCOPES,
  STORAGE_BUCKETS,
  signedUrlFor,
} from "@/app/lib/storage";
import { matchesDeclaredImageType } from "@/app/lib/storage/imageSignature";
import { notifyEvent } from "@/app/lib/notifications/service";
import { uuidPattern } from "@/app/lib/trust/legal";
import {
  MESSAGE_PAGE_SIZE,
  CONVERSATION_PAGE_SIZE,
} from "@/app/lib/chat/pagination";
import { MAX_MESSAGE_LENGTH } from "@/app/lib/chat/validation";

export const dynamic = "force-dynamic";
function requireEnabled() {
  if (process.env.TRUST_MEDIATION !== "enabled")
    throw new HttpError(
      503,
      "Médiation indisponible. Votre dossier reste accessible auprès de l’assistance.",
    );
}
async function access(request: Request, id: string | null) {
  requireEnabled();
  const user = await requireUser(request);
  const db = createServiceClient();
  if (!id || !uuidPattern.test(id))
    throw new HttpError(400, "Référence invalide.");
  const member = await db
    .from("trust_active_members")
    .select("thread,role,joined_at")
    .eq("dispute_id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  assertDbOk(member.error, "médiation");
  return { user, db, member: member.data };
}
export async function GET(request: Request) {
  try {
    requireEnabled();
    const p = new URL(request.url).searchParams,
      id = p.get("id"),
      offset = Number(p.get("offset") ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000)
      return jsonError(400, "Page incorrecte.");
    if (!id) {
      const user = await requireUser(request);
      const r = await createServiceClient()
        .from("trust_active_members")
        .select("dispute_id,joined_at,role")
        .eq("user_id", user.id)
        .order("joined_at", { ascending: false })
        .range(offset, offset + CONVERSATION_PAGE_SIZE);
      assertDbOk(r.error, "médiations");
      return jsonOk({
        items: r.data?.slice(0, CONVERSATION_PAGE_SIZE),
        more: (r.data?.length ?? 0) > CONVERSATION_PAGE_SIZE,
      });
    }
    const { user, db, member } = await access(request, id);
    if (!member) {
      const can = await db.rpc("trust_mediator", { p_id: user.id });
      if (can.data === true) return jsonOk({ canStart: true });
      return jsonError(403, "Accès au dossier refusé.");
    }
    const info = await db
      .from("delivery_disputes")
      .select("trust_stage,status,response_due,resolution")
      .eq("id", id)
      .single();
    assertDbOk(info.error, "étape du dossier");
    const isStaff = member.role === "mediator";
    const note = p.has("notes");
    if (note && !isStaff)
      return jsonError(403, "Accès réservé à la médiation.");
    let q = note
      ? db
          .from("trust_internal_notes")
          .select("id,body,created_at,reason,author")
          .eq("thread", member.thread)
      : db
          .from("messages")
          .select("id,body,created_at,metadata,sender_id")
          .eq("conversation_id", member.thread)
          .gte("created_at", member.joined_at);
    const r = await q
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + MESSAGE_PAGE_SIZE);
    assertDbOk(r.error, "échanges");
    let decisions;
    if (!note && !offset && process.env.TRUST_REVIEWS === "enabled") {
      let reviews = db
        .from("trust_decisions")
        .select(
          "id,outcome,amount,reason,rule,article,state,appeal_by,recovery,duration_days,review_reason,reviewed_at,decided_at,trust_execution(status,due_at,fee)",
        )
        .eq("dispute_id", id)
        .gte("created_at", member.joined_at)
        .in("state", ["approved", "appealed", "upheld", "overturned"]);
      if (!isStaff) {
        reviews =
          member.role === "driver"
            ? reviews.eq("subject_user", user.id)
            : reviews.or("subject_user.is.null,subject_user.eq." + user.id);
      }
      const list = await reviews
        .order("created_at", { ascending: false })
        .limit(50);
      assertDbOk(list.error, "décisions");
      decisions = list.data;
    }
    return jsonOk({
      caseInfo:
        member.role === "driver" ||
        (!isStaff && info.data?.trust_stage === "risk")
          ? { status: info.data?.status }
          : info.data,
      decisions,
      instruction: isStaff && process.env.TRUST_REVIEWS === "enabled",
      thread: member.thread,
      role: member.role,
      handoverEnabled: process.env.TRUST_EXECUTION === "enabled",
      items: (r.data ?? [])
        .slice(0, MESSAGE_PAGE_SIZE)
        .reverse()
        .map((row) => {
          if (!("sender_id" in row)) return row;
          const { sender_id, ...rest } = row;
          return { ...rest, own: sender_id === user.id };
        }),
      more: (r.data?.length ?? 0) > MESSAGE_PAGE_SIZE,
    });
  } catch (e) {
    return handleApiError(e);
  }
}
export async function POST(request: Request) {
  try {
    const id = new URL(request.url).searchParams.get("id");
    const { user, db, member } = await access(request, id);
    const form = request.headers
      .get("content-type")
      ?.includes("multipart/form-data");
    let action: string, input: Record<string, unknown>;
    if (form) {
      if (!member) return jsonError(403, "Accès refusé.");
      const length = Number(request.headers.get("content-length"));
      if (!length || length > 4300000)
        return jsonError(413, "Pièce limitée à 4 Mo.");
      const file = (await request.formData()).get("file");
      if (
        !(file instanceof File) ||
        file.size > 4194304 ||
        ![
          "image/png",
          "image/jpeg",
          "image/webp",
          "application/pdf",
          "video/mp4",
        ].includes(file.type)
      )
        return jsonError(400, "Image, PDF ou MP4 requis.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!file.type.startsWith("image/")) {
        if (!documentSignature(bytes, file.type))
          return jsonError(
            400,
            "Document non reconnu ou contenu actif refusé.",
          );
      } else {
        if (!matchesDeclaredImageType(bytes, file.type))
          return jsonError(400, "Format incorrect.");
        const valid = await sharp(bytes, {
          limitInputPixels: 16000000,
          failOn: "warning",
        })
          .resize(1, 1)
          .toBuffer()
          .then(
            () => true,
            () => false,
          );
        if (!valid) return jsonError(400, "Image illisible ou trop grande.");
      }
      const quota = await db
        .from("trust_evidence")
        .select("id", { count: "exact", head: true })
        .eq("thread", member.thread);
      if (quota.error || quota.count === null || quota.count >= 20)
        return jsonError(409, "Dépôt indisponible.");
      const stored = await uploadFile({
        scope: STORAGE_SCOPES.DISPUTE_FILE,
        resourceId: id!,
        body: bytes,
        sizeBytes: file.size,
        mimeType: file.type,
      });
      action = "evidence";
      input = {
        key: stored.objectKey,
        hash: createHash("sha256").update(bytes).digest("hex"),
        bytes: file.size,
        mime: file.type,
      };
    } else {
      const raw = await readJsonBody(request);
      action = String(raw.action ?? "");
      if (action === "share") {
        if (
          !member ||
          raw.confirm !== true ||
          typeof raw.id !== "string" ||
          !uuidPattern.test(raw.id)
        )
          return jsonError(403, "Accord requis.");
        const result = await db.rpc("trust_renew_evidence", {
          p_actor: user.id,
          p_case: id,
          p_id: raw.id,
        });
        if (result.error)
          return jsonError(
            409,
            "Partage indisponible ou pièce déjà accessible au médiateur.",
          );
        return jsonOk({ recorded: true });
      }
      if (action === "handover") {
        if (
          !member ||
          process.env.TRUST_EXECUTION !== "enabled" ||
          process.env.TRUST_REVIEWS !== "enabled" ||
          typeof raw.id !== "string" ||
          !uuidPattern.test(raw.id)
        )
          return jsonError(403, "Remise indisponible.");
        const result = await db.rpc("trust_handover_issue", {
          p_actor: user.id,
          p_case: id,
          p_decision: raw.id,
        });
        if (result.error)
          return jsonError(
            409,
            "Vérifiez le destinataire et le statut du transport.",
          );
        const response = jsonOk({ handover: result.data });
        response.headers.set("Cache-Control", "private, no-store");
        return response;
      }
      if (
        action === "appeal" &&
        member &&
        process.env.TRUST_REVIEWS === "enabled"
      ) {
        if (
          typeof raw.id !== "string" ||
          !uuidPattern.test(raw.id) ||
          typeof raw.reason !== "string" ||
          raw.reason.trim().length < 5 ||
          raw.reason.length > 1500
        )
          return jsonError(400, "Décision et motif requis.");
        const result = await db.rpc("trust_review", {
          p_actor: user.id,
          p_case: id,
          p_action: "appeal",
          p_input: { id: raw.id, reason: raw.reason.trim() },
        });
        if (result.error)
          return jsonError(
            409,
            "Recours indisponible. Vérifiez le délai et actualisez le dossier.",
          );
        return jsonOk({ recorded: true });
      }
      if (
        ![
          "start",
          "driver",
          "revoke",
          "message",
          "note",
          "request",
          "view",
        ].includes(action) ||
        (!member && action !== "start")
      )
        return jsonError(403, "Opération refusée.");
      const body = typeof raw.body === "string" ? raw.body.trim() : "";
      if (
        ["message", "request", "note"].includes(action) &&
        (!body || body.length > MAX_MESSAGE_LENGTH)
      )
        return jsonError(400, "Texte vide ou trop long.");
      input = {
        body,
        reason: typeof raw.reason === "string" ? raw.reason.trim() : null,
        id: raw.id,
      };
    }
    const { data, error } = await db.rpc("trust_mediate", {
      p_actor: user.id,
      p_case: id,
      p_action: action,
      p_input: input,
    });
    if (error)
      return jsonError(
        409,
        "Opération refusée. Vérifiez vos droits et l’état du dossier.",
      );
    if (action === "view") {
      const signed = await signedUrlFor({
        bucket: STORAGE_BUCKETS.PRIVATE,
        objectKey: data.key,
        ttlSeconds: 60,
      });
      return Response.json(
        { ok: true, data: { url: signed.url } },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }
    if (data.event && data.recipients?.length) {
      const notification = await notifyEvent(db, {
        eventKey: "trust.mediation",
        recipients: data.recipients,
        params: { deepLink: "/trust/mediation?id=" + id },
      }).catch(() => null);
      return jsonOk({ recorded: true, notificationPending: !notification });
    }
    return jsonOk({ recorded: true });
  } catch (e) {
    return handleApiError(e);
  }
}
