import { randomUUID } from "node:crypto";
import {
  createServiceClient,
  requireActivePermission,
} from "../../../lib/supabaseServer";
import {
  handleApiError,
  jsonOk,
  readJsonBody,
  HttpError,
} from "../../../lib/http";
import { publicUrlFor } from "../../../lib/storage/service";
import { putObject, deleteObjectFile } from "../../../lib/storage/r2Client";
import { STORAGE_BUCKETS } from "../../../lib/storage/config";
import {
  parse,
  pack,
  unpack,
  check,
  uuid,
} from "../../../lib/appearance/validation";
import { read, selectOffers } from "../../../lib/appearance/service";
import { sections } from "../../../lib/appearance/model";
import { compress } from "../../../lib/appearance/media";

export const dynamic = "force-dynamic";
const bucket = STORAGE_BUCKETS.PUBLIC;
async function access(req: Request) {
  const actor = (await requireActivePermission(req, "platform.manage")).id;
  return { db: createServiceClient(), actor };
}
export async function GET(req: Request) {
  try {
    const { db } = await access(req);
    const params = new URL(req.url).searchParams;
    if (params.has("q")) {
      const term = (params.get("q") || "")
        .trim()
        .replace(/[%_*]/g, "")
        .slice(0, 60);
      const rows = read(
        await db
          .from("ibx_offers")
          .select("id,name,image,price,category,seller_id")
          .ilike("name", "%" + term + "%")
          .order("name")
          .limit(30),
      );
      return jsonOk(rows);
    }
    const [cs, assets, history] = await Promise.all([
      db
        .from("ibx_campaigns")
        .select("*")
        .order("priority", { ascending: false })
        .order("id"),
      db
        .from("ibx_assets")
        .select("id,name,url,kind,bytes,width,height")
        .order("created_at", { ascending: false }),
      db
        .from("ibx_campaign_log")
        .select("campaign_id,revision,actor,created_at,snapshot")
        .order("created_at", { ascending: false })
        .limit(100),
    ]);
    return jsonOk({
      campaigns: read(cs).map(unpack),
      assets: read(assets),
      history: read(history),
    });
  } catch (e) {
    return handleApiError(e);
  }
}
export async function POST(req: Request) {
  try {
    const { db, actor } = await access(req);
    if (req.headers.get("content-type")?.startsWith("multipart/form-data")) {
      check(Number(req.headers.get("content-length")) <= 4200000);
      const form = await req.formData();
      const file = form.get("file"),
        kind = form.get("kind");
      check(
        file instanceof File &&
          typeof kind === "string" &&
          ["launch", "popup", "festive", "widget", "shared"].includes(kind),
      );
      const { data, width, height } = await compress(file);
      const object_key =
        "campaigns/" +
        (kind === "popup" ? "popups" : kind === "widget" ? "widgets" : kind) +
        "/" +
        randomUUID() +
        ".webp";
      const url = publicUrlFor(bucket, object_key);
      if (!url?.startsWith("https://"))
        throw new HttpError(503, "Domaine public HTTPS de R2 manquant.");
      await putObject({
        bucket,
        objectKey: object_key,
        body: data,
        mimeType: "image/webp",
        exclusive: true,
      });
      const result = await db
        .from("ibx_assets")
        .insert({
          kind,
          actor,
          name: file.name.slice(0, 120),
          object_key,
          url,
          width,
          height,
          bytes: data.length,
        })
        .select("id")
        .single();
      if (result.error) {
        await deleteObjectFile({ bucket, objectKey: object_key });
        throw new HttpError(503, "Indexation impossible.");
      }
      return jsonOk(result.data);
    }
    const body = await readJsonBody(req);
    if (body.pauseAll !== undefined) {
      check(
        typeof body.pauseAll === "string" &&
          Object.hasOwn(sections, body.pauseAll),
      );
      const paused = read(
        await db
          .from("ibx_campaigns")
          .update({ enabled: false, actor })
          .eq("kind", body.pauseAll)
          .eq("enabled", true)
          .select("id,revision"),
      );
      return jsonOk(paused);
    }
    const d = parse(body.campaign);
    if (body.preview) return jsonOk(await selectOffers(db, d));
    const fields = pack(d, actor);
    const table = db.from("ibx_campaigns");
    if (body.id != null)
      check(uuid(body.id) && Number.isInteger(body.revision));
    const result = await (
      body.id
        ? table
            .update(fields)
            .eq("id", body.id)
            .eq("kind", d.kind)
            .eq("revision", body.revision)
        : table.insert(fields)
    )
      .select("*")
      .maybeSingle();
    if (!result.error && !result.data)
      throw new HttpError(
        409,
        "Version modifiée ailleurs. Rechargez la campagne.",
      );
    return jsonOk(unpack(read(result)));
  } catch (e) {
    return handleApiError(e);
  }
}
export async function DELETE(req: Request) {
  try {
    const { db } = await access(req);
    const id = new URL(req.url).searchParams.get("id");
    check(uuid(id));
    const row = read(
      await db.from("ibx_assets").delete().eq("id", id).select("*").single(),
    );
    if (
      !/^campaigns\/(launch|popups|festive|widgets|shared)\/[a-f0-9-]+\.webp$/.test(
        row.object_key,
      ) ||
      !(await deleteObjectFile({ bucket, objectKey: row.object_key }))
    ) {
      read(await db.from("ibx_assets").insert(row).select("id"));
      throw new HttpError(503, "Suppression R2 impossible. Réessayez.");
    }
    return jsonOk({ deleted: true });
  } catch (e) {
    return handleApiError(e);
  }
}
