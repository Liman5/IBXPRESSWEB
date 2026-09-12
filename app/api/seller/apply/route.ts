/**
 * IBXpress – candidature vendeur (création / mise à jour de la boutique).
 *
 * GET  : état de la candidature du compte connecté.
 * POST : dépôt ou mise à jour de la candidature.
 *
 * POURQUOI UNE ROUTE API ALORS QUE LA PAGE `/seller-space` ÉCRIT DIRECTEMENT
 * DANS SUPABASE ? Parce que le navigateur pouvait envoyer n'importe quel
 * `application_status`, y compris `approved` : un utilisateur pouvait donc
 * s'auto-approuver comme vendeur. Ici, le serveur :
 *   - vérifie la session ;
 *   - valide les champs (nom, téléphone, pays, description) ;
 *   - force TOUJOURS `application_status = 'pending'` et `is_verified = false`.
 * Le trigger de la migration 29 garantit la même règle en base.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

const COUNTRY_RE = /^[A-Z]{2}$/;

interface ApplyPayload {
  shopName?: unknown;
  description?: unknown;
  phone?: unknown;
  country?: unknown;
}

export interface SellerApplicationView {
  sellerId: string;
  shopName: string;
  description: string | null;
  phone: string | null;
  country: string;
  status: string;
  isVerified: boolean;
  isBanned: boolean;
  createdAt: string | null;
}

function toView(row: Record<string, unknown>): SellerApplicationView {
  return {
    sellerId: String(row.id),
    shopName: String(row.shop_name ?? ""),
    description: (row.description as string | null) ?? null,
    phone: (row.contact_phone as string | null) ?? null,
    country: String(row.application_country ?? row.country ?? "TG"),
    status: String(row.application_status ?? "pending"),
    isVerified: row.is_verified === true,
    isBanned: row.is_banned === true,
    createdAt: (row.created_at as string | null) ?? null,
  };
}

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();

    const { data, error } = await supabase
      .from("seller_profiles")
      .select(
        "id, shop_name, description, contact_phone, country, application_country, application_status, is_verified, is_banned, created_at",
      )
      .eq("user_id", user.id)
      .maybeSingle();

    if (error) return jsonError(500, `Lecture de la candidature impossible : ${error.message}`);

    return jsonOk({ application: data ? toView(data as Record<string, unknown>) : null });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const payload = (await readJsonBody(request)) as ApplyPayload;

    const shopName = typeof payload.shopName === "string" ? payload.shopName.trim() : "";
    if (shopName.length < 3) {
      return jsonError(400, "Le nom de la boutique est requis (3 caractères minimum).");
    }

    const description =
      typeof payload.description === "string" && payload.description.trim().length > 0
        ? payload.description.trim().slice(0, 1000)
        : null;

    const rawPhone = typeof payload.phone === "string" ? payload.phone.replace(/[^0-9+]/g, "") : "";
    if (rawPhone.length > 0 && !/^\+?\d{8,15}$/.test(rawPhone)) {
      return jsonError(400, "Numéro de téléphone invalide (8 à 15 chiffres).");
    }

    const country =
      typeof payload.country === "string" ? payload.country.trim().toUpperCase() : "TG";
    if (!COUNTRY_RE.test(country)) {
      return jsonError(400, "Code pays invalide (2 lettres).");
    }

    const supabase = createServiceClient();

    // Une candidature déjà approuvée ne peut pas être « rétrogradée » par un
    // simple renvoi de formulaire : on conserve le statut existant s'il a déjà
    // été traité par l'administration.
    const { data: existing, error: readError } = await supabase
      .from("seller_profiles")
      .select("id, application_status, is_banned")
      .eq("user_id", user.id)
      .maybeSingle();

    if (readError) return jsonError(500, `Lecture impossible : ${readError.message}`);

    if (existing?.is_banned === true) {
      return jsonError(403, "Cette boutique est suspendue. Contactez le support IBXpress.");
    }

    const status = existing ? String(existing.application_status ?? "pending") : "pending";

    const { data, error } = await supabase
      .from("seller_profiles")
      .upsert(
        {
          user_id: user.id,
          shop_name: shopName,
          description,
          contact_phone: rawPhone.length > 0 ? rawPhone : null,
          country,
          application_country: country,
          application_status: status === "approved" ? "approved" : "pending",
          is_verified: status === "approved",
        },
        { onConflict: "user_id" },
      )
      .select(
        "id, shop_name, description, contact_phone, country, application_country, application_status, is_verified, is_banned, created_at",
      )
      .maybeSingle();

    if (error) return jsonError(500, `Candidature non enregistrée : ${error.message}`);

    return jsonOk({ application: data ? toView(data as Record<string, unknown>) : null }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
