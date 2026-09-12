/**
 * IBXpress – Livraison : équipe de livraison du vendeur (§22, §29).
 *
 * GET   : liste les livreurs de l'équipe du vendeur connecté.
 * POST  : ajoute un livreur (nom, téléphone, identifiant interne, notes).
 * PATCH : met à jour un livreur de SON équipe (404 si ce n'est pas le sien).
 *
 * Le `sellerId` provient toujours de la session : aucun identifiant n'est
 * accepté depuis la requête (§33). Ces livreurs ne sont PAS des livreurs
 * IBXpress et ne reçoivent jamais de mission IBXpress.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireSeller } from "../../../../lib/supabaseServer";
import {
  createSellerDriver,
  listSellerDrivers,
  updateSellerDriver,
} from "../../../../lib/delivery/sellerDriverService";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function GET(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const supabase = createServiceClient();

    const drivers = await listSellerDrivers(supabase, sellerId);
    return jsonOk({ drivers });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const { user, sellerId } = await requireSeller(request);
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    const driver = await createSellerDriver(supabase, {
      sellerId,
      actorId: user.id,
      input: {
        fullName: payload.fullName,
        phone: payload.phone,
        internalRef: payload.internalRef,
        notes: payload.notes,
      },
    });

    return jsonOk({ driver }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const payload = await readJsonBody(request);
    const driverId = typeof payload.driverId === "string" ? payload.driverId : "";

    if (!UUID_RE.test(driverId)) {
      return jsonError(400, "Identifiant de livreur invalide.");
    }

    const supabase = createServiceClient();

    const driver = await updateSellerDriver(supabase, {
      sellerId,
      driverId,
      patch: {
        fullName: payload.fullName,
        phone: payload.phone,
        internalRef: payload.internalRef,
        notes: payload.notes,
        status: payload.status,
      },
    });

    return jsonOk({ driver });
  } catch (error) {
    return handleApiError(error);
  }
}
