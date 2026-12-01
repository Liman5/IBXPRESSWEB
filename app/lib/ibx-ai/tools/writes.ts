/**
 * IBXpress – IBX AI : EXÉCUTION DES ACTIONS APPROUVÉES (serveur).
 *
 * Seul point du système qui ÉCRIT dans la marketplace. Il est appelé
 * UNIQUEMENT par le service d'actions, après :
 *   1. vérification que l'action appartient à la session ;
 *   2. vérification du statut `approved` et de l'empreinte du contenu ;
 *   3. revalidation des droits au moment de l'exécution.
 *
 * Aucune action financière (remboursement, paiement, transfert) n'existe ici.
 */

import { createInvoice } from "../../chat/invoiceService";
import { HttpError } from "../../http";
import { validateProductInput } from "../../products/productValidation";
import { requireSellerContext } from "./guards";
import { canAccessOrder } from "./marketplace";
import type { SessionContext } from "./types";

export interface ExecutionResult {
  message: string;
  payload: Record<string, unknown>;
}

/** Publication (création ou mise à jour) d'une fiche produit. */
async function publishProduct(
  ctx: SessionContext,
  payload: Record<string, unknown>,
): Promise<ExecutionResult> {
  const sellerId = requireSellerContext(ctx);

  const validation = validateProductInput(payload);
  if (!validation.ok || !validation.value) {
    throw new HttpError(409, "Le brouillon n'est plus valide : corrigez-le avant de publier.", {
      code: "invalid_draft",
      errors: validation.errors,
    });
  }

  const productId = typeof payload.productId === "string" ? payload.productId : "";
  const values = { ...validation.value, seller_id: sellerId };

  if (productId) {
    const { data: existing } = await ctx.supabase
      .from("products")
      .select("id, seller_id")
      .eq("id", productId)
      .maybeSingle();

    if (!existing || String((existing as { seller_id: string }).seller_id) !== sellerId) {
      throw new HttpError(404, "Produit introuvable sur votre boutique.");
    }

    const { error } = await ctx.supabase.from("products").update(values).eq("id", productId);
    if (error) throw new HttpError(500, `Mise à jour impossible : ${error.message}`);

    return {
      message: "Produit mis à jour.",
      payload: { productId, productName: String(validation.value.name ?? "") },
    };
  }

  const { data, error } = await ctx.supabase
    .from("products")
    .insert(values)
    .select("id, name")
    .maybeSingle();

  if (error) throw new HttpError(500, `Publication impossible : ${error.message}`);
  if (!data) throw new HttpError(500, "La publication n'a pas abouti.");

  const created = data as { id: string; name: string };
  return {
    message: `Produit publié : ${created.name}.`,
    payload: { productId: String(created.id), productName: String(created.name) },
  };
}

/** Envoi d'un message dans un fil dont le vendeur est participant. */
async function sendChatMessage(
  ctx: SessionContext,
  payload: Record<string, unknown>,
): Promise<ExecutionResult> {
  const sellerId = requireSellerContext(ctx);
  const conversationId = String(payload.conversationId ?? "").trim();
  const body = String(payload.body ?? "").trim().slice(0, 2000);

  if (!conversationId || body.length === 0) {
    throw new HttpError(400, "Conversation ou message manquant.");
  }

  const { data: conversation } = await ctx.supabase
    .from("conversations")
    .select("id, seller_id, buyer_id, status")
    .eq("id", conversationId)
    .maybeSingle();

  if (!conversation) throw new HttpError(404, "Conversation introuvable.");

  const row = conversation as Record<string, unknown>;
  if (String(row.seller_id) !== sellerId) {
    throw new HttpError(403, "Cette conversation n'appartient pas à votre boutique.");
  }
  if (String(row.status ?? "open") === "closed") {
    throw new HttpError(409, "Cette conversation est fermée : impossible d'envoyer un message.");
  }

  /* Anti-doublon : message identique du même auteur dans les 30 dernières secondes. */
  const since = new Date(Date.now() - 30_000).toISOString();
  const { data: recent } = await ctx.supabase
    .from("messages")
    .select("id, body")
    .eq("conversation_id", conversationId)
    .eq("sender_id", ctx.userId)
    .gte("created_at", since)
    .limit(5);

  const duplicated = ((recent ?? []) as Array<Record<string, unknown>>).some(
    (message) => String(message.body ?? "").trim() === body,
  );
  if (duplicated) {
    return {
      message: "Ce message vient d'être envoyé : aucun doublon n'a été créé.",
      payload: { conversationId, skipped: true },
    };
  }

  const { error } = await ctx.supabase.from("messages").insert({
    conversation_id: conversationId,
    sender_id: ctx.userId,
    sender_role: "seller",
    type: "text",
    body,
  });

  if (error) throw new HttpError(500, `Envoi impossible : ${error.message}`);

  return { message: "Message envoyé au client.", payload: { conversationId } };
}

/** Création d'une facture dans un fil, à partir des lignes RÉELLES de la commande. */
async function createInvoiceAction(
  ctx: SessionContext,
  payload: Record<string, unknown>,
): Promise<ExecutionResult> {
  const sellerId = requireSellerContext(ctx);
  const conversationId = String(payload.conversationId ?? "").trim();
  const orderId = String(payload.orderId ?? "").trim();

  if (!conversationId || !orderId) {
    throw new HttpError(400, "Conversation et commande sont nécessaires pour facturer.");
  }
  if (!(await canAccessOrder(ctx, orderId))) {
    throw new HttpError(403, "Vous n'avez pas accès à cette commande.");
  }

  const { data: conversation } = await ctx.supabase
    .from("conversations")
    .select("id, seller_id")
    .eq("id", conversationId)
    .maybeSingle();

  if (!conversation || String((conversation as { seller_id: string }).seller_id) !== sellerId) {
    throw new HttpError(403, "Cette conversation n'appartient pas à votre boutique.");
  }

  const { data: items } = await ctx.supabase
    .from("order_items")
    .select("product_id, quantity")
    .eq("order_id", orderId)
    .limit(50);

  const rows = (items ?? []) as Array<Record<string, unknown>>;
  if (rows.length === 0) throw new HttpError(409, "Cette commande ne contient aucun article.");

  const invoice = await createInvoice(ctx.supabase as never, conversationId, ctx.userId, {
    items: rows.map((row) => ({
      productId: String(row.product_id),
      quantity: Math.max(1, Math.trunc(Number(row.quantity ?? 1))),
    })),
    deliveryFee: 0,
    additionalFee: 0,
    discount: 0,
    description: "Facture préparée avec IBX AI",
    currency: null,
    expiresInHours: null,
  });

  return {
    message: "Facture créée dans la conversation.",
    payload: {
      invoiceId: String((invoice as { id?: string }).id ?? ""),
      conversationId,
      orderId,
    },
  };
}

/** Exécute une action approuvée. Le nom d'outil a déjà été validé par le service. */
export async function executeApprovedAction(
  ctx: SessionContext,
  tool: string,
  payload: Record<string, unknown>,
): Promise<ExecutionResult> {
  if (tool === "products.publish") return publishProduct(ctx, payload);
  if (tool === "chat.send") return sendChatMessage(ctx, payload);
  if (tool === "invoices.create") return createInvoiceAction(ctx, payload);

  throw new HttpError(
    409,
    "Cette action n'est pas exécutable par IBX AI (opération financière ou inconnue).",
    { code: "action_not_allowed" },
  );
}

/** Outils d'écriture autorisés (liste blanche explicite). */
export const WRITE_TOOLS: readonly string[] = ["products.publish", "chat.send", "invoices.create"];

