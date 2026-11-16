/**
 * IBXpress – Notation du livreur après livraison (serveur).
 *
 * Règles appliquées ICI (jamais dans l'interface seule) :
 *   * seul l'ACHETEUR de la mission peut noter ;
 *   * la mission doit être LIVRÉE (`delivered`) ;
 *   * une seule note par mission (contrainte UNIQUE en base + vérification) ;
 *   * note entière 1..5, commentaire ≤ 500 caractères ;
 *   * `rating_avg` / `rating_count` du livreur recalculés après écriture.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "../http";

interface DbRow {
  [key: string]: unknown;
}

export interface DriverRatingView {
  missionId: string;
  rated: boolean;
  rating: number | null;
  comment: string | null;
  driverName: string | null;
  driverRatingAvg: number | null;
  driverRatingCount: number;
}

function asNumber(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Note existante (ou état « à noter ») pour cette mission. */
export async function loadDriverRating(
  supabase: SupabaseClient,
  params: { missionId: string; userId: string },
): Promise<DriverRatingView> {
  const missionRes = await supabase
    .from("delivery_orders")
    .select("id, user_id, driver_id, status")
    .eq("id", params.missionId)
    .maybeSingle();

  if (missionRes.error) throw new HttpError(500, `Mission illisible : ${missionRes.error.message}`);
  if (!missionRes.data) throw new HttpError(404, "Mission introuvable.");

  const mission = missionRes.data as DbRow;
  const driverId = mission.driver_id ? String(mission.driver_id) : null;

  let driverName: string | null = null;
  let driverRatingAvg: number | null = null;
  let driverRatingCount = 0;

  if (driverId) {
    const driverRes = await supabase
      .from("delivery_drivers")
      .select("full_name, rating_avg, rating_count")
      .eq("id", driverId)
      .maybeSingle();
    if (driverRes.data) {
      const driver = driverRes.data as DbRow;
      driverName = driver.full_name ? String(driver.full_name) : null;
      driverRatingAvg = asNumber(driver.rating_avg);
      driverRatingCount = asNumber(driver.rating_count) ?? 0;
    }
  }

  const ratingRes = await supabase
    .from("delivery_ratings")
    .select("rating, comment")
    .eq("mission_id", params.missionId)
    .maybeSingle();

  /* Table absente (migration 110 non exécutée) : on répond « non noté ». */
  const row = ratingRes.error ? null : ((ratingRes.data as DbRow | null) ?? null);

  return {
    missionId: params.missionId,
    rated: row !== null,
    rating: row ? asNumber(row.rating) : null,
    comment: row && row.comment ? String(row.comment) : null,
    driverName,
    driverRatingAvg,
    driverRatingCount,
  };
}

export interface SubmitRatingInput {
  missionId: string;
  userId: string;
  rating: number;
  comment?: string | null;
}

/** Enregistre la note et met à jour la moyenne du livreur. */
export async function submitDriverRating(
  supabase: SupabaseClient,
  input: SubmitRatingInput,
): Promise<DriverRatingView> {
  const rating = Math.trunc(Number(input.rating));
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
    throw new HttpError(400, "La note doit être comprise entre 1 et 5 étoiles.");
  }

  const comment = (input.comment ?? "").trim();
  if (comment.length > 500) throw new HttpError(400, "Commentaire trop long (500 caractères maximum).");

  const missionRes = await supabase
    .from("delivery_orders")
    .select("id, user_id, driver_id, status")
    .eq("id", input.missionId)
    .maybeSingle();

  if (missionRes.error) throw new HttpError(500, `Mission illisible : ${missionRes.error.message}`);
  if (!missionRes.data) throw new HttpError(404, "Mission introuvable.");

  const mission = missionRes.data as DbRow;
  if (String(mission.user_id) !== input.userId) {
    throw new HttpError(403, "Vous ne pouvez noter que vos propres livraisons.");
  }
  if (String(mission.status) !== "delivered") {
    throw new HttpError(409, "Vous pourrez noter le livreur une fois le colis livré.");
  }

  const driverId = mission.driver_id ? String(mission.driver_id) : null;
  if (!driverId) throw new HttpError(409, "Aucun livreur à noter pour cette livraison.");

  const insertRes = await supabase.from("delivery_ratings").insert({
    mission_id: input.missionId,
    driver_id: driverId,
    buyer_id: input.userId,
    rating,
    comment: comment.length > 0 ? comment : null,
  });

  if (insertRes.error) {
    /* 23505 = doublon : une note existe déjà pour cette mission. */
    if (insertRes.error.code === "23505") {
      throw new HttpError(409, "Vous avez déjà noté ce livreur.");
    }
    throw new HttpError(500, `Note non enregistrée : ${insertRes.error.message}`);
  }

  /* Moyenne recalculée depuis les notes réelles (jamais un incrément aveugle). */
  const allRes = await supabase.from("delivery_ratings").select("rating").eq("driver_id", driverId);
  const ratings = ((allRes.data ?? []) as Array<{ rating: unknown }>)
    .map((r) => asNumber(r.rating))
    .filter((n): n is number => n !== null);

  const count = ratings.length;
  const avg = count > 0 ? ratings.reduce((s, n) => s + n, 0) / count : null;

  const updateRes = await supabase
    .from("delivery_drivers")
    .update({ rating_avg: avg === null ? null : Math.round(avg * 100) / 100, rating_count: count })
    .eq("id", driverId);

  if (updateRes.error) {
    console.warn(`[delivery] moyenne livreur non mise à jour : ${updateRes.error.message}`);
  }

  return loadDriverRating(supabase, { missionId: input.missionId, userId: input.userId });
}
