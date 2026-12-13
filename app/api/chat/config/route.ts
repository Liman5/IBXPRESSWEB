import { CHAT_MEDIA_LIMITS } from "../../../lib/chat/validation";

export function GET(): Response {
  return Response.json({ audioMaxSeconds: CHAT_MEDIA_LIMITS.audioMaxSeconds }, {
    headers: { "Cache-Control": "no-store" },
  });
}
