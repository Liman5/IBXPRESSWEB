import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import {
  handleApiError,
  jsonError,
  jsonOk,
  readJsonBody,
} from "../../../lib/http";
import { loadSellerIdForUser } from "../../../lib/delivery/missionService";
import {
  headObject,
  putObject,
  presignGet,
} from "../../../lib/storage/r2Client";
import { STORAGE_BUCKETS } from "../../../lib/storage";
import { createHash } from "node:crypto";
import sharp from "sharp";

export async function POST(request: Request) {
  try {
    const user = await requireUser(request),
      db = createServiceClient(),
      seller = await loadSellerIdForUser(db, user.id);
    const params = new URL(request.url).searchParams;
    if (!seller || seller !== params.get("seller"))
      return jsonError(403, "Boutique inaccessible.");
    const hash = params.get("asset");
    if (hash) {
      if (!/^[0-9a-f]{64}$/.test(hash))
        return jsonError(400, "Référence invalide.");
      const target = {
        bucket: STORAGE_BUCKETS.PRIVATE,
        objectKey: "ads-projects/" + seller + "/" + hash,
      };
      const present = await headObject(target);
      if (params.has("download"))
        return present
          ? jsonOk(await presignGet({ ...target, ttlSeconds: 120 }))
          : jsonError(404, "Image absente.");
      if (present) return jsonOk({ exists: true });
      if (!params.has("upload")) return jsonOk({ exists: false });
      if (Number(request.headers.get("content-length")) > 4300000)
        return jsonError(413, "Image trop lourde.");
      const file = (await request.formData()).get("file");
      if (!file || typeof file === "string" || file.size > 4194304)
        return jsonError(400, "Fichier invalide.");
      const body = Buffer.from(await file.arrayBuffer());
      if (createHash("sha256").update(body).digest("hex") !== hash)
        return jsonError(400, "Empreinte incorrecte.");
      const meta = await sharp(body, { limitInputPixels: 6000000 })
        .metadata()
        .catch(() => null);
      if (
        !meta?.format ||
        !["jpeg", "png", "webp"].includes(meta.format) ||
        (meta.pages ?? 1) > 1
      )
        return jsonError(400, "Image non prise en charge.");
      try {
        await putObject({
          ...target,
          body,
          exclusive: true,
          mimeType: "image/" + meta.format,
        });
      } catch (e) {
        if (!(await headObject(target))) throw e;
      }
      return jsonOk({ exists: true });
    }
    const b = await readJsonBody(request);
    const projects = () => db.from("ads_projects");
    if (b.list) {
      const { data, error } = await projects()
        .select("id,revision,mutation,updated_at")
        .eq("seller_id", seller)
        .order("id")
        .gt("id", String(b.after || ""))
        .limit(100);
      if (error) throw error;
      return jsonOk({ rows: data });
    }
    const id = String(b.id ?? "");
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id))
      return jsonError(400, "Projet invalide.");
    const current = async () => {
      const { data, error } = await projects()
        .select("id,revision,mutation,updated_at,form")
        .eq("seller_id", seller)
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return data;
    };
    if (b.get) return jsonOk({ row: await current() });
    const revision = Number(b.revision),
      form = b.form as {projectId:string;project:{layers:unknown[];width:number;height:number}}|null;
    if (
      !Number.isSafeInteger(revision) ||
      revision < 0 ||
      typeof b.mutation !== "string" ||
      (form !== null &&
        (!form ||
          typeof form !== "object" ||
          Array.isArray(form) ||
          JSON.stringify(form).length > 125000 ||
          JSON.stringify(form).includes("file://") ||
          form.projectId !== id ||
          !Array.isArray(form.project?.layers) ||
          form.project.layers.length > 24 ||
          !(form.project.width > 0 && form.project.height > 0)))
    )
      return jsonError(400, "Projet invalide.");
    const record = {
      revision: revision + 1,
      form,
      mutation: b.mutation,
      updated_at: new Date().toISOString(),
    };
    const result = await (
      revision
        ? projects()
            .update(record)
            .eq("seller_id", seller)
            .eq("id", id)
            .eq("revision", revision)
        : projects().insert({ ...record, seller_id: seller, id })
    )
      .select("revision,mutation")
      .maybeSingle();
    if (result.error && result.error.code !== "23505") throw result.error;
    const row = result.data ?? (await current());
    return jsonOk({ row, conflict: row?.mutation !== b.mutation });
  } catch (e) {
    return handleApiError(e);
  }
}
