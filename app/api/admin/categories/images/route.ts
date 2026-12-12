import { handleApiError, jsonError, jsonOk } from "../../../../lib/http";
import {
  requireAdmin,
  createServiceClient,
} from "../../../../lib/supabaseServer";
import { writeAudit } from "../../../../lib/admin/adminService";
import {
  attachIcon,
  categoryBase,
  imageFolder,
  publishIcon,
  verifyIcon,
} from "../../../../lib/marketplace/categoryStorage";
import {
  listObjects,
  putObject,
  deleteObjectFile,
} from "../../../../lib/storage/r2Client";
import { AI_TASKS, AI_SURFACES } from "../../../../lib/ai/constants";
import { runAiTask } from "../../../../lib/ai/facade";
import {
  loadAiPrices,
  loadAiSettings,
} from "../../../../lib/ai/settingsService";
import { routeAiTask } from "../../../../lib/ai/router";
import { listProviderAvailability } from "../../../../lib/ai/providers/registry";
import { findPrice } from "../../../../lib/ai/pricing";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

async function quote(db: ReturnType<typeof createServiceClient>) {
  const { settings } = await loadAiSettings(db);
  const decision = routeAiTask({
    task: AI_TASKS.IMAGE_GENERATE,
    settings,
    availability: listProviderAvailability(),
  });
  if (
    !decision.ok ||
    !decision.provider ||
    !decision.model ||
    (decision.provider !== "gemini" &&
      !(
        decision.provider === "openai" &&
        decision.model.startsWith("gpt-image-")
      ))
  )
    return null;
  const { prices } = await loadAiPrices(db);
  const price = findPrice(prices, decision.provider, decision.model);
  if (!price?.isActive || !price.perImageUsd || price.perImageUsd <= 0)
    return null;
  return {
    provider: decision.provider,
    model: decision.model,
    usd: price.perImageUsd,
  };
}

export async function GET(request: Request) {
  try {
    await requireAdmin(request);
    const files = await listObjects({
      bucket: "public",
      prefix: "categories/",
      maxKeys: 10000,
    });
    const base = categoryBase();
    return jsonOk({
      quote: await quote(createServiceClient()).catch(() => null),
      files: files
        .filter((f) => f.key.endsWith(".webp"))
        .map((f) => ({ ...f, url: base + f.key })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAdmin(request);
    const db = createServiceClient();
    if (Number(request.headers.get("content-length")) > 4400000)
      return jsonError(413, "Fichier trop volumineux.");
    const form = await request.formData();
    const id = String(form.get("id"));
    const type = form.get("type");
    if (!["category", "subcategory"].includes(String(type)))
      return jsonError(400, "Type invalide.");
    const table = type === "category" ? "categories" : "subcategories";
    const { data: row, error } = await db
      .from(table)
      .select("*")
      .eq("id", id)
      .single();
    if (error || !row) return jsonError(404, "Catégorie introuvable.");
    const folder = imageFolder(
      row.category_id ?? id,
      row.category_id ? id : undefined,
    );
    const previous = row.image_url ?? "";
    if (form.get("previous") !== previous)
      return jsonError(409, "Image modifiée. Actualisez.");
    const audit = (action: string, url: string) =>
      writeAudit(db, {
        actorId: user.id,
        actorEmail: user.email,
        action: "other",
        metadata: { event: action, table, id, previous, url },
      });
    const file = form.get("file");
    let url = String(form.get("url") ?? "");
    if (form.get("generate") === "yes") {
      const cost = await quote(db);
      if (!cost || form.get("approval") !== JSON.stringify(cost))
        return jsonError(409, "Tarif non confirmé ou modifié.");
      if (previous && form.get("replace") !== "yes")
        return jsonError(409, "Visuel existant protégé.");
      const lock = { bucket: "public", objectKey: folder + "generating.lock" };
      await putObject({
        ...lock,
        body: new Uint8Array([1]),
        mimeType: "application/octet-stream",
        exclusive: true,
      });
      try {
        const versions = await listObjects({
          bucket: "public",
          prefix: folder,
          maxKeys: 10000,
        });
        const keys = versions
          .filter((v) => v.key.endsWith(".webp"))
          .map((v) => v.key)
          .sort();
        if (form.get("versions") !== JSON.stringify(keys))
          return jsonError(
            409,
            "Versions modifiées. Vérifiez la galerie avant de régénérer.",
          );
        const parent = row.category_id
          ? (
              await db
                .from("categories")
                .select("name")
                .eq("id", row.category_id)
                .single()
            ).data?.name
          : "";
        const result = await runAiTask({
          task: AI_TASKS.IMAGE_GENERATE,
          supabase: db,
          userId: user.id,
          surface: AI_SURFACES.ADMIN,
          system: "Illustration produit sur fond transparent.",
          timeoutMs: 150000,
          categoryQuote: cost,
          text:
            "Single photorealistic studio product render representing " +
            (parent || "") +
            " / " +
            row.name +
            ". Square, centered 80%, transparent background, soft light, no text, logos, frame or circle.",
        });
        if (!result.image)
          return jsonError(422, result.reason || "Génération impossible.");
        const icon = await publishIcon(
          folder,
          Buffer.from(result.image.dataBase64, "base64"),
          "generated",
        );
        await audit("category.image.preview", icon.url);
        return jsonOk(icon);
      } finally {
        await deleteObjectFile(lock);
      }
    }
    if (file instanceof File) {
      if (!file.size || file.size > 4194304)
        return jsonError(400, "Image de 4 Mo maximum.");
      url = (
        await publishIcon(
          folder,
          Buffer.from(await file.arrayBuffer()),
          "manual",
        )
      ).url;
    } else {
      const prefix = categoryBase() + folder;
      if (
        !url.startsWith(prefix) ||
        !/^(manual|generated)-[a-f0-9]{24}\.webp$/.test(
          url.slice(prefix.length),
        )
      )
        return jsonError(400, "Version invalide.");
      await verifyIcon(url);
    }
    if (!(await attachIcon(db, table, id, row.image_url, url)))
      return jsonError(409, "Actualisez avant de réessayer.");
    await audit("category.image.update", url);
    return jsonOk({ url });
  } catch (error) {
    return handleApiError(error);
  }
}
