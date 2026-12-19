import { notifyEvent } from "../notifications/service";
import type { NotificationAudience } from "../notifications/catalog";
import type { ServiceClient } from "./missionService";

type CaseEvent = "delivery.incident_decided" | "delivery.return_created" | "delivery.return_on_way" | "delivery.return_completed";
type Party = { userId: unknown; role: unknown };
type MissionParticipants = { sellerId: string; buyerId: string; driverId: string | null };

export function planCaseRecipients(missionId: string, parties: readonly Party[]) {
  const seen = new Set<string>();
  return parties.flatMap(({ userId, role }) => {
    if (typeof userId !== "string" || !userId || seen.has(userId)) return [];
    if (role !== "driver" && role !== "seller" && role !== "buyer" && role !== "admin") return [];
    seen.add(userId);
    const section = role === "driver" ? "/driver-dashboard" : role === "seller" ? "/seller-dashboard" : "/deliveries";
    const audience: NotificationAudience = role;
    return [{ userId, audience, deepLink: (role === "admin" ? "/admin" : section + "?missionId=" + encodeURIComponent(missionId)) }];
  });
}

async function publish(supabase: ServiceClient, eventKey: CaseEvent, missionId: string, parties: readonly Party[]) {
  const recipients = planCaseRecipients(missionId, parties);
  await Promise.allSettled(recipients.map(async ({ deepLink, ...recipient }) => {
    try {
      const result = await notifyEvent(supabase, { eventKey, recipients: [recipient], params: { missionId, deepLink } });
      if (result.error || result.pushFailed) console.warn("[delivery] Notification de dossier partiellement indisponible", eventKey);
    } catch {
      console.warn("[delivery] Notification de dossier indisponible", eventKey);
    }
  }));
}

export async function notifyIncidentDecision(supabase: ServiceClient, missionId: string, reporter: Party) {
  if (reporter.role === "system") return;
  await publish(supabase, "delivery.incident_decided", missionId, [reporter]);
}

export async function notifyReturnStatus(
  supabase: ServiceClient,
  eventKey: "delivery.return_created" | "delivery.return_on_way" | "delivery.return_completed",
  missionId: string,
  mission?: MissionParticipants,
) {
  try {
    if (!mission) {
      const current = await supabase.from("delivery_orders").select("seller_id,buyer_id,driver_id").eq("id", missionId).maybeSingle();
      if (current.error || !current.data) {
        console.warn("[delivery] Mission indisponible pour la notification de retour");
        return;
      }
      mission = { sellerId: current.data.seller_id, buyerId: current.data.buyer_id, driverId: current.data.driver_id };
    }
    if (eventKey === "delivery.return_on_way") {
      const seller = await supabase.from("seller_profiles").select("user_id").eq("id", mission.sellerId).maybeSingle();
      if (seller.error) console.warn("[delivery] Destinataire vendeur indisponible", eventKey);
      else await publish(supabase, eventKey, missionId, [{ userId: seller.data?.user_id, role: "seller" }]);
      return;
    }
    const [seller, driver] = await Promise.all([
      supabase.from("seller_profiles").select("user_id").eq("id", mission.sellerId).maybeSingle(),
      mission.driverId ? supabase.from("delivery_drivers").select("user_id").eq("id", mission.driverId).maybeSingle() : null,
    ]);
    if (seller.error || driver?.error) console.warn("[delivery] Un destinataire de retour n’a pas pu être chargé");
    // Une seule alerte par compte, en donnant la priorité au rôle opérationnel.
    await publish(supabase, eventKey, missionId, [
      { userId: seller.data?.user_id, role: "seller" },
      { userId: driver?.data?.user_id, role: "driver" },
      { userId: mission.buyerId, role: "buyer" },
    ]);
  } catch {
    console.warn("[delivery] Destinataires de retour indisponibles", eventKey);
  }
}
