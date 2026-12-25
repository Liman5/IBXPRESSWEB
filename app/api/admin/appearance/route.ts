import { archived, readArchive } from "../../../lib/appearance/archive";
import sharp from "sharp";
import { hashPayload } from "../../../lib/ibx-ai/hashing";
import {
  draftTool,
  decodeProposal,
} from "../../../lib/ibx-ai/tools/campaignApproval";
import { audioUpload } from "../../../lib/appearance/audio";
import { mediaIds } from "../../../lib/appearance/score";
import { faults } from "../../../lib/appearance/checks";
import { headObject } from "../../../lib/storage/r2Client";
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
import type { CatalogCandidate, PickerResult } from "../../../lib/appearance/picker";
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
    const { db, actor } = await access(req);
    const params = new URL(req.url).searchParams;
    if (params.has("archive")) {
      const source = await readArchive(params.get("archive") || "");
      const image = await sharp(Buffer.from(await source.arrayBuffer()), {
        limitInputPixels: 16000000,
      })
        .resize({ width: 540, height: 650, fit: "inside" })
        .webp()
        .toBuffer();
      return new Response(new Uint8Array(image), {
        headers: {
          "Content-Type": "image/webp",
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    if (params.has("proposal")) {
      const id = params.get("proposal");
      check(uuid(id));
      const { data } = await db
        .from("ibx_ai_actions")
        .select("payload,payload_hash,status,expires_at,result")
        .eq("user_id", actor)
        .eq("id", id)
        .eq("tool", draftTool)
        .maybeSingle();
      if (data?.status === "executed" && uuid(data.result?.campaignId)) {
        return jsonOk(
          unpack(
            read(
              await db
                .from("ibx_campaigns")
                .select("*")
                .eq("id", data.result.campaignId)
                .single(),
            ),
          ),
        );
      }
      check(
        data?.status === "prepared" &&
          Date.parse(data.expires_at) > Date.now() &&
          hashPayload(data.payload) === data.payload_hash,
        "Proposition indisponible ou expirée.",
      );
      return jsonOk(decodeProposal(data.payload));
    }
    // Search the public catalogue and recover selected labels independently of the search.
    // Extra details are admin-only, bounded and read-only.
    if (params.get("picker") === "1") {
      const selection=(key:string)=>{
        const ids=(params.get(key)||"").split(",").filter(Boolean);
        check(ids.length<=40&&ids.every(uuid)&&new Set(ids).size===ids.length,"Sélection invalide.");
        return ids;
      };
      const ids=selection("ids"), sellers=selection("sellers");
      const term=(params.get("q")||"").trim().replace(/[%_*]/g,"").slice(0,60);
      const columns="id,name,image,price,category,seller_id,public_stock,discount,deadline,begins,sold";
      const items=read(await db.from("ibx_offers").select(columns).ilike("name","%"+term+"%").order("name").limit(30)) as CatalogCandidate[];
      const selected=ids.length ? read(await db.from("ibx_offers").select(columns).in("id",ids)) as CatalogCandidate[] : [];
      const missing=ids.filter(id=>!selected.some(p=>p.id===id));
      const inactive=missing.length ? read(await db.from("products").select("id,name").in("id",missing)) : [];
      const productNames=Object.fromEntries([...items,...selected,...inactive].map(p=>[p.id,p.name]));
      const shopIds=[...new Set([...sellers,...items.map(p=>p.seller_id),...selected.map(p=>p.seller_id)])];
      const shops=shopIds.length ? read(await db.from("seller_profiles").select("id,shop_name").in("id",shopIds)) : [];
      const sellerNames=Object.fromEntries(shops.map(p=>[p.id,p.shop_name||"Boutique sans nom"]));
      return jsonOk({items,selected,productNames,sellerNames} satisfies PickerResult);
    }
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
        .select(
          "id,name,url,kind,bytes,width,height,previous_id,archive_id,created_at",
        )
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
      archives: archived,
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
      const archive_id = form.get("archive"),
        previous_id = form.get("previous");
      check(!previous_id || uuid(previous_id), "Version précédente invalide.");
      check(
        !archive_id ||
          (form.get("confirm") === "copy" && form.get("kind") !== "audio"),
        "Confirmez la copie.",
      );
      const file = archive_id
          ? await readArchive(String(archive_id))
          : form.get("file"),
        kind = form.get("kind");
      check(
        file instanceof File &&
          typeof kind === "string" &&
          ["launch", "popup", "festive", "widget", "shared", "audio"].includes(
            kind,
          ),
      );
      const { data, width, height, mime, ext } =
        kind === "audio"
          ? await audioUpload(file)
          : { ...(await compress(file)), mime: "image/webp", ext: "webp" };
      const object_key =
        "campaigns/" +
        (kind === "popup" ? "popups" : kind === "widget" ? "widgets" : kind) +
        "/" +
        randomUUID() +
        "." +
        ext;
      const url = publicUrlFor(bucket, object_key);
      if (!url?.startsWith("https://"))
        throw new HttpError(503, "Domaine public HTTPS de R2 manquant.");
      await putObject({
        bucket,
        objectKey: object_key,
        body: data,
        mimeType: mime,
        exclusive: true,
      });
      const result = await db
        .from("ibx_assets")
        .insert({
          kind,
          actor,
          name: file.name.slice(0, 120),
          previous_id,
          archive_id,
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
      check(body.confirm === true, "Confirmez la mise en pause.");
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
    check(!d.published || body.confirm === true, "Confirmez la publication.");
    const refs = [
      ...new Set([d.image, d.art, ...mediaIds(d.studio)].filter(Boolean)),
    ];
    if (refs.length) {
      const tracks = [
        d.studio?.music.src,
        ...(d.studio?.scenes.map((f) => f.cue.src) ?? []),
      ];
      const photos = [
        d.image,
        d.art,
        ...(d.studio?.layers.map((l) => l.src) ?? []),
        ...(d.studio?.scenes.map((f) => f.image) ?? []),
      ];
      const rows = read(
        await db
          .from("ibx_assets")
          .select("id,kind,object_key,bytes,url")
          .in("id", refs),
      );
      check(
        rows.length === refs.length &&
          rows.every((r) =>
            r.kind === "audio"
              ? !photos.includes(r.id)
              : !tracks.includes(r.id),
          ),
        "image • Ressource absente ou type incompatible. Vérifiez la bibliothèque.",
      );
      if (d.enabled)
        for (const r of rows) {
          const publicUrl = publicUrlFor(bucket, r.object_key);
          check(
            publicUrl?.startsWith("https://") && publicUrl === r.url,
            "image • Domaine de diffusion invalide.",
          );
          const response = await fetch(r.url, {
            method: "HEAD",
            redirect: "error",
            cache: "no-store",
            signal: AbortSignal.timeout(5000),
          }).catch(() => null);
          check(
            response?.ok &&
              response.headers
                .get("content-type")
                ?.startsWith(r.kind === "audio" ? "audio/" : "image/"),
            "image • Le média est inaccessible aux clients.",
          );
          const meta = await headObject({
            bucket,
            objectKey: r.object_key,
          }).catch(() => null);
          check(
            meta?.sizeBytes === r.bytes,
            "image • Ressource R2 inaccessible. Remplacez le fichier.",
          );
        }
    }
    if (d.enabled) {
      const others = read(
        await db
          .from("ibx_campaigns")
          .select("*")
          .eq("kind", d.kind)
          .eq("enabled", true),
      ).map(unpack);
      const err = faults({ ...d, id: body.id as string }, others, true)[0];
      if (err) check(false, err.field + " • " + err.message);
      if (
        d.kind === "popup" ||
        d.kind === "widget" ||
        d.studio?.layers.some((l) => l.kind === "product")
      ) {
        const rows = await selectOffers(db, d);
        check(
          rows.length > 0 &&
            (d.mode !== "manual" ||
              d.ids
                .slice(0, d.limit)
                .every((id) => rows.some((p) => p.id === id))),
          "ids • Articles indisponibles. Revoyez la sélection et les critères.",
        );
        check(
          !d.starts ||
            rows.every((p) => !p.expires || p.expires > Date.parse(d.starts)),
          "starts • Promotion expirée avant le lancement.",
        );
      }
    }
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
            .in("published", body.confirm === true ? [true, false] : [false])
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
    const params = new URL(req.url).searchParams;
    check(params.get("confirm") === "delete", "Confirmez la suppression.");
    const id = params.get("id");
    check(uuid(id));
    const row = read(
      await db.from("ibx_assets").delete().eq("id", id).select("*").single(),
    );
    if (
      !/^campaigns\/(launch|popups|festive|widgets|shared|audio)\/[a-f0-9-]+\.(webp|wav|mp3)$/.test(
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
