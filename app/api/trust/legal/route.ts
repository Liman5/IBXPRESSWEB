import {
  createServiceClient,
  getRequestUser,
  requireUser,
} from "@/app/lib/supabaseServer";
import {
  HttpError,
  handleApiError,
  jsonOk,
  readJsonBody,
} from "@/app/lib/http";
import {
  features,
  legalAction,
  legalDraft,
  slugPattern,
  uuidPattern,
} from "@/app/lib/trust/legal";
import { templates } from "@/app/lib/trust/templates";

export const dynamic = "force-dynamic";
type Db = ReturnType<typeof createServiceClient>;
const columns =
  "id,slug,version,title,summary,category,status,published_at,effective_at,audience,features,acceptance";
function check(error: unknown) {
  if (error)
    throw new HttpError(503, "Le registre est temporairement indisponible.");
}
async function rights(db: Db, id: string) {
  const { data, error } = await db
    .from("admins")
    .select("level,permissions")
    .eq("user_id", id)
    .eq("is_active", true)
    .maybeSingle();
  check(error);
  const owner = data?.level === "owner";
  const edit = owner || data?.permissions?.includes("trust.edit");
  const review = owner || data?.permissions?.includes("trust.review");
  if (!edit && !review)
    throw new HttpError(403, "Habilitation juridique requise.");
  return {
    owner,
    edit,
    review,
    publish: owner && process.env.TRUST_LEGAL_PUBLICATION === "enabled",
  };
}
export async function GET(request: Request) {
  try {
    const p = new URL(request.url).searchParams,
      admin = p.get("admin") === "1",
      id = p.get("id"),
      slug = p.get("slug");
    const mine = p.get("mine") === "1";
    const user =
      admin || mine
        ? await requireUser(request)
        : await getRequestUser(request);
    const db = createServiceClient();
    const access = admin && user ? await rights(db, user.id) : null;
    if (admin && p.has("templates")) {
      const key = p.get("templates");
      return jsonOk(
        key
          ? (templates.find((t) => t.slug === key) ?? null)
          : templates.map(({ slug, title }) => ({ slug, title })),
      );
    }
    if (admin && p.has("operator")) {
      if (!access?.owner)
        throw new HttpError(403, "Accès réservé au propriétaire.");
      const r = await db
        .from("trust_operator")
        .select("details,revision")
        .single();
      check(r.error);
      return jsonOk(r.data);
    }
    if ((id && !uuidPattern.test(id)) || (slug && !slugPattern.test(slug)))
      throw new HttpError(400, "Référence invalide.");
    const offset = Number(p.get("offset") ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000)
      throw new HttpError(400, "Page invalide.");
    const history = Boolean(admin || slug || id || mine);
    let query = db
      .from(history ? "trust_versions" : "trust_current")
      .select(
        [
          columns,
          admin ? "revision" : "",
          id ? "body,fingerprint,operator" : "",
          mine ? "trust_acceptances!inner(accepted_at)" : "",
        ]
          .filter(Boolean)
          .join(","),
      );
    const context = p.get("context");
    const feature =
      context === "checkout"
        ? "order"
        : context === "mission"
          ? "delivery"
          : context;
    if (!history && feature && features.includes(feature))
      query = query.overlaps("features", ["all", feature]);
    if (!admin && history)
      query = query
        .not("published_at", "is", null)
        .lte("effective_at", new Date().toISOString());
    if (mine) query = query.eq("trust_acceptances.user_id", user!.id);
    if (id) query = query.eq("id", id);
    if (slug) query = query.eq("slug", slug);
    const search = p
      .get("q")
      ?.trim()
      .slice(0, 80)
      .replace(/[^\p{L}\p{N} '-]/gu, "");
    if (search)
      query = query.or(
        "title.ilike.%" + search + "%,body.ilike.%" + search + "%",
      );
    if (p.get("category")) query = query.eq("category", p.get("category")!);
    const r = await query
      .order("slug")
      .order("version", { ascending: false })
      .range(offset, offset + 20);
    check(r.error);
    const rows: Record<string, unknown>[] = (r.data ?? []) as unknown as Record<
      string,
      unknown
    >[];
    if (id && rows[0]) {
      const current = await db
        .from("trust_current")
        .select("id")
        .eq("id", id)
        .maybeSingle();
      check(current.error);
      rows[0].current = Boolean(current.data);
      if (user) {
        const receipt = await db
          .from("trust_acceptances")
          .select("accepted_at")
          .eq("user_id", user.id)
          .eq("version_id", id)
          .maybeSingle();
        check(receipt.error);
        rows[0].accepted_at = receipt.data?.accepted_at;
      }
      if (admin) {
        const stats = await db
          .from("trust_acceptances")
          .select("*", { head: true, count: "exact" })
          .eq("version_id", id);
        check(stats.error);
        rows[0].count = stats.count;
      }
    }
    return jsonOk({
      rows: rows.slice(0, 20),
      more: rows.length > 20,
      access,
      signedIn: Boolean(user),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    if (Number(request.headers.get("content-length")) > 360000)
      throw new HttpError(413, "Document trop volumineux.");
    const input = await readJsonBody(request);
    const db = createServiceClient();
    if (input.action === "importDrafts") {
      if (!(await rights(db, user.id)).owner)
        throw new HttpError(403, "Import réservé au propriétaire.");
      const models = templates.map((template) => legalDraft(template));
      const { data: created, error } = await db.rpc("trust_import_drafts", {
        p_actor: user.id,
        p_models: models,
      });
      if (error?.code === "PGRST202")
        throw new HttpError(503, "L’import nécessite la migration 193.");
      check(error);
      return jsonOk({ created, existing: models.length - Number(created) });
    }
    const { action, data } = legalAction(input);
    if (action !== "accept") {
      const access = await rights(db, user.id);
      if (action === "publish" && !access.publish)
        throw new HttpError(403, "Publication verrouillée.");
      if (
        ["operator", "archive"].includes(action)
          ? !access.owner
          : ["approve", "reject"].includes(action)
            ? !access.review
            : !access.edit
      )
        throw new HttpError(403, "Opération non autorisée.");
    }
    const result =
      action === "accept"
        ? await db.rpc("trust_accept", {
            p_actor: user.id,
            p_id: data.id,
            p_hash: data.hash,
            p_context: data.context,
          })
        : await db.rpc("trust_edit", {
            p_actor: user.id,
            p_action: action,
            p_input: data,
          });
    if (result.error)
      throw new HttpError(
        409,
        "Opération refusée. Vérifiez la révision, les mentions légales, le visa indépendant et la date.",
      );
    return jsonOk({ result: result.data });
  } catch (error) {
    return handleApiError(error);
  }
}
