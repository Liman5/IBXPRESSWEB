/**
 * IBXpress – Livraison : qui regarde une expédition ? (§5, §16, §34)
 *
 * Logique EXTRAITE de la route de suivi existante pour être réutilisée par les
 * nouvelles lectures (tracé d'itinéraire) SANS modifier les routes en place.
 *
 * Elle ne décide de rien d'autre que du RÔLE : chaque route garde la main sur ce
 * qu'elle accepte de renvoyer à ce rôle (l'acheteur ne voit jamais une position
 * exacte de livreur, §34).
 */

import { isAdminUser, requireUser } from "../supabaseServer";
import { loadSellerIdForUser } from "./missionService";
import type { ServiceClient } from "./missionService";
import type { DeliveryOrder } from "./types";

export type MissionViewerRole = "admin" | "buyer" | "seller" | "driver";

export interface MissionViewer {
  role: MissionViewerRole;
  userId: string;
  /** true uniquement pour l'administration : seul rôle autorisé à voir l'exact (§16). */
  canSeeExactPosition: boolean;
  /** Vrai si le livreur connecté est BIEN celui assigné à cette expédition. */
  isAssignedDriver: boolean;
}

/**
 * Renvoie `null` si l'utilisateur n'a aucun lien avec l'expédition (aucun détail
 * ne doit alors lui être communiqué).
 */
export async function resolveMissionViewer(
  supabase: ServiceClient,
  request: Request,
  mission: DeliveryOrder,
): Promise<MissionViewer | null> {
  const user = await requireViewerUserId(request, mission);
  if (!user) return null;

  const isAdmin = await isAdminUser(request);
  if (isAdmin) {
    return { role: "admin", userId: user, canSeeExactPosition: true, isAssignedDriver: false };
  }

  if (mission.buyerId === user) {
    return { role: "buyer", userId: user, canSeeExactPosition: false, isAssignedDriver: false };
  }

  const sellerId = await loadSellerIdForUser(supabase, user);
  if (sellerId && sellerId === mission.sellerId) {
    return { role: "seller", userId: user, canSeeExactPosition: false, isAssignedDriver: false };
  }

  if (mission.driverId) {
    const driverRes = await supabase
      .from("delivery_drivers")
      .select("id")
      .eq("user_id", user)
      .maybeSingle();
    const driverId = driverRes.data?.id ? String(driverRes.data.id) : null;
    if (driverId !== null && driverId === mission.driverId) {
      return { role: "driver", userId: user, canSeeExactPosition: false, isAssignedDriver: true };
    }
  }

  return null;
}

/**
 * Récupère l'identifiant de l'appelant, ou `null` s'il n'est pas authentifié.
 *
 * `mission` n'est pas utilisé pour l'instant : le paramètre est conservé pour
 * permettre plus tard un accès « invité » par jeton de suivi sans changer la
 * signature ni les appelants.
 */
async function requireViewerUserId(request: Request, _mission: DeliveryOrder): Promise<string | null> {
  try {
    const user = await requireUser(request);
    return user.id;
  } catch {
    return null;
  }
}
