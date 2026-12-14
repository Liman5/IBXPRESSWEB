import { loadConversationAccess, loadSellerUserId } from "../../../../../lib/chat/service";
import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../../lib/supabaseServer";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function messageIds(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.slice(0, 50).filter((id): id is string => typeof id === "string" && uuid.test(id)))] : [];
}

export async function POST(request: Request, context: { params: Promise<{ conversationId: string }> }) {
  try {
    const user = await requireUser(request);
    const { conversationId } = await context.params;
    const supabase = createServiceClient();
    const { conversation, side } = await loadConversationAccess(supabase, conversationId, user.id);
    const payload = await readJsonBody(request);
    const listened=messageIds(payload.listened);
    const read = [...new Set([...messageIds(payload.read),...listened])];
    const delivered = [...new Set([...messageIds(payload.delivered),...read])];
    const check = messageIds(payload.check);
    const now = new Date().toISOString();
    const senderId = side === "buyer"
      ? await loadSellerUserId(supabase, String(conversation.seller_id))
      : String(conversation.buyer_id);
    if (!senderId || senderId === user.id) return jsonOk({ receipts: {} });

    if (delivered.length) {
      const { error } = await supabase.from("messages").update({ delivered_at: now })
        .eq("conversation_id", conversationId).eq("sender_id", senderId)
        .in("id", delivered).is("delivered_at", null);
      if (error) return jsonError(503, "Accusés de remise indisponibles.");
    }
    if (read.length) {
      const { error } = await supabase.from("messages").update({ read_at: now })
        .eq("conversation_id", conversationId).eq("sender_id", senderId)
        .in("id", read).not("delivered_at", "is", null).is("read_at", null);
      if (error) return jsonError(503, "Accusés de lecture indisponibles.");
    }
    if(listened.length){const result=await supabase.from("messages").update({listened_at:now}).eq("type","audio").eq("conversation_id",conversationId).eq("sender_id",senderId).in("id",listened).is("listened_at",null);if(result.error)return jsonError(503,"Écoute non synchronisée.")}
    if (!check.length) return jsonOk({ receipts: {} });
    const { data, error } = await supabase.from("messages").select("id,delivered_at,read_at,listened_at")
      .eq("conversation_id", conversationId).eq("sender_id", user.id).in("id", check);
    if (error) return jsonError(503, "Accusés de réception indisponibles.");
    return jsonOk({ receipts: Object.fromEntries((data ?? []).map((message) => [
      message.id, { deliveredAt: message.delivered_at, readAt: message.read_at,listenedAt:message.listened_at },
    ])) });
  } catch (error) {
    return handleApiError(error);
  }
}
