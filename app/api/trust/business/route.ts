import {
  requireActivePermission,
  requireUser,
  createServiceClient,
  assertDbOk,
} from "@/app/lib/supabaseServer";
import {
  handleApiError,
  HttpError,
  jsonOk,
  jsonError,
  readJsonBody,
} from "@/app/lib/http";
import {
  signedUrlFor,
  STORAGE_BUCKETS,
  uploadFile,
  STORAGE_SCOPES,
} from "@/app/lib/storage";
import { matchesDeclaredImageType } from "@/app/lib/storage/imageSignature";
import { documentSignature } from "@/app/lib/trust/evidence";
import { businessDocuments } from "@/app/lib/trust/settings";
import { uuidPattern } from "@/app/lib/trust/legal";
import { createHash } from "node:crypto";
import sharp from "sharp";
export const dynamic = "force-dynamic";
async function access(req: Request) {
  if (process.env.TRUST_BUSINESS_KYC !== "enabled")
    throw new HttpError(
      503,
      "Vérification indisponible. Contactez l’assistance.",
    );
  const admin = new URL(req.url).searchParams.get("review") === "1";
  const user = admin
    ? await requireActivePermission(req, "trust.kyc")
    : await requireUser(req);
  const db = createServiceClient();
  if (admin) return { db, user, admin, shop: null };
  const s = await db
    .from("seller_profiles")
    .select("id")
    .eq("user_id", user.id)
    .eq("is_banned", false)
    .maybeSingle();
  assertDbOk(s.error, "boutique");
  if (!s.data) throw new HttpError(403, "Boutique introuvable.");
  return { db, user, admin, shop: String(s.data.id) };
}
export async function GET(req: Request) {
  try {
    const { user, db, admin, shop } = await access(req);
    const offset = Number(new URL(req.url).searchParams.get("offset") || 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000)
      return jsonError(400, "Page incorrecte.");
    let query = db
      .from("trust_business_files")
      .select(
        "id,member,kind,reason,status,expires_at,created_at,seller_profiles!inner(shop_name,user_id),seller_delivery_drivers(full_name)",
      );
    if (admin)
      query = query
        .in("status", ["pending", "appealed"])
        .neq("author", user.id)
        .neq("seller_profiles.user_id", user.id);
    else query = query.eq("seller", shop);
    const [list, members] = await Promise.all([
      query
        .order("created_at", { ascending: admin })
        .order("id")
        .range(offset, offset + 20),
      shop
        ? db
            .from("seller_delivery_drivers")
            .select("id,full_name")
            .eq("seller_id", shop)
            .eq("status", "active")
            .order("full_name")
        : null,
    ]);
    assertDbOk(list.error, "justificatifs");
    if (members) assertDbOk(members.error, "équipe");
    return jsonOk({
      items: list.data
        ?.slice(0, 20)
        .map(({ seller_profiles, seller_delivery_drivers, ...row }) => ({
          ...row,
          shop: [seller_profiles].flat()[0]?.shop_name,
          name: [seller_delivery_drivers].flat()[0]?.full_name,
        })),
      members: members?.data ?? [],
      more: (list.data?.length ?? 0) > 20,
    });
  } catch (e) {
    return handleApiError(e);
  }
}
export async function POST(req: Request) {
  try {
    const { db, user, admin, shop } = await access(req);
    let action: string, input: Record<string, unknown>;
    if (
      !admin &&
      shop &&
      req.headers.get("content-type")?.includes("multipart/form-data")
    ) {
      const size = Number(req.headers.get("content-length"));
      if (!size || size > 4300000)
        return jsonError(413, "Fichier limité à 4 Mo.");
      const form = await req.formData(),
        kind = String(form.get("kind")),
        member = String(form.get("member") || "") || null,
        file = form.get("file");
      if (
        !Object.hasOwn(businessDocuments, kind) ||
        !(file instanceof File) ||
        file.size > 4194304 ||
        !file.size
      )
        return jsonError(400, "Type ou pièce invalide.");
      if (member) {
        if (!uuidPattern.test(member))
          return jsonError(400, "Membre incorrect.");
        const team = await db
          .from("seller_delivery_drivers")
          .select("id")
          .eq("id", member)
          .eq("seller_id", shop)
          .eq("status", "active")
          .maybeSingle();
        if (!team.data) return jsonError(403, "Membre indisponible.");
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const valid =
        file.type === "application/pdf"
          ? documentSignature(bytes, file.type)
          : ["image/jpeg", "image/png", "image/webp"].includes(file.type) &&
            matchesDeclaredImageType(bytes, file.type) &&
            (await sharp(bytes, {
              limitInputPixels: 16000000,
              failOn: "warning",
            })
              .resize(1, 1)
              .toBuffer()
              .then(
                () => true,
                () => false,
              ));
      if (!valid)
        return jsonError(
          400,
          "Pièce illisible. Utilisez un PDF simple ou une image.",
        );
      let q = db
        .from("trust_business_files")
        .select("id")
        .eq("seller", shop)
        .eq("kind", kind)
        .in("status", ["pending", "appealed"]);
      q = member ? q.eq("member", member) : q.is("member", null);
      const prev = await q.limit(1);
      if (prev.error || prev.data?.length)
        return jsonError(409, "Vérification en cours.");
      const stored = await uploadFile({
        scope: STORAGE_SCOPES.SELLER_DOCUMENT,
        resourceId: shop,
        body: bytes,
        sizeBytes: file.size,
        mimeType: file.type,
      });
      action = "deposit";
      input = {
        kind,
        member,
        key: stored.objectKey,
        hash: createHash("sha256").update(bytes).digest("hex"),
      };
    } else {
      const body = await readJsonBody(req);
      action = String(body.action);
      if (
        !(
          admin ? ["view", "approved", "rejected", "additional"] : ["appeal"]
        ).includes(action) ||
        !uuidPattern.test(String(body.id))
      )
        return jsonError(403, "Action refusée.");
      input = {
        id: body.id,
        reason: body.reason,
        expires: body.expires || null,
      };
    }
    const result = await db.rpc("trust_business", {
      p_actor: user.id,
      p_step: action,
      p_input: input,
    });
    if (result.error)
      return jsonError(
        409,
        "Vérifiez le motif, la date de validité et l’indépendance du contrôle.",
      );
    if (action === "view") {
      const signed = await signedUrlFor({
        bucket: STORAGE_BUCKETS.PRIVATE,
        objectKey: result.data.key,
        ttlSeconds: 60,
      });
      return Response.json(
        { ok: true, data: { url: signed.url } },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }
    return jsonOk({ recorded: true });
  } catch (e) {
    return handleApiError(e);
  }
}
