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

import {draftTool,saveProposal} from "./campaignApproval";
import { createInvoice } from "../../chat/invoiceService";
import { HttpError } from "../../http";
import { validateProductInput } from "../../products/productValidation";
import { applyVariantPlan, sanitizeAttributes } from "../variants";
import { normalizeTags, resolveBrandId } from "../taxonomy";
import { requireSellerContext } from "./guards";
import { canAccessOrder } from "./marketplace";
import type { SessionContext } from "./types";

export interface ExecutionResult {
  message: string;
  payload: Record<string, unknown>;
}

/** Champs texte acceptés par une modification de fiche. */
const TEXT_FIELDS = ["name", "description", "category", "subcategory"] as const;

/** Normalise une liste d'URLs d'images (http/https uniquement, 8 max). */
function normalizeImages(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  return list
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter((entry) => /^https?:\/\//i.test(entry))
    .slice(0, 8);
}

/**
 * Publication (création) ou MODIFICATION d'une fiche produit.
 *
 * MODIFICATION : la fiche existante est relue (propriété vérifiée) puis fusionnée
 * avec le changement demandé. On ne remplace donc jamais un champ non demandé
 * par une valeur vide. Cas particuliers :
 *   * `stock_add` : AJOUTE au stock existant (jamais un remplacement silencieux) ;
 *   * `stock` : définit une nouvelle valeur (demande explicite uniquement) ;
 *   * `old_price` : prix barré (promotion), 0 pour la retirer ;
 *   * `images` : liste ordonnée, la première devient l'image principale.
 */
/** Clé d'objet R2 déduite d'une URL publique (`…/products/…`). */
function objectKeyFromPublicUrl(url: string): string | null {
  const marker = "/products/";
  const at = url.indexOf(marker);
  if (at < 0) return null;
  const key = url.slice(at + 1);
  return key.startsWith("products/") && !key.includes("..") ? key : null;
}

/**
 * MÉDIAS : enregistre les lignes `product_media` manquantes pour les images d'un
 * produit publié par IBX AI.
 *
 * POURQUOI : la publication IA n'écrivait que `products.image_url` / `products.images`.
 * Or les galeries (application mobile, formulaire « Modifier » du vendeur, mise en
 * avant) lisent `product_media` : le produit n'affichait alors qu'une seule image et
 * le vendeur ne voyait pas ses visuels dans le formulaire. On complète donc la table.
 *
 * Best-effort : un échec ici ne défait JAMAIS la publication. La taille réelle est
 * lue sur le fichier, car la base refuse `size_bytes = 0`.
 */
async function registerMissingMedia(
  ctx: SessionContext,
  sellerId: string,
  productId: string,
  images: readonly string[],
): Promise<void> {
  try {
    const { data } = await ctx.supabase
      .from("product_media")
      .select("object_key")
      .eq("product_id", productId);

    const existing = new Set(
      ((data ?? []) as Array<{ object_key?: unknown }>).map((row) => String(row.object_key ?? "")),
    );
    let position = existing.size;

    for (const value of images) {
      if (typeof value !== "string") continue;
      const url = value.trim();
      const objectKey = objectKeyFromPublicUrl(url);
      if (!objectKey || existing.has(objectKey)) continue;

      const head = await fetch(url, { method: "HEAD" });
      const sizeBytes = Number(head.headers.get("content-length") ?? 0);
      if (!head.ok || !Number.isFinite(sizeBytes) || sizeBytes <= 0) continue;

      const contentType = head.headers.get("content-type") ?? "";
      const mimeType = contentType.startsWith("image/")
        ? contentType.split(";")[0].trim()
        : "image/jpeg";

      const { error } = await ctx.supabase.from("product_media").insert({
        product_id: productId,
        seller_id: sellerId,
        media_type: "image",
        object_key: objectKey,
        public_url: url,
        mime_type: mimeType,
        size_bytes: sizeBytes,
        position,
      });
      if (error) continue;

      existing.add(objectKey);
      position += 1;
    }
  } catch {
    /* Les médias sont un complément : jamais bloquants pour la publication. */
  }
}

async function publishProduct(
  ctx: SessionContext,
  payload: Record<string, unknown>,
): Promise<ExecutionResult> {
  const sellerId = requireSellerContext(ctx);

  const productId = typeof payload.productId === "string" ? payload.productId : "";
  let base: Record<string, unknown> = {};
  let currentStock = 0;

  if (productId) {
    /* Propriété vérifiée AVANT toute écriture : jamais le produit d'un autre. */
    const { data: existing } = await ctx.supabase
      .from("products")
      .select("id, seller_id, name, description, category, subcategory, price, old_price, stock, image_url, images, is_active")
      .eq("id", productId)
      .maybeSingle();

    if (!existing || String((existing as { seller_id: string }).seller_id) !== sellerId) {
      throw new HttpError(404, "Produit introuvable sur votre boutique.");
    }

    base = existing as Record<string, unknown>;
    currentStock = Math.trunc(Number(base.stock ?? 0));
    if(payload.expected_stock!==undefined&&currentStock!==Number(payload.expected_stock)) throw new HttpError(409,"Le stock a changé. Actualisez le brouillon avant de confirmer.");
    if(payload.expected_price!==undefined&&Number(base.price)!==Number(payload.expected_price)) throw new HttpError(409,"Le prix a changé. Actualisez le brouillon avant de confirmer.");
  }

  /* Fusion : la valeur existante sert de socle, le changement l'écrase. */
  const merged: Record<string, unknown> = {
    name: base.name ?? "",
    description: base.description ?? null,
    category: base.category ?? "",
    subcategory: base.subcategory ?? null,
    price: base.price ?? null,
    old_price: base.old_price ?? null,
    stock: currentStock,
  };

  for (const field of TEXT_FIELDS) {
    if (payload[field] !== undefined && payload[field] !== null && payload[field] !== "") {
      merged[field] = payload[field];
    }
  }
  if (payload.price !== undefined) merged.price = Number(payload.price);
  if (payload.old_price !== undefined) merged.old_price = Number(payload.old_price) || null;

  /* STOCK : ajout explicite d'abord, remplacement seulement si demandé. */
  if (payload.stock_add !== undefined && payload.stock_add !== null) {
    merged.stock = Math.max(0, currentStock + Math.trunc(Number(payload.stock_add)));
  } else if (payload.stock !== undefined && payload.stock !== null) {
    merged.stock = Math.max(0, Math.trunc(Number(payload.stock)));
  }

  const validation = validateProductInput(merged);
  if (!validation.ok || !validation.value) {
    throw new HttpError(409, "La fiche n'est pas valide : corrigez les champs signalés.", {
      code: "invalid_draft",
      errors: validation.errors,
    });
  }

  /* IMAGES : on conserve les existantes si aucune nouvelle n'est fournie. */
  const incomingImages = normalizeImages(payload.images);
  const images = incomingImages.length > 0 ? incomingImages : normalizeImages(base.images);
  const imageUrl = images[0] ?? (typeof base.image_url === "string" ? base.image_url : null);

  const values: Record<string, unknown> = {
    ...validation.value,
    seller_id: sellerId,
    image_url: imageUrl,
    images,
  };
  if (payload.is_active !== undefined) values.is_active = payload.is_active === true;

  /*
   * TAXONOMIE (migration 132) : la MARQUE est distincte de la catégorie.
   * Si la migration n'est pas appliquée, `resolveBrandId` renvoie `null` et la
   * publication continue normalement — la taxonomie enrichit, elle ne bloque pas.
   */
  if (payload.brand !== undefined && payload.brand !== null && payload.brand !== "") {
    const brandId = await resolveBrandId(ctx.supabase, String(payload.brand));
    if (brandId) values.brand_id = brandId;
  }

  const tags = normalizeTags(payload.tags);
  if (tags.length > 0) values.tags = tags;

  if (productId) {
    let update=ctx.supabase.from("products").update(values).eq("id",productId).eq("seller_id",sellerId);
    if(payload.expected_stock!==undefined)update=base.stock==null?update.is("stock",null):update.eq("stock",base.stock);
    if(payload.expected_price!==undefined)update=update.eq("price",base.price);
    const { data:updated,error } = await update.select("id").maybeSingle();
    if(!error&&!updated)throw new HttpError(409,"Le produit a changé pendant la confirmation. Actualisez le brouillon.");
    if (error) throw new HttpError(500, `Mise à jour impossible : ${error.message}`);

    /* Vérification RÉELLE après écriture : on ne suppose jamais le succès. */
    const { data: check } = await ctx.supabase
      .from("products")
      .select("id, name, price, stock, is_active")
      .eq("id", productId)
      .maybeSingle();

    if (!check) throw new HttpError(500, "La modification n'a pas été enregistrée.");

    /* Les visuels ajoutés rejoignent la galerie (même best-effort qu'à la création). */
    await registerMissingMedia(ctx, sellerId, productId, images);

    return {
      message:
        `Produit mis à jour : « ${String((check as { name: string }).name)} » — ` +
        `${Math.round(Number((check as { price: number }).price))} FCFA, ` +
        `stock ${Math.round(Number((check as { stock: number }).stock))}.`,
      payload: {
        productId,
        productName: String((check as { name: string }).name),
        price: Number((check as { price: number }).price),
        stock: Number((check as { stock: number }).stock),
        isActive: (check as { is_active: boolean }).is_active === true,
        updated: true,
      },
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

  /* GALERIE : le produit doit avoir ses visuels dans `product_media`, sinon le
     mobile et le formulaire vendeur n'en affichent qu'un seul. */
  await registerMissingMedia(ctx, sellerId, String(created.id), images);

  return {
    message: `Produit publié : ${created.name}.`,
    payload: {
      productId: String(created.id),
      productName: String(created.name),
      created: true,
      /*
       * CARTE RENVOYÉE AU CLIENT : le produit publié s'affiche IMMÉDIATEMENT dans
       * la conversation (image, prix, stock réels), sans quitter l'application.
       */
      card: {
        id: String(created.id),
        name: String(created.name),
        price: Number(values.price ?? 0),
        priceLabel: `${Math.round(Number(values.price ?? 0)).toLocaleString("fr-FR")} FCFA`,
        oldPrice: Number(values.old_price ?? 0) || 0,
        stock: Math.round(Number(values.stock ?? 0)),
        available: Number(values.stock ?? 0) > 0,
        category: (values.category as string | null) ?? null,
        image: imageUrl,
        images,
        url: `/marketplace/product/${String(created.id)}`,
      },
    },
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

/**
 * VARIANTES : ajoute / met à jour les combinaisons d'un produit du vendeur.
 * Un ajout ne supprime jamais les variantes existantes (mode "merge").
 */
async function applyVariantsAction(
  ctx: SessionContext,
  payload: Record<string, unknown>,
): Promise<ExecutionResult> {
  const sellerId = requireSellerContext(ctx);
  const productId = String(payload.productId ?? "").trim();
  if (!productId) throw new HttpError(400, "Produit manquant pour les variantes.");

  /* Propriété vérifiée AVANT toute écriture. */
  const { data: existing } = await ctx.supabase
    .from("products")
    .select("id, seller_id, name")
    .eq("id", productId)
    .maybeSingle();

  if (!existing || String((existing as { seller_id: string }).seller_id) !== sellerId) {
    throw new HttpError(404, "Produit introuvable sur votre boutique.");
  }

  const attributes = sanitizeAttributes(payload.attributes);
  const result = await applyVariantPlan(ctx.supabase, productId, attributes, {
    mode: payload.mode === "replace" ? "replace" : "merge",
    stockBySignature:
      payload.stockBySignature && typeof payload.stockBySignature === "object"
        ? (payload.stockBySignature as Record<string, number>)
        : undefined,
    priceBySignature:
      payload.priceBySignature && typeof payload.priceBySignature === "object"
        ? (payload.priceBySignature as Record<string, number>)
        : undefined,
    disableSignatures: Array.isArray(payload.disableSignatures)
      ? (payload.disableSignatures as string[])
      : undefined,
  });

  const name = String((existing as { name: string }).name);
  return {
    message:
      `Variantes enregistrées pour « ${name} » : ${result.created} créée(s), ` +
      `${result.updated} mise(s) à jour` +
      (result.disabled > 0 ? `, ${result.disabled} désactivée(s)` : "") +
      (result.totalStock !== null ? ` — stock total ${result.totalStock}.` : "."),
    payload: {
      productId,
      productName: name,
      variants: result.variants,
      totalStock: result.totalStock,
      updated: true,
    },
  };
}

/** Exécute une action approuvée. Le nom d'outil a déjà été validé par le service. */
export async function executeApprovedAction(
  ctx: SessionContext,
  tool: string,
  payload: Record<string, unknown>,
): Promise<ExecutionResult> {
  if (tool === draftTool) return saveProposal(ctx,payload);
  if (tool === "products.publish") return publishProduct(ctx, payload);
  if (tool === "products.variants") return applyVariantsAction(ctx, payload);
  if (tool === "chat.send") return sendChatMessage(ctx, payload);
  if (tool === "invoices.create") return createInvoiceAction(ctx, payload);

  throw new HttpError(
    409,
    "Cette action n'est pas exécutable par IBX AI (opération financière ou inconnue).",
    { code: "action_not_allowed" },
  );
}

/** Outils d'écriture autorisés (liste blanche explicite). */
export const WRITE_TOOLS: readonly string[] = [
  draftTool,
  "products.publish",
  "products.variants",
  "chat.send",
  "invoices.create",
];

