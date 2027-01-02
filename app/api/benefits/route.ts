import {loadSalesCommissionPolicy} from "../../lib/salesCommission";
import {personalize} from "../../lib/smart/service";
import {
  createServiceClient,
  requireActivePermission,
  requireUser,
} from "../../lib/supabaseServer";
import {
  jsonOk,
  handleApiError,
  HttpError,
  readJsonBody,
} from "../../lib/http";
import { loadSellerIdForUser } from "../../lib/delivery/missionService";
import {
  defaultTiles,
  simulateBenefits,
  tiles,
  settings,
  products,
  result,
  saveOffer,
  estimate,
} from "../../lib/benefits";
import { cleanSettings, changeCoinProgram, demoRules } from "../../lib/benefit-demo";
import { renderNotification } from "../../lib/notifications/render";
import { check, uuid } from "../../lib/appearance/validation";
import { validateOrderItemsOnly } from "../../lib/orders/orderValidation";
import { publicUrlFor } from "../../lib/storage/service";
import { STORAGE_BUCKETS } from "../../lib/storage/config";
export const dynamic = "force-dynamic";
type DB = ReturnType<typeof createServiceClient>;
async function rawSettings(db: DB) {
  return result(await db.from("ibx_benefit_settings").select("payload,version").eq("kind","settings").single());
}
async function config(db: DB, kind: string) {
  const s = result(
    await db
      .from("ibx_benefit_settings")
      .select("payload,version")
      .eq("kind", kind)
      .single(),
  );
  return {
    version: s.version,
    cards: kind === "cards" ? s.payload || defaultTiles : undefined,
    rules: kind === "settings" ? cleanSettings(s.payload).rules : undefined,
  };
}
async function updateSandbox(db:DB,uid:string,mutate:(payload:any)=>{payload:any;value:any}){
  for(let i=0;i<4;i++){
    const current=await rawSettings(db);
    const {payload,value}=mutate(current.payload||{});
    const updated=await db.from("ibx_benefit_settings").update({payload,version:current.version+1,actor:uid,updated_at:new Date().toISOString()}).eq("kind","settings").eq("version",current.version).select("version").maybeSingle();
    if(updated.error)throw updated.error;
    if(updated.data)return value;
  }
  throw new HttpError(409,"Les paramètres viennent de changer. Réessayez.");
}
async function cards(db: DB) {
  const all = (await config(db, "cards")).cards;
  const now = new Date().toISOString().slice(0, 16);
  const live = all
    .filter(
      (x: any) =>
        x.enabled &&
        (!x.starts || x.starts <= now) &&
        (!x.ends || now < x.ends),
    )
    .sort((a: any, b: any) => a.rank - b.rank);
  const ids = live.map((x: any) => x.image).filter(Boolean);
  const assets = ids.length
    ? result(await db.from("ibx_assets").select("id,url").in("id", ids))
    : [];
  return live.map(({ image, ...x }: any) => ({
    ...x,
    src: assets.find((a) => a.id === image)?.url || "",
  }));
}
async function coupons(db: DB, uid: string) {
  const rows = result(await db.rpc("ibx_tickets", { actor: uid })) as any[];
  return rows.map((r) => r.ticket ?? r);
}
async function coins(db: DB, uid: string, full: boolean) {
  const [authority,current] = await Promise.all([db.from("ibx_coin_authority").select("*").single(),rawSettings(db)]);
  const r = result(authority);
  const now = new Date();
  const active = r.approved === true && !r.paused && !!r.zone;
  // The saved preproduction programme is global; its daily balances never enter
  // the real ledger. Paused programmes remain readable until an explicit real
  // programme is approved and opened.
  const demo=cleanSettings(current.payload).demo;
  if(demo && (demo.enabled===true || !active)){
    const state=result(await db.rpc("ibx_preprod_coin_state",{actor:uid}));
    if(full)return state;
    const {history,goods,missions,...summary}=state;
    return summary;
  }
  if (!full && !active) return { active, claimed: false, canClaim: false };

  const logs = db
    .from("ibx_coin_ledger")
    .select("id,amount,created_at,reason,expires,ref")
    .eq("buyer", uid);
  const [records, credits, todayClaim] = await Promise.all([
    full ? logs.order("created_at", { ascending: false }).limit(100) : null,
    active?null:db.rpc("ibx_coin_balance", { actor: uid }),
    active ? db.rpc("ibx_cycle",{actor:uid}) : null,
  ]);
  const history = records ? result(records) : [];
  const cycle = todayClaim ? result(todayClaim) : {};
  const balance = Number(credits?result(credits):cycle.balance);
  const state = { ...cycle, active, claimed:!!cycle.claimed, canClaim:active && cycle.available>0 };
  if (!full) return state;
  const goods: any[] = [];
  if (active && r.unit && r.per_order) {
    const exchange=r.platform_percent===0&&(await db.from("ibx_preview_flags").select("checkout").maybeSingle()).data?.checkout;
    const today = now.toISOString().slice(0, 10);
    const offers = result(
      await db
        .from("ibx_coin_offers")
        .select("*")
        .eq("is_active", true)
        .eq("phase", "published")
        .lte("start_on", today)
        .gte("end_date", today)
        .limit(60),
    );
    const ids = [
      ...new Set<string>(offers.flatMap((x) => x.product_ids)),
    ].slice(0, 100);
    if (ids.length) {
      const ps = result(
        await db
          .from("ibx_offers")
          .select("id,name,price,image,category,seller_id,sold")
          .in("id", ids)
          .eq("discount", 0)
          .gt("public_stock", 0)
          .order("sold", { ascending: false }),
      );
      const recent = result(
        await db
          .from("orders")
          .select("order_items(product_id)")
          .eq("user_id", uid)
          .order("created_at", { ascending: false })
          .limit(20),
      );
      const purchased = new Set(
        recent.flatMap((o) => o.order_items.map((x) => x.product_id)),
      );
      const preferred = new Set(
        ps.filter((p) => purchased.has(p.id)).map((p) => p.category),
      );
      for (const p of ps) {
        const share = r.platform_percent;
        const max = Math.max(
          0,
          ...offers
            .filter(
              (x) =>
                x.used < x.max_uses &&
                x.product_ids.includes(p.id) &&
                p.seller_id === x.seller_id,
            )
            .map((x) =>
              Math.floor(
                Math.min(
                  x.cap,
                  (p.price * x.discount) / 100,
                  r.per_order,
                  share ? (100 * r.budget) / share : Infinity,
                  share < 100
                    ? (100 * (x.budget - x.spent)) / (100 - share)
                    : Infinity,
                ),
              ),
            ),
        );
        if (!max) continue;
        const cut = Math.min(max, Math.floor((balance * r.unit) / 1000));
        goods.push({
          ...p,exchange:exchange&&cut>0&&cut<p.price,
          max,
          needed: Math.ceil((max * 1000) / r.unit),
          spent: Math.ceil((cut * 1000) / r.unit),
          final: p.price - cut,
        });
      }
      goods.sort(
        (a, b) =>
          Number(preferred.has(b.category)) - Number(preferred.has(a.category)),
      );
    }
  }
  return {
    ...state,
    week: active ? r.week : [],
    expiry: active ? r.expiry : null,
    history,
    balance:cycle.balance ?? balance,
    goods:await personalize(db,uid,goods,x=>x.id),
  };
}
export async function GET(req: Request) {
  try {
    const params = new URL(req.url).searchParams,
      view = params.get("view"),
      db = createServiceClient();
    const admin = ["manage", "settings", "cards", "coupon_catalog"].includes(view || "");
    const uid = (
      await (admin
        ? requireActivePermission(req, "platform.manage")
        : requireUser(req))
    ).id;
    if (view === "cards") return jsonOk(await config(db, "cards"));
    if (view === "coupon_catalog") {
      const shop = params.get("shop");
      check(uuid(shop), "Choisissez une boutique.");
      const selected = result(await db.from("seller_profiles").select("id,application_status,is_banned").eq("id", shop).single());
      check(selected.application_status === "approved" && selected.is_banned !== true, "Boutique indisponible.");
      return jsonOk({products: await products(db, String(shop))});
    }
    if (view === "seller" || view === "manage" || view === "settings") {
      const seller = admin ? null : await loadSellerIdForUser(db, uid);
      if (!admin && !seller)
        throw new HttpError(403, "Compte vendeur nécessaire.");
      const read = async (table: string) => {
        let q = db.from(table).select("*");
        if (seller) q = q.eq("seller_id", seller);
        return result(
          await q.order("updated_at", { ascending: false }).limit(300),
        );
      };
      const scope = (x: any) => ({
        ...x,
        scope: x.product_ids.length
          ? x.product_ids.length + " produit(s)"
          : "Toute la boutique",
        locked: !!(x.used || x.collected),
      });
      const flags=(await db.from("ibx_preview_flags").select("checkout").maybeSingle()).data;
      const participation=flags?.checkout&&(await db.from("ibx_coin_authority").select("approved,paused,platform_percent").single()).data;
      const funded=!!participation?.approved&&!participation.paused&&participation.platform_percent===0;
      const offers = (await read("ibx_coin_offers")).map((x) =>
        scope({
          ...x,
          spent: x.spent,
          savings: x.spent,
          revenue: "—",
          status:
            x.phase === "draft"
              ? "Brouillon"
              : x.is_active
                ? (funded?"Financée par la boutique":"Participation · financement inactif")
                : "Suspendu",
        }),
      );
      if (view === "settings") {
        const current=await rawSettings(db);
        const demo=cleanSettings(current.payload).demo;
        return jsonOk({
          version:current.version,
          rules:cleanSettings(current.payload).rules,
          summary:(await db.rpc("ibx_coin_summary")).data,
          preprodSummary:result(await db.rpc("ibx_preprod_coin_summary")),
          preprodEnabled:demo?.enabled===true,
          testEnabled:demo?.enabled===true,
          offers,
          anomalies: result(
            await db.from("ibx_benefit_alerts").select("*").limit(40),
          ),
          events: result(
            await db
              .from("ibx_benefit_events")
              .select("id,actor,action,created_at")
              .order("created_at", { ascending: false })
              .limit(25),
          ),
        });
      }
      const promoRows = (await read("ibx_promo_overview")).filter((x) => admin || x.issuer === "seller");
      const productIds = [...new Set<string>(promoRows.flatMap(x=>x.product_ids))].slice(0,500);
      const productRows: {id:string;name:string;seller_id:string}[] = [];
      for (let offset=0; offset<productIds.length; offset+=80) {
        productRows.push(...result(await db.from("products").select("id,name,seller_id")
          .in("id",productIds.slice(offset,offset+80))));
      }
      const productById = new Map(productRows.map(p=>[p.id,p]));
      const promos = promoRows
        .map((x) => ({
          ...scope(x),
          product_names: x.product_ids.map((id:string)=>productById.get(id))
            .filter((p:any)=>p&&p.seller_id===x.seller_id).slice(0,6).map((p:any)=>p.name),
          preview:
            !x.live_id &&
            x.visibility !== "private" &&
            ["Actif", "Programmé"].includes(x.status)
              ? renderNotification(
                  x.visibility === "targeted"
                    ? "campaign.offer"
                    : "promo.started",
                  { deepLink: "/coupons" },
                )
              : null,
        }));
      const archived=admin?new Set(cleanSettings((await rawSettings(db)).payload).archived):new Set<string>();
      return jsonOk({
        funded,advanced:!admin&&flags?.checkout,
        promos:promos.filter(x=>!(archived.has(x.id)&&x.status==="Expiré")),
        archivedPromos:promos.filter(x=>archived.has(x.id)&&x.status==="Expiré"),
        offers,
        products: seller ? await products(db, seller) : [],
        shops: admin ? result(await db.from("seller_profiles").select("id,shop_name")
          .eq("application_status","approved").or("is_banned.is.null,is_banned.eq.false")
          .order("shop_name").limit(1000)) : [],
      });
    }
    if (view === "coins") {
      return jsonOk(await coins(db, uid, true));
    }
    if (view === "profile") {
      const [c, b, m, total] = await Promise.all([
        cards(db),
        coins(db, uid, false),
        db.from("ibx_aff_members").select("state").eq("uid", uid).maybeSingle(),
        db.rpc("ibx_ticket_count", { actor: uid }),
      ]);
      return jsonOk({
        ...b,
        cards: c,
        count: Number(result(total)),
        member: m.error ? null : !!m.data,
      });
    }
    check(view === "coupons");
    let t = await coupons(db, uid);
    if (view === "coupons") {
      const product = params.get("product");
      let seller = params.get("shop");
      if (product) {
        check(uuid(product));
        seller = result(
          await db
            .from("ibx_offers")
            .select("seller_id")
            .eq("id", product)
            .single(),
        ).seller_id;
      }
      if (seller) {
        check(uuid(seller));
        t = t.filter(
          (c) =>
            c.seller_id === seller &&
            (!product ||
              !c.product_ids.length ||
              c.product_ids.includes(product)),
        );
      }
    }
    const count = t.filter((x) => x.available).length;

    const ids = [...new Set<string>(t.flatMap((x) => x.product_ids))].slice(
      0,
      100,
    );
    const ps = ids.length
      ? result(await db.from("ibx_offers").select("id,name,price,seller_id,discount,public_stock").in("id", ids))
      : [];
    const shopIds = [...new Set<string>(t.filter(x=>!x.product_ids.length && x.available).map(x=>x.seller_id))].slice(0,100);
    const shopProducts = shopIds.length
      ? result(await db.from("ibx_offers").select("id,name,price,seller_id,discount,public_stock")
          .in("seller_id",shopIds).gt("public_stock",0).order("sold",{ascending:false,nullsFirst:false}).limit(300))
      : [];
    return jsonOk({
      count,
      tickets: (await personalize(db,uid,t,x=>x.product_ids?.[0])).map((x) => ({
        ...x,
        products: (x.product_ids.length ? ps : shopProducts)
          .filter(p => x.available && p.seller_id === x.seller_id &&
            Number(p.public_stock) > 0 && (x.stack || Number(p.discount || 0) === 0) &&
            (!x.product_ids.length || x.product_ids.includes(p.id)))
          .slice(0,3).map(p=>({id:p.id,name:p.name,price:p.price})),
        scope: x.product_ids.length
          ? ps
              .filter((p) => x.product_ids.includes(p.id))
              .slice(0, 2)
              .map((p) => p.name)
              .join(", ") +
            " (" +
            x.product_ids.length +
            ")"
          : "Toute la boutique",
      })),
    });
  } catch (e) {
    return handleApiError(e);
  }
}
export async function POST(req: Request) {
  try {
    const db = createServiceClient(),
      uid = (await requireUser(req)).id;
    check(
      Number(req.headers.get("content-length")) <= 48000,
      "Envoi trop volumineux.",
    );
    const b = (await readJsonBody(req)) as any;
    const { op } = b;
    check(
      [
        "simulate",
        "daily",
        "cycle_config","voucher","test_daily","preprod_daily",
        "archive_coupon",
        "collect",
        "estimate",
        "offer",
        "manage",
        "suggest",
        "settings",
        "cards",
      ].includes(op),
    );
    const dailyOp=["daily","test_daily","preprod_daily"].includes(op);
    const limit = await db.rpc("consume_rate_limit", {
      p_key: "benefits:" + (dailyOp?"daily":op) + ":" + uid,
      p_limit: dailyOp ? 8 : 60,
      p_window_seconds: 60,
    });
    if (limit.error || limit.data !== true)
      throw new HttpError(429, "Réessayez dans une minute.");
    if (op === "simulate") {
      await requireActivePermission(req, "platform.manage");
      check(uuid(b.deal), "Choisissez une participation");
      const deal = result(
        await db.from("ibx_coin_offers").select("*").eq("id", b.deal).single(),
      );
      const product = result(
        await db
          .from("ibx_offers")
          .select("id,price,name,discount")
          .eq("seller_id", deal.seller_id)
          .in("id", deal.product_ids)
          .order("id")
          .limit(1)
          .single(),
      );
      return jsonOk(simulateBenefits(b.rules, b, deal, product));
    }
    if(op==="cycle_config"){
      await requireActivePermission(req,"platform.manage");await requireActivePermission(req,"payouts.manage");
      check(b.confirm===true&&typeof b.stop==="boolean"&&Number.isInteger(b.expected)&&Array.isArray(b.rewards)&&b.rewards.length===7&&b.rewards.every(Number.isSafeInteger));
      return jsonOk({saved:result(await db.rpc("ibx_cycle_config",{actor:uid,expected:b.expected,stop:b.stop,rewards:b.rewards}))});
    }
    if(op==="voucher"){
      // Preproduction rewards can never generate spendable discount vouchers.
      if(cleanSettings((await rawSettings(db)).payload).demo?.enabled===true)
        throw new HttpError(409,"Les pièces de préproduction ne sont pas utilisables pour les achats réels.");
      check(uuid(b.id)&&Number.isSafeInteger(b.expected)&&Number.isSafeInteger(b.units));
      return jsonOk({code:result(await db.rpc("ibx_coin_voucher",{actor:uid,product:b.id,expected:b.expected,units:b.units}))});
    }
    // Legacy clients send test_daily; only the authenticated account can claim.
    // The new RPC owns eligibility, UTC day uniqueness, caps and expiry.
    if(op==="test_daily"||op==="preprod_daily"){
      const claim=await db.rpc("ibx_preprod_coin_claim",{actor:uid});
      if(claim.error){
        const msg=String(claim.error.message||"");
        if(msg.includes("COIN_PROGRAM_CLOSED"))throw new HttpError(409,"Les récoltes sont fermées.");
        if(msg.includes("COIN_ACCOUNT_INELIGIBLE"))throw new HttpError(403,"Compte non éligible.");
        if(msg.includes("COIN_REWARD_UNAVAILABLE"))throw new HttpError(409,"Récolte indisponible.");
      }
      return jsonOk(result(claim));
    }
    if(op==="archive_coupon"){
      await requireActivePermission(req,"platform.manage");
      check(b.confirm===true&&uuid(b.id)&&typeof b.restore==="boolean","Confirmation requise.");
      if(!b.restore){
        const coupon=result(await db.from("ibx_promo_overview").select("id,status").eq("id",b.id).single());
        check(coupon.status==="Expiré","Seuls les coupons expirés peuvent être archivés.");
      }
      return jsonOk(await updateSandbox(db,uid,payload=>{
        const archived=new Set(cleanSettings(payload).archived);
        if(b.restore)archived.delete(b.id);else archived.add(b.id);
        check(archived.size<=2000,"Limite d'archives atteinte.");
        return {payload:{...payload,_archivedCoupons:[...archived]},value:{archived:!b.restore}};
      }));
    }
    if (op === "daily") {
      // A stale client may send the normal operation during preproduction. Do
      // not credit the real ledger when the non-cash programme is open.
      const demo=cleanSettings((await rawSettings(db)).payload).demo;
      if(demo?.enabled===true) return jsonOk(result(await db.rpc("ibx_preprod_coin_claim",{actor:uid})));
      return jsonOk(result(await db.rpc("ibx_claim_cycle",{actor:uid})));
    }
    if (op === "collect") {
      check(uuid(b.id));
      return jsonOk({
        saved: result(
          await db.rpc("ibx_collect_ticket", { actor: uid, target: b.id }),
        ),
      });
    }
    if (op === "suggest") {
      const v = validateOrderItemsOnly(b.items);
      check(
        v.ok &&
          v.value?.length &&
          v.value.length <= 100 &&
          v.value.every((i) => i.quantity <= 10000),
        "Panier invalide.",
      );
      const items = v.value!,
        ps = result(
          await db
            .from("ibx_offers")
            .select("id,price,discount,seller_id,public_stock")
            .in(
              "id",
              items.map((i) => i.productId),
            ),
        );
      const options = (await coupons(db, uid)).flatMap((c) => {
        if (!c.available) return [];
        const scoped = ps.filter(
          (p) =>
            p.seller_id === c.seller_id &&
            (!c.product_ids.length || c.product_ids.includes(p.id)),
        );
        if (
          scoped.some(
            (p) =>
              items.find((i) => i.productId === p.id)!.quantity >
              p.public_stock,
          )
        )
          return [];
        if (!c.stack && scoped.some((p) => p.discount > 0)) return [];
        const subtotal = scoped.reduce((sum, p) => {
          const qty = items.find((i) => i.productId === p.id)!.quantity;
          return sum + (qty <= p.public_stock ? p.price * qty : 0);
        }, 0);
        if (!subtotal || subtotal < c.min_order) return [];
        const amount=Math.min(c.cap??Infinity,c.fixed??(Math.round(subtotal*c.discount)/100));
        if((c.cap||c.fixed)&&amount>=subtotal)return [];
        if (c.phase === "published" && !Number.isSafeInteger(amount)) return [];
        return [{ code: c.code, amount }];
      });
      return jsonOk(options.sort((a, b) => b.amount - a.amount).slice(0, 5));
    }
    if (["manage", "settings", "cards"].includes(op)) {
      await requireActivePermission(req, "platform.manage");
      check(b.confirm === true, "Confirmation requise.");
      if (op === "manage")
        return jsonOk(await saveOffer(db, uid, b.offer?.seller_id, b, true));
      let payload:any = op === "cards" ? tiles(b.value) : settings(b.value);
      if(op==="settings"){
        const current=await rawSettings(db);
        check(current.version===b.version,"Les paramètres ont changé. Actualisez avant d'enregistrer.");
        const {demo,archived,affiliateDemo}=cleanSettings(current.payload);
        const next=changeCoinProgram(demo,b.preprodEnabled??b.testEnabled,uid,payload);
        if(next?.enabled) demoRules(payload);
        payload={...payload,...(next?{_coinDemo:next}:{}),_archivedCoupons:archived,...(affiliateDemo?{_affiliateDemo:affiliateDemo}:{})};
      }
      if (op === "cards")
        for (const c of payload as any[]) {
          if (!c.image) continue;
          const a = result(
            await db
              .from("ibx_assets")
              .select("id,kind,url,object_key")
              .eq("id", c.image)
              .single(),
          );
          check(
            a.kind !== "audio" &&
              a.url?.startsWith("https://") &&
              publicUrlFor(STORAGE_BUCKETS.PUBLIC, a.object_key) === a.url,
            "Image de bibliothèque invalide.",
          );
          const head = await fetch(a.url, {
            method: "HEAD",
            redirect: "error",
            signal: AbortSignal.timeout(4500),
          }).catch(() => null);
          check(
            head?.ok && head.headers.get("content-type")?.startsWith("image/"),
            "Image inaccessible depuis le profil.",
          );
        }
      check(Number.isSafeInteger(b.version));
      return jsonOk(
        result(
          await db
            .from("ibx_benefit_settings")
            .update({
              payload,
              version: b.version + 1,
              actor: uid,
              updated_at: new Date().toISOString(),
            })
            .eq("kind", op)
            .eq("version", b.version)
            .select("version")
            .single(),
        ),
      );
    }
    const seller = await loadSellerIdForUser(db, uid);
    if (!seller) throw new HttpError(403, "Compte vendeur nécessaire.");
    check(b.offer?.coins === true);
    if (op === "estimate")
      return jsonOk(estimate(b.offer, await products(db, seller),await loadSalesCommissionPolicy(db)));
    return jsonOk(await saveOffer(db, uid, seller, b));
  } catch (e) {
    return handleApiError(e);
  }
}
