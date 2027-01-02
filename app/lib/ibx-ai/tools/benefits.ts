import type { IbxTool } from "./types";
import { canPrepare } from "./campaigns";
import {
  result,
  opportunities,
  products,
  integer,
  estimate,
  defaultTiles,
} from "../../benefits";
import {loadSalesCommissionPolicy,salesCommissionRate} from "../../salesCommission";
import { check } from "../../appearance/validation";
import { assertCapability } from "../permissions/permissionsService";
import { HttpError } from "../../http";

export const benefitsTool: IbxTool = {
  name: "benefits.prepare",
  kind: "read",
  label: "Préparer une offre commerciale",
  description:
    "Simulation seule. kind = coupon ou coins pour un vendeur (category, discount %, cap FCFA, sales et budget fournis par le vendeur), affiliate pour un affilié, cards pour les mini-cartes administratives. Aucun versement. Ne jamais inventer les paramètres manquants.",
  fields: {
    kind: "string",
    category: "string",
    discount: "number",
    cap: "number",
    sales: "number",
    budget: "number",
    activity: "string",
  },
  async run(ctx, v) {
    const db = ctx.supabase;
    if (v.kind === "cards") {
      if (!ctx.canManageCampaigns || !(await canPrepare(db, ctx.userId)))
        throw new HttpError(403, "Droit de gestion requis.");
      const chosen = defaultTiles.find((t) => t.kind === v.activity);
      const cards = chosen
        ? [chosen, ...defaultTiles.filter((x) => x !== chosen)]
        : defaultTiles;
      return {
        text:
          "Proposition de rangée à confirmer dans Campaign Studio · " +
          cards.map((x) => x.title + " (" + x.motion + ")").join(" → "),
        payload: { cards: cards.map((x, rank) => ({ ...x, rank })) },
      };
    }
    if (v.kind === "affiliate") {
      const m = result(
        await db
          .from("ibx_aff_members")
          .select("state,terms")
          .eq("uid", ctx.userId)
          .single(),
      );
      const r = result(await db.from("ibx_aff_rules").select("*").single());
      if (m.state !== "active" || m.terms !== r.terms || !r.enabled)
        throw new HttpError(403, "Affiliation active requise.");
      const commissionPolicy=await loadSalesCommissionPolicy(db);
      const list = (
        await opportunities(
          db,
          r,
          ctx.sellerId ? [ctx.sellerId] : [],
          category=>salesCommissionRate(commissionPolicy,category),
        )
      )
        .sort((a, b) => b.potential - a.potential)
        .slice(0, 6);
      return {
        text:
          list
            .map(
              (x) =>
                "Découvrez " +
                x.title +
                " sur IBXpress · " +
                x.price +
                " FCFA. Lien affilié à copier dans votre espace. Gain potentiel " +
                x.potential +
                " FCFA." + (r.preproduction ? " Commission de préproduction, non retirable ; le prix payé après remises et retours détermine le montant final." : ""),
            )
            .join("\n") || "Aucune offre éligible.",
        payload: { products: list },
      };
    }
    if (!ctx.sellerId || !["coins", "coupon"].includes(String(v.kind)))
      throw new HttpError(403, "Réservé aux vendeurs.");
    assertCapability(ctx.permissions, "read_seller_data", "read");
    const discount = integer(v.discount, "Remise", 1, 100),
      cap = integer(v.cap, "Plafond", 1),
      sales = integer(v.sales, "Ventes", 1, 1000000);
    const choices = (await products(db, ctx.sellerId))
      .filter((p) => !v.category || p.category === v.category)
      .slice(0, 8);
    check(choices.length, "Aucun produit dans cette catégorie.");
    const x = {
      product_ids: choices.map((p) => p.id),
      discount,
      cap,
      budget: v.kind === "coins" ? integer(v.budget, "Budget", 1) : cap * sales,
      max_uses: sales,
    };
    const preview = estimate(x, choices,await loadSalesCommissionPolicy(db));
    return {
      text:
        "Simulation sans activation · " +
        (v.kind === "coins" ? "IBX Coins" : "Coupon") +
        " · jusqu’à " +
        discount +
        " % sur notre sélection, plafond de " +
        cap +
        " FCFA par vente. Budget maximal " +
        Math.min(x.budget, sales * cap) +
        " FCFA.\n" +
        preview.rows
          .map(
            (p) =>
              p.name +
              " · " +
              p.price +
              " FCFA · net estimé " +
              p.net +
              " FCFA",
          )
          .join("\n") +
        "\nÀ confirmer dans Coupons et promotions.",
      payload: { proposal: x },
    };
  },
};
