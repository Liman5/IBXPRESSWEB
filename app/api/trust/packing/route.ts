import {
  createServiceClient,
  requireUser,
  assertDbOk,
} from "@/app/lib/supabaseServer";
import {
  handleApiError,
  jsonOk,
  jsonError,
  readJsonBody,
} from "@/app/lib/http";
import { uuidPattern } from "@/app/lib/trust/legal";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const actor = await requireUser(request);
    if (process.env.TRUST_PROTECTION !== "enabled")
      return jsonError(403, "Préparation indisponible.");
    const db = createServiceClient();
    const offset = Number(new URL(request.url).searchParams.get("offset") ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000)
      return jsonError(400, "Page invalide.");
    const s = await db
      .from("seller_profiles")
      .select("id")
      .eq("user_id", actor.id)
      .eq("is_banned", false)
      .eq("application_status", "approved")
      .maybeSingle();
    assertDbOk(s.error, "boutique");
    if (!s.data) return jsonError(403, "Boutique indisponible.");
    const m = await db
      .from("delivery_orders")
      .select(
        "id,order_id,trust_goods,orders!inner(wallet_transaction_id,payment_status),trust_parcels(original_item,quantity)",
      )
      .eq("seller_id", s.data.id)
      .in("status", ["created", "waiting_for_driver"])
      .is("orders.wallet_transaction_id", null)
      .or("payment_status.is.null,payment_status.neq.paid", {
        referencedTable: "orders",
      })
      .order("id")
      .range(offset, offset + 10);
    assertDbOk(m.error, "expéditions");
    const rows = m.data?.slice(0, 10) ?? [];
    if (!rows.length) return jsonOk({ parcels: [] });
    const items = await db
      .from("order_items")
      .select("id,order_id,product_name,quantity")
      .eq("seller_id", s.data.id)
      .in(
        "order_id",
        rows.map((x) => x.order_id),
      );
    assertDbOk(items.error, "articles");
    return jsonOk({
      more: (m.data?.length ?? 0) > 10,
      parcels: rows.map((x) => ({
        id: x.id,
        order: x.order_id,
        goods: x.trust_goods,
        items: items.data
          ?.filter((i) => i.order_id === x.order_id)
          .map((i) => ({
            ...i,
            packed:
              x.trust_parcels.find(
                (p: { original_item: string }) => p.original_item === i.id,
              )?.quantity ?? 0,
          })),
      })),
    });
  } catch (e) {
    return handleApiError(e);
  }
}
export async function POST(request: Request) {
  try {
    const actor = await requireUser(request);
    if (process.env.TRUST_PROTECTION !== "enabled")
      return jsonError(403, "Préparation indisponible.");
    const { mission, items, goods } = await readJsonBody(request);
    if (
      typeof goods !== "string" ||
      !["standard", "fragile", "perishable", "regulated"].includes(goods) ||
      typeof mission !== "string" ||
      !uuidPattern.test(mission) ||
      !Array.isArray(items) ||
      items.length < 1 ||
      items.length > 100 ||
      items.some(
        (i) =>
          !i ||
          !uuidPattern.test(i.id) ||
          !Number.isSafeInteger(i.qty) ||
          i.qty < 1,
      )
    )
      return jsonError(400, "Sélectionnez des quantités valides.");
    const r = await createServiceClient().rpc("trust_pack_goods", {
      p_goods: goods,
      p_actor: actor.id,
      p_mission: mission,
      p_items: items.map(({ id, qty }) => ({ id, qty })),
    });
    if (r.error)
      return jsonError(
        409,
        "Vérifiez le paiement et les quantités des autres colis.",
      );
    return jsonOk({ recorded: true });
  } catch (e) {
    return handleApiError(e);
  }
}
