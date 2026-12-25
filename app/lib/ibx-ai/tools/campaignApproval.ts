import type { SessionContext } from "./types";
import { canPrepare } from "./campaigns";
import { HttpError } from "../../http";
import { parse, pack, check } from "../../appearance/validation";
import { read, selectOffers } from "../../appearance/service";
import { mediaIds } from "../../appearance/score";
import { assertCapability } from "../permissions/permissionsService";
export const draftTool = "campaigns.saveDraft";
export async function guardCampaign(ctx: SessionContext) {
  if (
    !ctx.access.hasAccess ||
    !ctx.canManageCampaigns ||
    !(await canPrepare(ctx.supabase, ctx.userId))
  )
    throw new HttpError(403, "Droits de gestion des campagnes requis.");
  assertCapability(ctx.permissions, "search_products", "draft");
}
export function decodeProposal(payload: Record<string, unknown>) {
  check(
    typeof payload.draft === "string" && payload.draft.length <= 196608,
    "Proposition invalide.",
  );
  const draft = parse(JSON.parse(payload.draft));
  check(
    !draft.enabled && !draft.published,
    "Seuls les brouillons sont autorisés.",
  );
  return draft;
}
export async function saveProposal(
  ctx: SessionContext,
  payload: Record<string, unknown>,
) {
  await guardCampaign(ctx);
  const d = decodeProposal(payload);
  const refs = [
    ...new Set([d.image, d.art, ...mediaIds(d.studio)].filter(Boolean)),
  ];
  if (refs.length) {
    const assets = read(
      await ctx.supabase.from("ibx_assets").select("id,kind").in("id", refs),
    );
    const tracks = [
      d.studio?.music.src,
      ...(d.studio?.scenes.map((x) => x.cue.src) ?? []),
    ];
    check(
      assets.length === refs.length &&
        assets.every((a) => (a.kind === "audio") === tracks.includes(a.id)),
      "Vérifiez les médias dans le studio.",
    );
  }
  if (d.mode === "manual") {
    const offers = await selectOffers(ctx.supabase, d);
    check(
      d.ids.slice(0, d.limit).every((id) => offers.some((p) => p.id === id)),
      "Une offre a changé. Vérifiez les produits dans le studio.",
    );
  }
  const row = read(
    await ctx.supabase
      .from("ibx_campaigns")
      .insert(pack(d, ctx.userId))
      .select("id,revision")
      .single(),
  );
  return {
    message:
      "Brouillon enregistré. La diffusion nécessite votre confirmation dans le studio.",
    payload: { campaignId: row.id, revision: row.revision },
  };
}
