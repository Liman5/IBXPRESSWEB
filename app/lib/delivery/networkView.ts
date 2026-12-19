export interface NetworkProfile {
 calendar?:{tours?:boolean;state:string;next?:string}|null;
  avatar?: string | null;
  banner?: string | null;
  coverage?: { cities: string[]; intercity: boolean } | null;
  activity?: {
    total: number;
    today: number;
    month: number;
    success: number | null;
    acceptance: number | null;
    cancelled: number;
    earnings: { currency: string; today: number; week: number; month: number }[];
  } | null;
}
export type Person = {confidence?:number|null;evaluated?:number;minimum?:number;explanation?:{factor:string;weight:number;n:number;percent:number|null}[];label?:string;room?:number;urgent?:boolean;phone?:string;slots?:import('./workPlan').Span[];zone?:string;until?:string;tours?:boolean;
  id: string;
  recent?:Array<{reference:string;date:string;from:string|null;to:string|null}>;
  lastDelivery?: string | null;
  photo?: string | null;
  name: string;
  state: string | null;
  cities?: string[];
  nearby?: boolean;
  available?: boolean;
  rating?: number | null;
  total?: number;
  success?: number | null;
  collaborations?: number;
  contact?: string | null;
  level?: number;
  vehicles?: string[];
};
export type Directory = {more?:boolean;
  people: Person[];
  offers?: { delivery_id: string; driver_id: string; state: string; expires_at: string }[];
};
export const relation: Record<string, string> = {
  favorite: "Favori",
  pending: "Invitation en attente",
  accepted: "Partenaire",
  declined: "Invitation refusée",
  ended: "Partenariat terminé",
};
export const proposal: Record<string, string> = {
  pending: "En attente de réponse",
  declined: "Refusée",
  expired: "Expirée",
  cancelled: "Annulée",
  published: "Réseau général",
  accepted: "Acceptée",
};
export const tabs = ["Accueil", "Missions", "Gains", "Messages", "Profil"] as const;
export const filters = [
  "Disponibles",
  "Propositions directes",
  "En cours",
  "Terminées",
  "Annulées",
  "Autres clôtures",
];
export function groupOf(status: string, direct?: boolean) {
  if (status === "waiting_for_driver") return direct ? 1 : 0;
  if (status === "delivered") return 3;
  if (status === "cancelled") return 4;
  if (["failed", "returned_to_seller"].includes(status)) return 5;
  return 2;
}
export const journey = [
  "Acceptée",
  "Départ",
  "Sur place",
  "Collectée",
  "En route",
  "Remise",
  "Livrée",
];
export function stage(status: string) {
  return [
    ["driver_accepted"],
    ["driver_en_route_to_pickup"],
    ["driver_arrived_pickup", "pickup_verification"],
    ["picked_up"],
    ["in_transit"],
    ["driver_arrived_delivery", "delivery_verification"],
    ["delivered"],
  ].findIndex((list) => list.includes(status));
}
export function distance(km?: number | null, min?: number | null) {
  return km != null && Number.isFinite(km) && km >= 0.05
    ? km.toFixed(1).replace(".", ",") + " km" + (min && min > 0 ? " · " + min + " min" : "")
    : "Distance indisponible";
}
export type Ticket = {
  serverTime: string;
  expiresAt: string;
  issueCount: number;
  attemptsRemaining: number;
  code?: string | null;
};
export function countdown(ticket: Ticket, elapsed: number) {
  const seconds = Math.max(
    0,
    Math.ceil((Date.parse(ticket.expiresAt) - Date.parse(ticket.serverTime) - elapsed) / 1000),
  );
  return seconds && ticket.attemptsRemaining
    ? Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0")
    : "Expiré ou verrouillé";
}
export function metrics(a: NetworkProfile["activity"]) {
  return [
    ["Aujourd’hui", a?.today],
    ["Ce mois", a?.month],
    ["Total livré", a?.total],
    ["Réussite", a?.success == null ? null : a.success + " %"],
    ["Acceptation", a?.acceptance == null ? null : a.acceptance + " %"],
    ["Annulations", a?.cancelled],
  ] as const;
}
export function description(p: Person) {
  return [
    p.label??(p.available ? "Disponible" : "Indisponible"),
    p.rating == null ? "Sans avis" : p.rating + " / 5",
    p.total + " livraisons",
    p.success != null ? p.success + " % réussies" : null,
    "Niveau " + p.level,
    p.vehicles?.join(", "),
    p.cities?.join(", "),
    p.collaborations + " ensemble",
  ]
    .filter(Boolean)
    .join(" · ");
}
type Point = { lat: number; lng: number };
export function shouldReroute(
  current: Point | null,
  from: Point | null,
  path: Point[],
  age: number,
) {
  if (!current || age < 45000) return false;
  if (!from || path.length < 2) return true;
  const scale = 111320 * Math.cos((current.lat * Math.PI) / 180);
  const delta = (p: Point) => [(p.lng - current.lng) * scale, (p.lat - current.lat) * 111320];
  const moved = Math.hypot(...delta(from));
  if (moved >= 500) return true;
  if (moved < 120) return false;
  for (let i = 1; i < path.length; i++) {
    const [x, y] = delta(path[i - 1]),
      [a, b] = delta(path[i]);
    const dx = a - x,
      dy = b - y;
    const t = Math.max(0, Math.min(1, -(x * dx + y * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(x + t * dx, y + t * dy) < 120) return false;
  }
  return true;
}
export function arrival(eta?: string | null) {
  const at = Date.parse(eta ?? "");
  return Number.isFinite(at) && at > Date.now()
    ? " · Arrivée estimée " +
        new Date(at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
    : "";
}
