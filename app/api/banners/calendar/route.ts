import { jsonOk, jsonError, handleApiError } from "../../../lib/http";
import { requireUser, createServiceClient } from "../../../lib/supabaseServer";
import {
  loadPlacements,
  loadSettings,
} from "../../../lib/banners/bannerService";
import { availability, type Interval } from "../../../lib/banners/booking";
export async function GET(request: Request) {
  try {
    await requireUser(request);
    const q = new URL(request.url).searchParams,
      db = createServiceClient(),
      days = Number(q.get("days")),
      months = Number(q.get("months") || 0);
    const [places, { settings }, policy] = await Promise.all([
      loadPlacements(db, { onlyActive: true }),
      loadSettings(db),
      db.from("banner_settings").select("studio_policy").eq("id", 1).single(),
    ]);
    if (policy.error)
      return jsonError(503, "Calendrier en attente de configuration.");
    const place = places.find((p) => p.code === q.get("code"));
    if (
      !place ||
      !Number.isInteger(days) ||
      !Number.isInteger(months) ||
      months < 0 ||
      months > 4 ||
      days < 1 ||
      days > settings.maxDays
    )
      return jsonError(400, "Durée ou emplacement invalide.");
    const min = Number(policy.data.studio_policy?.minDays || 1),
      now = Date.now(),
      horizon =
        place.allowFutureBooking && settings.allowFutureBooking
          ? Number(policy.data.studio_policy?.futureDays ?? 90)
          : 0;
    const limit = now + horizon * 86400000,
      start = Math.max(now, Date.parse(q.get("from") || "") || now);
    if (start > limit) return jsonError(400, "Date hors période.");
    const items: Interval[] = [];
    for (let i = 0; ; i += 500) {
      const { data, error } = await db
        .from("banner_campaigns")
        .select("starts_at,ends_at")
        .eq("placement_code", place.code)
        .in("status", [
          "paid",
          "pending_review",
          "scheduled",
          "active",
          "paused",
        ])
        .gt("ends_at", new Date(now).toISOString())
        .order("id")
        .range(i, i + 499);
      if (error) throw error;
      items.push(...data);
      if (data.length < 500) break;
    }
    const rate = place.price24h ?? settings.basePrice24h;
    const slots = availability(
      items,
      place.capacity,
      start,
      days,
      months,
      limit,
    )
      .filter((x) => x.days >= min && x.days <= settings.maxDays)
      .map((x) => ({ ...x, total: Math.round(x.days * rate * 100) / 100 }));
    return jsonOk({
      rate,
      slots,
      capacity: place.capacity,
      min,
      max: settings.maxDays,
      horizon,
    });
  } catch (e) {
    return handleApiError(e);
  }
}
