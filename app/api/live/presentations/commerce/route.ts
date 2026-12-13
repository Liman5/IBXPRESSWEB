import { after } from "next/server";
import {
  handleApiError,
  jsonOk,
  jsonError,
  readJsonBody,
} from "../../../../lib/http";
import {
  createServiceClient,
  requireUser,
} from "../../../../lib/supabaseServer";
import {
  loadSellerIdentity,
  loadSellerUserId,
  findOrCreateConversation,
  sendMessage,
} from "../../../../lib/chat/service";
import {
  validateMessageInput,
  buildMessagePreview,
} from "../../../../lib/chat/validation";
import { notifyChatMessage } from "../../../../lib/notifications/integrations";
import { listProductPresentations } from "../../../../lib/live/presentations";
import { consumeRateLimit, rateLimitKey } from "../../../../lib/live/rateLimit";

export async function GET(request: Request) {
  try {
    const { id } = await requireUser(request),
      db = createServiceClient(),
      seller = await loadSellerIdentity(db, id);
    if (!seller) return jsonError(403, "Boutique requise.");
    const days = Number(new URL(request.url).searchParams.get("days"));
    if (![7, 30, 90].includes(days)) return jsonError(400, "Période invalide.");
    const rows = [];
    for (let from = 0; ; from += 500) {
      const { data, error } = await db
        .rpc("presentation_report", { sid: seller.id, days })
        .order("product_id")
        .order("day")
        .order("metric")
        .range(from, from + 499);
      if (error) throw error;
      rows.push(...data);
      if (data.length < 500) break;
    }
    return jsonOk({ rows, today: new Date().toISOString().slice(0, 10) });
  } catch (e) {
    return handleApiError(e);
  }
}

export async function POST(request: Request) {
  try {
    const { id: userId } = await requireUser(request),
      db = createServiceClient(),
      body = await readJsonBody(request);
    const productId = String(body.productId),
      action = String(body.action);
    if (
      !/^[a-f0-9-]{36}$/i.test(productId) ||
      !["message", "cart", "thread"].includes(action)
    )
      return jsonError(400, "Demande invalide.");
    if (
      !(await consumeRateLimit(
        db,
        rateLimitKey("presentation-" + action, userId),
        action === "message" ? 8 : 40,
        60000,
      ))
    )
      return jsonError(429, "Patientez avant de réessayer.");
    const [p] = await listProductPresentations(db, {
      productId,
      skipCounts: true,
    });
    if (!p || p.videoKey !== body.videoKey || p.sellerId !== body.sellerId)
      return jsonError(409, "Cette présentation a changé.");
    const owner = await loadSellerUserId(db, p.sellerId);
    if (!owner || owner === userId)
      return jsonError(403, "Cette action est réservée aux acheteurs.");
    if (action === "thread") {
      const { data, error } = await db
        .from("conversations")
        .select("id")
        .eq("buyer_id", userId)
        .eq("seller_id", p.sellerId)
        .eq("status", "open")
        .maybeSingle();
      if (error) throw error;
      return jsonOk({ conversationId: data?.id ?? null });
    }
    const requestId = String(body.requestId);
    if (!/^[a-z0-9_-]{12,80}$/i.test(requestId))
      return jsonError(400, "Référence invalide.");
    if (action === "cart") {
      const { data, error } = await db
        .from("presentation_events")
        .upsert(
          {
            product_id: productId,
            seller_id: p.sellerId,
            video_key: p.videoKey,
            actor: userId,
            kind: "cart",
            dedupe: userId + ":" + requestId,
          },
          {
            onConflict: "product_id,video_key,kind,dedupe",
            ignoreDuplicates: true,
          },
        )
        .select("id")
        .maybeSingle();
      if (error) throw error;
      return jsonOk({ receipt: data?.id });
    }
    const parsed = validateMessageInput({ type: "text", body: body.text });
    if (!parsed.ok) return jsonError(400, "Vérifiez votre message.");
    const previous = async () => {
      const { data, error } = await db
        .from("messages")
        .select("conversation_id,created_at,body")
        .eq("sender_id", userId)
        .eq("metadata->presentation->>requestId", requestId)
        .eq("metadata->presentation->>productId", productId)
        .eq("metadata->presentation->>videoKey", p.videoKey)
        .eq("body", parsed.value.body)
        .maybeSingle();
      if (error) throw error;
      return data
        ? { conversationId: data.conversation_id, sentAt: data.created_at }
        : null;
    };
    const prior = await previous();
    if (prior) return jsonOk(prior);
    const conversation = await findOrCreateConversation(db, {
      userId,
      sellerId: p.sellerId,
      productId,
    });
    const conversationId = String(conversation.id);
    const ctx = {
      productId,
      videoKey: p.videoKey,
      sellerId: p.sellerId,
      requestId,
      name: p.name,
      image: p.imageUrl,
      price: p.price,
    };
    const input = {
      ...parsed.value,
      metadata: { ...parsed.value.metadata, presentation: ctx },
    };
    try {
      const message = await sendMessage(db, conversationId, userId, input);
      after(async () => {
        await notifyChatMessage(db, {
          conversationId,
          senderId: userId,
          senderName: null,
          preview: buildMessagePreview(message),
        });
      });
      return jsonOk({ conversationId, sentAt: message.createdAt }, 201);
    } catch (e) {
      const replay = await previous();
      if (replay) return jsonOk(replay);
      throw e;
    }
  } catch (e) {
    return handleApiError(e);
  }
}
