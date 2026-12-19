import {
  requireActivePermission,
  createServiceClient,
  assertDbOk,
} from "@/app/lib/supabaseServer";
import {
  HttpError,
  handleApiError,
  jsonError,
  jsonOk,
  readJsonBody,
} from "@/app/lib/http";
import { uuidPattern } from "@/app/lib/trust/legal";
export const dynamic = "force-dynamic";
async function access(request: Request) {
  if (
    process.env.TRUST_MEDIATION !== "enabled" ||
    process.env.TRUST_REVIEWS !== "enabled"
  )
    throw new HttpError(503, "Instruction indisponible.");
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !uuidPattern.test(id))
    throw new HttpError(400, "Dossier invalide.");
  const actor = await requireActivePermission(request, "trust.mediate");
  const db = createServiceClient();
  const member = await db
    .from("trust_active_members")
    .select("thread,joined_at")
    .eq("dispute_id", id)
    .eq("user_id", actor.id)
    .eq("role", "mediator")
    .maybeSingle();
  if (member.error || !member.data)
    throw new HttpError(
      403,
      "Rejoignez la médiation pour accéder à ce dossier.",
    );
  return { actor, db, id, member: member.data };
}
export async function GET(request: Request) {
  try {
    const { actor, db, id, member } = await access(request);
    const dispute = await db
      .from("delivery_disputes")
      .select("subject,status,delivery_id,trust_stage,response_due,resolution")
      .eq("id", id)
      .single();
    assertDbOk(dispute.error, "dossier");
    const mission = await db
      .from("delivery_orders")
      .select("id,status,order_id,delivered_at")
      .eq("id", dispute.data!.delivery_id)
      .single();
    assertDbOk(mission.error, "mission");
    const m = mission.data!;
    const [
      order,
      lines,
      participants,
      proofs,
      bindings,
      history,
      codes,
      decisions,
      staff,
    ] = await Promise.all([
      db
        .from("orders")
        .select("id,payment_status,currency,total_amount")
        .eq("id", m.order_id)
        .single(),
      db
        .from("trust_lines")
        .select(
          "item_id,gross,net,quantity,hold_tx,resolution_tx,order_items(product_name)",
        )
        .eq("dispute", id)
        .eq("mission", m.id)
        .limit(100),
      db
        .from("trust_active_members")
        .select("user_id,role")
        .eq("thread", member.thread)
        .neq("role", "mediator"),
      db
        .from("trust_evidence")
        .select("id,created_at")
        .eq("thread", member.thread)
        .gte("created_at", member.joined_at)
        .order("created_at"),
      db
        .from("trust_bindings")
        .select("object_type,version_id,trust_versions(title,version)")
        .or(
          "and(object_type.eq.order,object_id.eq." +
            m.order_id +
            "),and(object_type.eq.delivery,object_id.eq." +
            m.id +
            "),and(object_type.eq.dispute,object_id.eq." +
            id +
            ")",
        ),
      db
        .from("delivery_events")
        .select("event_type,created_at")
        .eq("delivery_id", m.id)
        .order("created_at", { ascending: false })
        .limit(25),
      db
        .from("delivery_codes")
        .select("purpose,consumed_at")
        .eq("delivery_id", m.id)
        .not("consumed_at", "is", null),
      db
        .from("trust_decisions")
        .select(
          "id,item_id,subject_user,outcome,state,amount,reason,recovery,duration_days,rule,article,proposer,approver,evidence,review_reason,appeal_by,trust_execution(status,revision,due_at,route),trust_appeals(reason)",
        )
        .eq("dispute_id", id)
        .gte("created_at", member.joined_at)
        .order("created_at", { ascending: false })
        .limit(50),
      db
        .from("admins")
        .select("level,permissions")
        .eq("user_id", actor.id)
        .eq("is_active", true)
        .single(),
    ]);
    for (const r of [
      order,
      lines,
      participants,
      proofs,
      bindings,
      history,
      codes,
      decisions,
      staff,
    ])
      assertDbOk(r.error, "instruction");
    const allowed = (key: string) =>
      staff.data?.level === "owner" || staff.data?.permissions?.includes(key);
    const shared = await db.rpc("trust_shared_proofs", {
      p_actor: actor.id,
      p_case: id,
    });
    assertDbOk(shared.error, "pièces représentées");
    const accessible = [...(proofs.data ?? []), ...(shared.data ?? [])];
    const visible = new Set(accessible.map((e) => e.id));
    const canPreserve =
      allowed("trust.preserve") && process.env.TRUST_PRESERVATION === "enabled";
    const preservation = canPreserve
      ? await db
          .from("trust_preservation")
          .select("complaint,state,created_at,reason")
          .eq("dispute", id)
          .gte("created_at", member.joined_at)
          .order("created_at", { ascending: false })
          .limit(25)
      : null;
    if (preservation) assertDbOk(preservation.error, "conservation");
    const actions = decisions.data?.map(({ proposer, approver, ...row }) => {
      const eligible =
        proposer !== actor.id &&
        approver !== actor.id &&
        visible.has(row.evidence);
      return {
        ...row,
        restoreOriginal:
          process.env.TRUST_ORIGINAL_WALLET_REFUNDS === "enabled",
        canExecute:
          process.env.TRUST_EXECUTION === "enabled" &&
          proposer !== actor.id &&
          visible.has(row.evidence) &&
          ["approved", "upheld"].includes(row.state) &&
          Date.parse(row.appeal_by) <= Date.now() &&
          allowed(row.amount ? "trust.finance" : "trust.supervise"),
        canApprove:
          eligible &&
          row.state === "proposed" &&
          allowed(row.amount ? "trust.finance" : "trust.supervise"),
        canReview:
          eligible && row.state === "appealed" && allowed("trust.supervise"),
      };
    });
    return jsonOk({
      preservation: preservation?.data,
      dispute: dispute.data,
      canSupervise: allowed("trust.supervise"),
      mission: m,
      order: order.data,
      lines: lines.data,
      participants: participants.data,
      proofs: accessible,
      bindings: bindings.data,
      history: history.data,
      codes: codes.data,
      decisions: actions,
    });
  } catch (e) {
    return handleApiError(e);
  }
}
export async function POST(request: Request) {
  try {
    const { actor, db, id } = await access(request);
    const raw = await readJsonBody(request);
    const action = String(raw.action);
    if (
      ![
        "preserve",
        "stage",
        "execute",
        "approve",
        "reject",
        "uphold",
        "overturn",
        "propose",
      ].includes(action) ||
      raw.confirm !== true ||
      typeof raw.reason !== "string" ||
      raw.reason.trim().length < 10 ||
      raw.reason.length > 1500
    )
      return jsonError(400, "Action, confirmation et motif détaillé requis.");
    const input: Record<string, unknown> = { reason: raw.reason.trim() };
    const key = (name: string) => {
      const value = raw[name];
      if (typeof value !== "string" || !uuidPattern.test(value))
        throw new HttpError(400, "Référence manquante ou invalide.");
      return value;
    };
    const integer = (name: string) => {
      const n = Number(raw[name]);
      if (!Number.isSafeInteger(n) || n < 1)
        throw new HttpError(400, "Nombre entier positif requis.");
      return n;
    };
    if (action === "preserve") {
      if (process.env.TRUST_PRESERVATION !== "enabled")
        return jsonError(403, "Conservation indisponible.");
      const reference = String(raw.reference ?? "");
      if (!/^[A-Za-z0-9._/-]{4,80}$/.test(reference))
        return jsonError(400, "Indiquez une référence de plainte valide.");
      const result = await db.rpc("trust_preserve", {
        p_actor: actor.id,
        p_case: id,
        p_step: String(raw.operation),
        p_ref: reference,
        p_reason: input.reason,
        p_proofs: raw.operation === "request" ? [key("piece")] : [],
      });
      if (result.error)
        return jsonError(
          409,
          "Opération refusée. Vérifiez la référence, les pièces et la validation indépendante.",
        );
      return Response.json(
        { ok: true, data: result.data },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }
    if (action === "stage") {
      const r = await db.rpc("trust_update_case", {
        p_actor: actor.id,
        p_case: id,
        p_stage: String(raw.stage),
        p_before: String(raw.before),
        p_reason: input.reason,
      });
      if (r.error)
        return jsonError(
          409,
          "Transition refusée. Vérifiez les droits, les recours et les sommes encore gelées.",
        );
      return jsonOk({ recorded: true });
    }
    if (action === "execute") {
      if (process.env.TRUST_EXECUTION !== "enabled")
        return jsonError(403, "Exécution désactivée.");
      if (
        raw.step === "restore_original" &&
        process.env.TRUST_ORIGINAL_WALLET_REFUNDS !== "enabled"
      )
        return jsonError(403, "Restitution désactivée.");
      const decision = key("id");
      const q = await db
        .from("trust_decisions")
        .select("id")
        .eq("id", decision)
        .eq("dispute_id", id)
        .maybeSingle();
      assertDbOk(q.error, "vérification de la décision");
      if (!q.data) return jsonError(404, "Décision introuvable.");
      const result = await db.rpc("trust_execute", {
        p_actor: actor.id,
        p_decision: decision,
        p_action: String(raw.step),
        p_revision: integer("revision"),
        p_reason: input.reason,
        p_move: {
          proof: raw.transportProof,
          condition: raw.condition,
          handover: raw.handover,
          quantity: raw.quantity,
          carrier: raw.carrier,
          payer: raw.payer,
          tracking: raw.tracking,
        },
      });
      if (result.error)
        return jsonError(
          409,
          "Étape refusée. Vérifiez l’échéance du recours, l’état du dossier, les justificatifs et vos habilitations.",
        );
      return jsonOk({ recorded: true, status: result.data });
    }
    if (action === "propose") {
      const outcome = String(raw.outcome);
      input.outcome = outcome;
      input.evidence = key("evidence");
      input.rule = key("rule");
      input.article = integer("article");
      if (["refund", "release"].includes(outcome)) {
        input.item = key("item");
        input.amount = integer("amount");
      } else if (
        ["warning", "restriction", "suspend", "exclude"].includes(outcome)
      ) {
        input.subject = key("subject");
        if (["restriction", "suspend"].includes(outcome)) {
          input.days = integer("days");
          if (
            typeof raw.recovery !== "string" ||
            raw.recovery.length > 1000 ||
            raw.recovery.trim().length < 6
          )
            return jsonError(400, "Conditions de rétablissement requises.");
          input.recovery = raw.recovery.trim();
        }
      } else if (["replace", "return"].includes(outcome))
        input.item = key("item");
      else return jsonError(400, "Proposition inconnue.");
    } else {
      input.id = key("id");
      if (action === "approve") {
        if (
          typeof raw.deadline !== "string" ||
          !Number.isFinite(Date.parse(raw.deadline))
        )
          return jsonError(400, "Échéance du recours requise.");
        input.deadline = new Date(raw.deadline).toISOString();
      }
    }
    const r = await db.rpc("trust_review", {
      p_actor: actor.id,
      p_action: action,
      p_case: id,
      p_input: input,
    });
    if (r.error)
      return jsonError(
        409,
        r.error.message.includes("EVIDENCE_REVIEW_REQUIRED")
          ? "Consultez la pièce du dossier avant de vous prononcer."
          : "Décision refusée. Vérifiez le dossier, les habilitations, la règle citée et les montants.",
      );
    return jsonOk({ recorded: true });
  } catch (e) {
    return handleApiError(e);
  }
}
