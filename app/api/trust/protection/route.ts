import {
  createServiceClient,
  requireUser,
  assertDbOk,
} from "@/app/lib/supabaseServer";
import {
  handleApiError,
  jsonError,
  jsonOk,
  readJsonBody,
} from "@/app/lib/http";
import { uuidPattern } from "@/app/lib/trust/legal";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    const db = createServiceClient();
    const p = new URL(request.url).searchParams,
      order = p.get("order");
    const offset = Number(p.get("offset") ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000)
      return jsonError(400, "Page invalide.");
    const active = process.env.TRUST_PROTECTION === "enabled";
    if (order) {
      if (!uuidPattern.test(order))
        return jsonError(400, "Référence invalide.");
      if (!active && process.env.TRUST_CASH_STATEMENT !== "enabled")
        return jsonOk({ lines: [] });
      const own = await db
        .from("orders")
        .select("id")
        .eq("id", order)
        .eq("user_id", user.id)
        .maybeSingle();
      assertDbOk(own.error, "commande");
      if (!own.data) return jsonError(404, "Commande introuvable.");
      const r = !active
        ? { data: [], error: null }
        : await db
            .from("trust_lines")
            .select(
              "item_id,mission,quantity,delivered_at,protected_until,dispute,confirmed_at,order_items(product_name)",
            )
            .eq("order_id", order)
            .order("item_id")
            .limit(101);
      assertDbOk(r.error, "lignes");
      if ((r.data?.length ?? 0) > 100)
        return jsonError(
          409,
          "Contactez l’assistance pour ce volume d’articles.",
        );
      const cash =
        process.env.TRUST_CASH_STATEMENT === "enabled"
          ? await db
              .from("trust_cash_receipts")
              .select("delivery_id,gross,receipt,collected_at")
              .eq("order_id", order)
              .order("collected_at")
              .limit(101)
          : null;
      if (cash) assertDbOk(cash.error, "reçu");
      return jsonOk({
        lines: r.data,
        cash: cash?.data?.[0],
        cashReceipts: cash?.data,
      });
    }
    const [shop, driver] = await Promise.all([
      db
        .from("seller_profiles")
        .select("id")
        .eq("user_id", user.id)
        .maybeSingle(),
      db
        .from("delivery_drivers")
        .select("id")
        .eq("user_id", user.id)
        .maybeSingle(),
    ]);
    assertDbOk(shop.error, "boutique");
    assertDbOk(driver.error, "livreur");
    const [receipts, exposure, lines, payments] = await Promise.all([
      driver.data && process.env.TRUST_CASH_STATEMENT === "enabled"
        ? db
            .from("trust_cash_receipts")
            .select("receipt,gross,net,commission,collected_at")
            .eq("driver_id", driver.data.id)
            .order("collected_at", { ascending: false })
            .range(offset, offset + 20)
        : null,
      driver.data && process.env.TRUST_CASH_STATEMENT === "enabled"
        ? db.rpc("trust_cash_exposure", { p_driver: driver.data.id })
        : null,
      shop.data && active
        ? db
            .from("trust_lines")
            .select(
              "item_id,mission,quantity,net,hold_tx,resolution_tx,protected_until,due_at,dispute,order_items(product_name),delivery_disputes(subject,status,created_at)",
            )
            .eq("seller_id", shop.data.id)
            .not("dispute", "is", null)
            .order("item_id")
            .range(offset, offset + 20)
        : null,
      driver.data && process.env.TRUST_CASH_STATEMENT === "enabled"
        ? db
            .from("payment_intents")
            .select(
              "reference,amount,status,created_at,payment_transactions(id,status)",
            )
            .eq("user_id", user.id)
            .eq("purpose", "commission")
            .order("created_at", { ascending: false })
            .range(offset, offset + 20)
        : null,
    ]);
    for (const r of [receipts, exposure, lines, payments])
      if (r) assertDbOk(r.error, "relevé");
    return jsonOk({
      business: !!shop.data && process.env.TRUST_BUSINESS_KYC === "enabled",
      packing: !!shop.data && active,
      lines: lines?.data?.slice(0, 20) ?? [],
      payments: payments?.data?.slice(0, 20),
      canPay: offset===0 && !!driver.data && process.env.TRUST_CASH_STATEMENT==="enabled" && !payments?.data?.some(p=>p.status==="pending") && ["paystack", "flutterwave"].includes(
        process.env.TRUST_CASH_PROCESSOR ?? "",
      ),
      receipts: receipts?.data?.slice(0, 20) ?? [],
      exposure: exposure?.data?.[0],
      more:
        (payments?.data?.length ?? 0) > 20 ||
        (receipts?.data?.length ?? 0) > 20 ||
        (lines?.data?.length ?? 0) > 20,
    });
  } catch (e) {
    return handleApiError(e);
  }
}
export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    const input = await readJsonBody(request);
    if (input.action === "commission") {
      const provider = process.env.TRUST_CASH_PROCESSOR;
      if (
        !provider ||
        !["paystack", "flutterwave"].includes(provider) ||
        process.env.TRUST_CASH_STATEMENT !== "enabled"
      )
        return jsonError(503, "Règlement indisponible.");
      if (
        !Number.isSafeInteger(input.amount) ||
        Number(input.amount) <= 0 ||
        typeof input.key !== "string" ||
        !uuidPattern.test(input.key) ||
        input.confirmed !== true
      )
        return jsonError(400, "Montant ou référence incorrects.");
      const payment = await createServiceClient().rpc(
        "trust_commission_request",
        {
          p_actor: user.id,
          p_provider: provider,
          p_amount: input.amount,
          p_key: input.key,
        },
      );
      if (payment.error)
        return jsonError(
          409,
          "Vérifiez le montant dû, les paiements en cours et la possibilité de paiement partiel.",
        );
      return jsonOk({ reference: payment.data });
    }
    if (process.env.TRUST_PROTECTION !== "enabled")
      return jsonError(503, "Veuillez contacter l’assistance.");
    const { items, mission, action, reason, confirmed } = input;
    if (
      !Array.isArray(items) ||
      !items.length ||
      items.length > 100 ||
      new Set(items).size !== items.length ||
      items.some((x) => typeof x !== "string" || !uuidPattern.test(x)) ||
      typeof mission !== "string" ||
      !uuidPattern.test(mission) ||
      (action !== "confirm" && action !== "claim") ||
      confirmed !== true ||
      (action === "claim" &&
        (typeof reason !== "string" ||
          reason.trim().length < 5 ||
          reason.length > 250))
    )
      return jsonError(400, "Vérifiez la sélection et le motif.");
    if (action === "claim") {
      const quantities = input.quantities as Record<string, number> | undefined;
      if (
        !quantities ||
        items.some(
          (k) => !Number.isSafeInteger(quantities[k]) || quantities[k] < 1,
        ) ||
        typeof input.reference !== "string" ||
        !uuidPattern.test(input.reference) ||
        typeof input.category !== "string" ||
        ![
          "not_delivered",
          "not_as_described",
          "damaged",
          "late",
          "wrong_amount",
          "driver_conduct",
          "other",
        ].includes(input.category)
      )
        return jsonError(400, "Sélectionnez une quantité et un motif valides.");
      const claim = await createServiceClient().rpc("trust_claim_parts", {
        p_actor: user.id,
        p_mission: mission,
        p_selection: items.map((id) => ({ id, qty: quantities[id] })),
        p_reason: reason,
        p_category: input.category,
        p_reference: input.reference,
      });
      if (claim.error)
        return jsonError(
          409,
          "Vérifiez les quantités et l’état de la livraison. Actualisez le dossier avant de réessayer.",
        );
      return jsonOk(claim.data);
    }
    const r = await createServiceClient().rpc("trust_claim", {
      p_actor: user.id,
      p_mission: mission,
      p_items: items,
      p_action: action,
      p_reason: reason ?? null,
    });
    if (r.error)
      return jsonError(
        409,
        "Protection indisponible ou délai dépassé. Contactez l’assistance pour poursuivre votre réclamation.",
      );
    return jsonOk({ dispute: r.data });
  } catch (e) {
    return handleApiError(e);
  }
}
