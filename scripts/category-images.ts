// node --env-file=.env.local --import tsx scripts/category-images.ts [--dir=...] [--id=...] [--apply] [--verify]
import { createClient } from "@supabase/supabase-js";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import {
  attachIcon,
  imageFolder,
  publishIcon,
  verifyIcon,
} from "../app/lib/marketplace/categoryStorage";
import { listObjects } from "../app/lib/storage/r2Client";
import { categoryBase } from "../app/lib/marketplace/categoryStorage";
import { CATEGORY_TREE } from "../app/lib/marketplace/categoryTree";
const args = process.argv.slice(2);
const option = (key: string) =>
  args.find((a) => a.startsWith("--" + key + "="))?.split("=")[1];
const apply = args.includes("--apply");
const dir = option("dir") || "dist/category-studio";
const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);
const rows = [];
for (const table of ["categories", "subcategories"]) {
  const { data, error } = await db.from(table).select("*").order("position");
  if (error) throw error;
  for (const row of data) rows.push({ ...row, table });
}
const known = new Set(
  CATEGORY_TREE.flatMap((c) => [c.id, ...c.subcategories.map((s) => s.id)]),
);
console.log(
  "total",
  rows.length,
  "missing",
  rows.filter((r) => !r.image_url).length,
  "unknown",
  rows.filter((r) => !known.has(r.id)).map((r) => r.id),
);
const queue = rows.filter(
  (r) =>
    !option("id") || r.id === option("id") || r.category_id === option("id"),
);
if (!queue.length) throw Error("Sélection vide");
// Reuse the authenticated handler in process. The token never travels to a user-supplied endpoint.
const generate = args.includes("--generate");
if (generate && apply) throw Error("Séparer génération et import.");
const endpoint = "http://localhost/api/admin/categories/images";
const headers = {
  authorization: "Bearer " + (process.env.CATEGORY_ADMIN_TOKEN ?? ""),
};
const api =
  generate && queue.some((row) => row.image_url === null)
    ? await import("../app/api/admin/categories/images/route")
    : null;
let quote: { provider: string; model: string; usd: number } | undefined;
let approved = false;
const pendingReview = new Set<string>();
if (api) {
  const response = await api.GET(new Request(endpoint, { headers }));
  const json = await response.json();
  if (!response.ok || !json.data.quote)
    throw Error(json.error || "Devis indisponible");
  const cost = json.data.quote;
  quote = cost;
  for (const file of json.data.files)
    pendingReview.add(file.key.slice(0, file.key.lastIndexOf("/") + 1));
  const count = queue.filter(
    (row) =>
      row.image_url === null &&
      !pendingReview.has(
        imageFolder(
          row.category_id ?? row.id,
          row.category_id ? row.id : undefined,
        ),
      ),
  ).length;
  const approval =
    cost.provider + "/" + cost.model + "/" + (count * cost.usd).toFixed(6);
  console.log(
    "Estimation pour",
    count,
    "aperçus, USD. Pour confirmer après accord explicite : --approve=" +
      approval,
  );
  approved = option("approve") === approval;
}
const report: Record<string, unknown>[] = [];
async function worker() {
  for (let row; (row = queue.shift());) {
    const { table, id, category_id: parent, image_url: url } = row;
    const result = {
      id,
      name: row.name,
      parent,
      status: "missing",
      url,
      size: 0,
      error: "",
      prompt: "",
    };
    report.push(result);
    try {
      if (url != null) {
        result.status = "protected";
        if (args.includes("--verify")) {
          if (
            !url.startsWith(
              categoryBase() +
                imageFolder(parent ?? id, parent ? id : undefined),
            )
          )
            throw Error("Dossier inattendu");
          const info = await verifyIcon(url);
          result.size = info.size;
          result.status = info.alpha ? "verified" : "opaque";
        }
        continue;
      }
      const folder = imageFolder(parent ?? id, parent ? id : undefined);
      const context = rows.find((r) => r.id === parent)?.name ?? "";
      result.prompt =
        "Square photorealistic studio product render, transparent alpha, centered 80%, no text or logo. " +
        context +
        " / " +
        row.name;
      if (api) {
        if (pendingReview.has(folder)) {
          result.status = "review";
          continue;
        }
        result.status = "estimate";
        if (!approved) continue;
        const form = new FormData();
        form.set("id", id);
        form.set("type", parent ? "subcategory" : "category");
        form.set("previous", "");
        form.set("generate", "yes");
        form.set("versions", "[]");
        form.set("approval", JSON.stringify(quote));
        const response = await api.POST(
          new Request(endpoint, { method: "POST", headers, body: form }),
        );
        const json = await response.json();
        if (response.status === 409) {
          result.status = "review";
          continue;
        }
        if (!response.ok) throw Error(json.error);
        result.url = json.data.url;
        result.size = json.data.size;
        result.status = "preview";
        continue;
      }
      let input: Buffer;
      try {
        input = await readFile(dir + "/" + id + ".webp");
      } catch (e: any) {
        if (e.code === "ENOENT") continue;
        throw e;
      }
      result.status = "ready";
      if (!apply) continue;
      const icon = await publishIcon(
        folder,
        input,
        args.includes("--manual") ? "manual" : "generated",
      );
      result.url = icon.url;
      result.size = icon.size;
      if (!(await attachIcon(db, table, id, null, icon.url)))
        throw Error("Concurrent change");
      result.status = icon.created ? "uploaded" : "resumed";
    } catch (e: any) {
      result.status = "error";
      result.error = e.message;
      console.error(id, e.message);
    }
  }
}
await Promise.all(Array.from({ length: generate ? 1 : 4 }, worker));
await mkdir(dir, { recursive: true });
if (args.includes("--versions")) {
  const files = await listObjects({
    bucket: "public",
    prefix: "categories/",
    maxKeys: 10000,
  });
  const live = new Set(rows.map((r) => r.image_url));
  for (const r of report) if (r.url) live.add(r.url);
  const versions = files.filter((f) => !live.has(categoryBase() + f.key));
  await writeFile(
    dir + "/versions-" + Date.now() + ".json",
    JSON.stringify(versions, null, 2),
  );
  console.log("Unlinked versions (review only)", versions.length);
}
await writeFile(
  dir + "/report-" + Date.now() + ".json",
  JSON.stringify(report, null, 2),
);
for (const status of new Set(report.map((r) => r.status)))
  console.log(status, report.filter((r) => r.status === status).length);
console.log(
  "bytes",
  report.reduce((n, r) => n + Number(r.size), 0),
);
if (report.some((r) => r.status === "error")) process.exitCode = 1;
