import {personalize} from "../../lib/smart/service";
import {opportunities} from "../../lib/benefits";
import { SHOP_CATEGORY_OPTIONS } from "../../lib/products/categories";
import { createHash } from "node:crypto";
import {
  createServiceClient,
  requireUser,
  requireActivePermission,
} from "../../lib/supabaseServer";
import {
  handleApiError,
  HttpError,
  jsonOk,
  readJsonBody,
} from "../../lib/http";
import { check, uuid } from "../../lib/appearance/validation";
import { clientIpFromRequest } from "../../lib/live/rateLimit";
import { loadSalesCommissionPolicy,salesCommissionRate } from "../../lib/salesCommission";
import { quote, affiliateReferenceRate, type Listing, type AffiliateRules } from "../../lib/affiliate";
export const dynamic = "force-dynamic";
const problem = "Le programme est indisponible. Vérifiez les migrations 198 et 207.";
function read<T>(x: { data: T; error: unknown }): T {
  if (x.error) throw new HttpError(503, problem);
  return x.data;
}
export async function GET(req: Request) {
  try {
    const p = new URL(req.url).searchParams,
      admin = p.has("admin"),
      product = p.get("product");
    const uid = (
      await (admin
        ? requireActivePermission(req, "partners.manage")
        : requireUser(req))
    ).id;
    const db = createServiceClient();
    const days = Number(p.get("days") || 30);
    check(
      [7, 30, 90, 365].includes(days) && (!product || uuid(product)),
      "Période ou produit invalide.",
    );
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const commissionPolicy=await loadSalesCommissionPolicy(db);
    const realRate=salesCommissionRate(commissionPolicy);
    const rules = read(
      await db.from("ibx_aff_rules").select("*").single(),
    ) as AffiliateRules;
    rules.usesCommissionPolicy=true;
    const preproduction = rules.preproduction === true;
    const rate = affiliateReferenceRate(rules, realRate);
    // Separate read-only picker: same permissions as changing the rules.
    // Use product UUIDs and the exact stored category values, never display labels.
    if (p.has("catalog")) {
      check(admin, "Accès réservé à l’administration.");
      await requireActivePermission(req, "platform.manage");
      const search = (p.get("search") || "").trim().slice(0, 80);
      const category = p.get("category") || "";
      const page = Number(p.get("page") || 0);
      check(Number.isInteger(page) && page >= 0 && page <= 10000 && category.length <= 100, "Recherche invalide.");
      const limit = 30;
      let query = db.from("products").select("id,name,category,price,is_active", { count: "exact" });
      if (search) query = query.ilike("name", "%" + search.replace(/[%_]/g, "\\$&") + "%");
      if (category) query = query.eq("category", category);
      const result = await query.order("name").order("id").range(page * limit, (page + 1) * limit - 1);
      const items = read(result) || [];
      const ids = [...new Set([...rules.products, ...rules.excluded])];
      const stored = [];
      for (let i = 0; i < ids.length; i += 80) {
        stored.push(...(read(await db.from("products").select("id,name,category,price,is_active").in("id", ids.slice(i, i+80))) || []));
      }
      const labels = new Map<string,string>(SHOP_CATEGORY_OPTIONS.map(c => [c.value, c.label]));
      // Retain exact legacy categories from stored rules/catalogue; do not normalize
      // them here, as eligibility compares product.category literally.
      const observed = read(await db.from("products").select("category").limit(1000)) || [];
      const configured=read(await db.from("categories").select("id,name,is_active").order("position"))||[];
      for(const c of configured)if(typeof c.id==="string"&&c.id)labels.set(c.id,c.name+(c.is_active?"":" (inactive)"));
      for (const value of [...rules.categories, ...observed.map(x => x.category), ...items.map(x => x.category)]) {
        if (typeof value === "string" && value && !labels.has(value)) labels.set(value, value);
      }
      return jsonOk({
        items, stored, total: result.count ?? items.length, page, limit,
        categories: [...labels].map(([value,label]) => ({value,label})),
      });
    }
    const base = {
      enabled: rules.enabled,
      preproduction,
      realRate,
      commissionPolicy,
      terms: rules.terms,
      version: rules.version,
      auto: rules.auto_accept,
      days: rules.window_days,
      delay: rules.delay_days,
      rate,
      share: rules.share,
      cap: rules.rate_cap,
    };
    let state = "none";
    if (!admin) {
      const m = read(
        await db
          .from("ibx_aff_members")
          .select("state,terms")
          .eq("uid", uid)
          .maybeSingle(),
      );
      state = m?.state ?? state;
      if (m && ["active", "review"].includes(state) && m.terms !== rules.terms)
        state = "renew";
      if (state !== "active")
        return jsonOk(product ? { eligible: false } : { ...base, state });
    }
    async function products(ids: string[]) {
      if (!ids.length) return new Map<string, Listing>();
      const offers = read(
        await db
          .from("ibx_offers")
          .select("id,name,price,category,image,seller_id,public_stock")
          .in("id", ids),
      );
      return new Map((offers || []).map((x) => [x.id, x as Listing]));
    }
    const shops = admin
      ? []
      : read(
          await db.from("seller_profiles").select("id").eq("user_id", uid),
        ) || [];
    const getQuote = (offer?: Listing) =>
      quote(
        rules,
        offer,
        salesCommissionRate(commissionPolicy,offer?.category),
        shops.some((s) => s.id === offer?.seller_id),
      );
    if (product)
      return jsonOk(getQuote((await products([product])).get(product)));
    const stats = read(
      await db.rpc(preproduction ? "ibx_aff_preprod_metrics" : "ibx_aff_metrics", {
        member: admin ? null : uid,
        since_at: since,
      }),
    );
    const rollup=(await db.rpc(preproduction ? "ibx_aff_preprod_rollup" : "ibx_aff_rollup",{member:admin?null:uid,since_at:since})).data;
    let history = db
      .from(preproduction ? "ibx_aff_preprod_results" : "ibx_aff_results")
      .select(
        "item,order_id,affiliate,product,amount,initial,state,created_at,rate,fee,share,anomaly,settled_at,gross,refunded,reversed_fee",
      )
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(250);
    if (!admin) history = history.eq("affiliate", uid);
    // Les libellés historiques proviennent exclusivement des lignes déjà autorisées.
    const rows = read(await history) || [];
    const names = new Map<string,{product_name:string,quantity:number}>();
    for(let i=0;i<rows.length;i+=80){
      const lines=read(await db.from("order_items").select("id,product_name,quantity").in("id",rows.slice(i,i+80).map(x=>x.item)))||[];
      for(const item of lines)names.set(item.id,item);
    }
    const sales=rows.map(x=>({...x,title:names.get(x.item)?.product_name??"Produit",quantity:names.get(x.item)?.quantity??0}));
    if (admin) {
      const members =
        read(
          await db
            .from("ibx_aff_members")
            .select("uid,state,accepted_at,updated_at")
            .order("updated_at", { ascending: false })
            .limit(500),
        ) || [];
      const audit = read(
        await db
          .from("ibx_aff_audit")
          .select("action,actor,subject,detail,created_at")
          .order("created_at", { ascending: false })
          .limit(80),
      );
      const ids = members.map((x) => x.uid);
      const [canPay, canConfigure] = await Promise.all(
        ["payouts.manage", "platform.manage"].map((p) =>
          requireActivePermission(req, p).then(
            () => true,
            () => false,
          ),
        ),
      );
      const withdrawals =
        !preproduction && canPay && ids.length
          ? read(
              await db
                .from("wallet_withdrawals")
                .select("requested_by,amount,currency,status,created_at")
                .in("requested_by", ids.slice(0, 100))
                .gte("created_at", since)
                .order("created_at", { ascending: false })
                .limit(80),
            )
          : [];
      return jsonOk({
        rules,
        preproduction,
        realRate,
        commissionPolicy,
        rate,
        rollup,stats,
        sales,
        members,
        audit,
        withdrawals,
        canPay,
        canConfigure,
      });
    }
    const links =
      read(
        await db
          .from("ibx_aff_links")
          .select("id,product,title,image")
          .eq("affiliate", uid)
          .eq("saved", true)
          .order("created_at", { ascending: false })
          .limit(500),
      ) || [];
    const offers = new Map<string, Listing>();
    for (let i = 0; i < links.length; i += 80)
      for (const [id, x] of await products(
        links.slice(i, i + 80).map((l) => l.product),
      ))
        offers.set(id, x);
    const library = links.map((l) => {
      const x = offers.get(l.product);
      return {
        link: l.id,metrics:rollup?.lines?.[l.id],
        product: l.product,
        title: x?.name || l.title,
        image: x?.image || l.image,
        ...getQuote(x),
      };
    });
    const wallet = preproduction ? null : read(
      await db
        .from("wallets")
        .select("id,status")
        .eq("owner_id", uid)
        .eq("wallet_type", "customer")
        .eq("currency", "XOF")
        .maybeSingle(),
    );
    let available = 0,
      withdrawals: unknown[] = [];
    if (wallet) {
      const overview = read(
        await db.rpc("wallet_overview", {
          p_owner_id: uid,
          p_wallet_type: "customer",
          p_currency: "XOF",
        }),
      );
      available = Number(
        (Array.isArray(overview) ? overview[0] : overview)?.available || 0,
      );
      withdrawals =
        read(
          await db
            .from("wallet_withdrawals")
            .select("amount,currency,status,created_at")
            .eq("wallet_id", wallet.id)
            .eq("requested_by", uid)
            .gte("created_at", since)
            .order("created_at", { ascending: false })
            .limit(100),
        ) || [];
    }
    return jsonOk({
      ...base,
      state,
      stats,
      sales,
      library,
      catalog:await personalize(db,uid,await opportunities(db,rules,shops.map(s=>s.id),category=>salesCommissionRate(commissionPolicy,category)),x=>x.product),
      withdrawals,
      available,
      walletStatus: wallet?.status,
      programmeBalance: preproduction ? Number(read(await db.rpc("ibx_aff_preprod_balance", { member: uid }))) : null,
      withdrawable: !preproduction,
    });
  } catch (e) {
    return handleApiError(e);
  }
}
export async function POST(req: Request) {
  try {
    check(
      Number(req.headers.get("content-length")) <= 32000,
      "Requête trop longue.",
    );
    const args = await readJsonBody(req);
    const op = String(args.op);
    delete args.op;
    check(
      [
        "click",
        "claim",
        "apply",
        "link",
        "save",
        "remove",
        "rules",
        "review",
        "credit",
        "preprod_confirm",
      ].includes(op),
      "Action inconnue.",
    );
    const db = createServiceClient();
    const actor = op === "click" ? null : (await requireUser(req)).id;
    if (["rules", "review", "credit", "preprod_confirm"].includes(op)) {
      await requireActivePermission(req, "partners.manage");
      if (op !== "review")
        await requireActivePermission(
          req,
          op === "rules" ? "platform.manage" : "payouts.manage",
        );
      check(args.confirm === true, "Confirmation requise.");
      delete args.confirm;
    }
    if (op === "rules") {
      for (const key of ["products", "excluded", "categories"]) {
        const list = args[key];
        check(
          Array.isArray(list) &&
            list.length <= 120 &&
            list.every((x) =>
              key === "categories"
                ? typeof x === "string" && x.length <= 100
                : uuid(x),
            ),
          key === "categories" ? "Catégories invalides : choisissez au maximum 120 catégories." : key === "products" ? "Produits autorisés invalides : choisissez au maximum 120 produits dans le catalogue." : "Produits exclus invalides : choisissez au maximum 120 produits dans le catalogue.",
        );
      }
      for (const key of [
        "version",
        "window_days",
        "delay_days",
        "rate_cap",
        "share",
        "ceiling",
      ])
        check(Number.isFinite(args[key]), "Nombre invalide.");
      for (const k of ["rate_cap", "share"]) check(Math.abs(Number(args[k])*100 - Math.round(Number(args[k])*100)) < 1e-7, "Deux décimales maximum pour les taux.");
      check(
        typeof args.terms === "string" &&
          typeof args.enabled === "boolean" &&
          typeof args.auto_accept === "boolean",
        "Réglez les conditions du programme.",
      );
      // La participation reste paramétrable indépendamment du taux commercial.
      check(!args.enabled || (Number(args.rate_cap)>0 && Number(args.share)>0),
        "Renseignez un taux de référence et une part affiliée supérieurs à zéro avant d’ouvrir le programme.");
      delete args.preproduction;
      delete args.usesCommissionPolicy;
      delete args.preprod_started_at;
    }
    if (["click", "claim", "link", "save", "remove"].includes(op))
      check(uuid(args.product), "Produit invalide.");
    if (op === "claim" || op === "click")
      check(
        uuid(args.link) &&
          uuid(args.visitor) &&
          (op !== "claim" || uuid(args.receipt)),
        "Lien invalide.",
      );
    if (["click", "claim", "link", "save"].includes(op)) {
      const key = createHash("sha256")
        .update(actor || clientIpFromRequest(req))
        .digest("hex");
      const rate = await db.rpc("consume_rate_limit", {
        p_key: "aff:" + op + ":" + key,
        p_limit: 45,
        p_window_seconds: 60,
      });
      if (rate.error || rate.data !== true)
        throw new HttpError(429, "Veuillez réessayer dans une minute.");
    }
    if (op === "link" || op === "save") {
      const rules = read(
        await db.from("ibx_aff_rules").select("*").single(),
      ) as AffiliateRules;
      const item = read(
        await db
          .from("ibx_offers")
          .select("*")
          .eq("id", args.product)
          .maybeSingle(),
      );
      check(
        quote({...rules,usesCommissionPolicy:true}, item as Listing, salesCommissionRate(await loadSalesCommissionPolicy(db),item?.category)).eligible,
        "Produit sans commission applicable.",
      );
    }
    if (op === "credit" || op === "preprod_confirm")
      check(
        uuid(args.item) &&
          Number.isSafeInteger(args.amount) &&
          Number(args.amount) > 0,
        "Validation invalide.",
      );
    if (op === "credit" || op === "preprod_confirm") {
      const current = read(await db.from("ibx_aff_rules").select("preproduction").single());
      check(current?.preproduction === (op === "preprod_confirm"), "Aucun versement réel n’est autorisé en préproduction.");
    }
    const result =
      ["credit", "preprod_confirm"].includes(op)
        ? await db.rpc(op === "preprod_confirm" ? "ibx_aff_preprod_confirm" : "ibx_aff_settle", {
            actor,
            target: args.item,
            expected: args.amount,
          })
        : await db.rpc("ibx_aff_action", { actor, op, args });
    if (result.error) {
      const code = result.error.message;
      if(op==="rules"){
        console.warn("[affiliation] refus des règles",result.error.code);
        if(result.error.code==="23514")throw new HttpError(400,"Vérifiez les taux, délais, dates et conditions (20 caractères minimum si le programme est ouvert).");
      }
      if (/DENIED|CONFLICT|SELF/.test(code))
        throw new HttpError(403, "Cette action n’est pas autorisée.");
      throw new HttpError(
        409,
        /STALE|TERMS/.test(code)
          ? "Les conditions ont changé. Actualisez la page."
          : ["credit", "preprod_confirm"].includes(op)
            ? "Validation bloquée. Vérifiez les droits, le montant et la livraison."
            : "Action refusée. Vérifiez le statut, les règles et la disponibilité.",
      );
    }
    return jsonOk(result.data);
  } catch (e) {
    return handleApiError(e);
  }
}
