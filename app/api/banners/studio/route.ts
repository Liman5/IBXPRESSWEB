import { exportStudioBanner } from "../../../lib/banners/studioExport";
import sharp from "sharp";
import { createHash } from "node:crypto";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import {
  handleApiError,
  HttpError,
  jsonOk,
  readJsonBody,
} from "../../../lib/http";
import {
  loadPlacements,
  loadSettings,
} from "../../../lib/banners/bannerService";
import { loadSellerIdForUser } from "../../../lib/delivery/missionService";
import { publicUrlFor, STORAGE_BUCKETS } from "../../../lib/storage";
import {
  getObjectBody,
  headObject,
  putObject,
} from "../../../lib/storage/r2Client";
import { BANNER_CTA_LABELS } from "../../../lib/banners/constants";
import { configuredTemplates, type Design } from "../../../lib/banners/studio";

import { studioReceipt } from "../../../lib/banners/studioReview";

export const runtime = "nodejs";
const bucket = STORAGE_BUCKETS.PUBLIC;
const maxBytes = 8 * 1024 * 1024;
const text = (value: unknown, max: number) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function objectKey(source: unknown) {
  if (typeof source !== "string") return null;
  try {
    const parsed = new URL(source);
    const key = decodeURIComponent(parsed.pathname.slice(1));
    return key && publicUrlFor(bucket, key) === source ? key : null;
  } catch {
    return null;
  }
}
async function loadImage(key: string) {
  const head = await headObject({ bucket, objectKey: key });
  if (!head || !head.sizeBytes || head.sizeBytes > maxBytes)
    throw new HttpError(400, "Image absente ou supérieure à 8 Mo.");
  const bytes = await getObjectBody({ bucket, objectKey: key });
  if (!bytes || bytes.length > maxBytes)
    throw new HttpError(400, "Image illisible.");
  const image = sharp(bytes, { limitInputPixels: 20_000_000, failOn: "error" });
  const metadata = await image.metadata();
  if (
    !["jpeg", "png", "webp"].includes(metadata.format ?? "") ||
    (metadata.pages ?? 1) > 1
  )
    throw new HttpError(400, "Utilisez une image fixe JPEG, PNG ou WebP.");
  return { image, metadata };
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    const body = await readJsonBody(request);
    if(new URL(request.url).pathname.replace(/\/$/,"").endsWith("/preview") && (body.mode!=="layers"||body.deferStorage!==true))throw new HttpError(400,"Aperçu local invalide.");
    const db = createServiceClient();
    const [sellerId, placements, { settings }] = await Promise.all([
      loadSellerIdForUser(db, user.id),
      loadPlacements(db, { onlyActive: true }),
      loadSettings(db),
    ]);
    if (!sellerId) throw new HttpError(403, "Un compte vendeur est requis.");
    const quota = await db.rpc("consume_rate_limit", {
      p_key: "ibx-ads-render:" + user.id,
      p_limit: 24,
      p_window_seconds: 3600,
    });
    if (quota.error)
      throw new HttpError(
        503,
        "Le contrôle du quota de rendu est indisponible.",
      );
    if (quota.data !== true)
      throw new HttpError(429, "Limite horaire de rendus atteinte.");
    const placement = placements.find(
      (item) => item.code === body.placementCode,
    );
    if (!placement) throw new HttpError(400, "Emplacement indisponible.");
    const { width, height } = placement;
    if (width < 1 || height < 1 || width * height > 8_000_000)
      throw new HttpError(400, "Format publicitaire indisponible.");
    const mode = text(body.mode, 20);
    const sourceKey = objectKey(body.uploadUrl);
    let output: Buffer;
    let renderedPrice: number | null = null;
    if (mode === "layers") {
      const raw = typeof body.png === "string" ? body.png : "";
      if (!raw || raw.length > 4000000)
        throw new HttpError(400, "Export trop lourd.");
      const png = sharp(Buffer.from(raw, "base64"), {
        limitInputPixels: 8000000,
        failOn: "error",
      });
      const meta = await png.metadata();
      if (
        meta.format !== "png" ||
        meta.width !== width ||
        meta.height !== height ||
        (meta.pages ?? 1) !== 1
      )
        throw new HttpError(409, "Adaptez le projet au format en vigueur.");
      output = await png
        .flatten({ background: "#fff" })
        .webp({ quality: 94, smartSubsample: true })
        .toBuffer();
    } else if (mode === "full") {
      if (!sourceKey?.startsWith("banners/" + user.id + "/"))
        throw new HttpError(400, "Importez un visuel depuis votre compte.");
      const { image, metadata } = await loadImage(sourceKey);
      if (
        (metadata.width ?? 0) < width / 2 ||
        (metadata.height ?? 0) < height / 2
      )
        throw new HttpError(
          400,
          "L’image est trop petite pour cet emplacement.",
        );
      output = await image
        .rotate()
        .resize(width, height, { fit: "cover", position: "centre" })
        .flatten({ background: "#ffffff" })
        .webp({ quality: 90 })
        .toBuffer();
    } else {
      const productId = text(body.productId, 36);
      const objective = text(body.objective, 12);
      const { data: products, error } = await (objective === "product" &&
      uuid.test(productId)
        ? db
            .from("products")
            .select("id,name,image_url,price")
            .eq("seller_id", sellerId)
            .eq("id", productId)
            .limit(1)
        : db
            .from("products")
            .select("id,name,image_url,price")
            .eq("seller_id", sellerId)
            .not("image_url", "is", null)
            .limit(3));
      if (error) throw new HttpError(500, "Catalogue vendeur indisponible.");
      if (objective === "product" && !products?.length)
        throw new HttpError(
          403,
          "Ce produit ne fait pas partie de votre catalogue.",
        );
      const templateId = text(body.templateId, 4);
      const template = configuredTemplates(settings.studioTemplates).find(
        (t) => t.id === templateId && t.enabled,
      );
      if (!template)
        throw new HttpError(400, "Modèle publicitaire indisponible.");
      const title = text(body.title, 85);
      if (title.length < 3) throw new HttpError(400, "Renseignez un titre.");
      const transparent = mode === "transparent";
      if (
        (transparent || mode === "replacement") &&
        !sourceKey?.startsWith("banners/" + user.id + "/")
      )
        throw new HttpError(400, "Importez votre fichier transparent.");
      const keys = (objective === "url" ? [] : (products ?? []))
        .map((p) => objectKey(p.image_url))
        .filter((key): key is string => !!key);
      if ((transparent || mode === "replacement") && sourceKey)
        keys.splice(0, 1, sourceKey);
      if (objective === "product" && !keys.length)
        throw new HttpError(
          400,
          "Importez la photo du produit dans le studio. La photo actuelle n’est pas dans le stockage public IBXpress.",
        );
      const images = await Promise.all(
        keys.slice(0, 3).map(async (key, i) => {
          const { image, metadata } = await loadImage(key);
          if (
            transparent &&
            i === 0 &&
            (!metadata.hasAlpha ||
              !["png", "webp"].includes(metadata.format ?? ""))
          )
            throw new HttpError(
              400,
              "Le fichier doit être un PNG ou un WebP avec transparence.",
            );
          const bytes = await image
            .rotate()
            .resize({
              width: 1100,
              height: 1100,
              fit: "inside",
              withoutEnlargement: true,
            })
            .png()
            .toBuffer();
          return "data:image/png;base64," + bytes.toString("base64");
        }),
      );
      const price =
        objective === "product" ? Number(products?.[0]?.price) : NaN;
      if (body.showPrice === true && Number.isFinite(price) && price > 0)
        renderedPrice = price;
      const ctaType = text(body.ctaType, 30) as keyof typeof BANNER_CTA_LABELS;
      const design: Design = {
        templateId,
        title,
        subtitle: text(body.subtitle, 130),
        offer:
          Number.isFinite(price) && price > 0
            ? price.toLocaleString("fr-FR") + " FCFA"
            : "",
        cta: BANNER_CTA_LABELS[ctaType] ?? "Découvrir",
        background: text(body.background, 7) || template.background,
        accent: text(body.accent, 7) || template.accent,
        ink: text(body.ink, 7) || template.ink,
        transparent,
        showPrice: body.showPrice === true,
        position: [0, 1, 2].includes(Number(body.position))
          ? Number(body.position)
          : 1,
      };
      output = await exportStudioBanner(design, images, width, height);
    }
    const imageKey = "banners/" + user.id + "/studio-" + createHash("sha256").update(output).digest("hex") + ".webp";
    const imageUrl = publicUrlFor(bucket, imageKey);
    if (!imageUrl) throw new HttpError(503, "Stockage public indisponible.");
    // Mobile keeps the signed render locally until the seller confirms launch.
    if(mode==="layers" && body.deferStorage===true){
      if(output.length>2900000)throw new HttpError(413,"Visuel trop lourd. Réduisez les photos.");
      return jsonOk({imageKey,imageUrl,width,height,renderedPrice,localRender:output.toString("base64"),
        receipt:studioReceipt(user.id,{...body,imageKey,renderedPrice})});
    }
    const existing=await headObject({bucket,objectKey:imageKey});
    if(!existing)await putObject({
      bucket,
      objectKey: imageKey,
      body: output,
      mimeType: "image/webp",
      exclusive: true,
    });
    return jsonOk({
      imageKey,
      imageUrl,
      width,
      height,
      renderedPrice,
      receipt: studioReceipt(user.id, { ...body, imageKey, renderedPrice }),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
