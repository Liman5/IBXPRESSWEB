/**
 * IBXpress – Agent ASSISTANT VENDEUR (SERVEUR UNIQUEMENT).
 *
 * L'IA répond à partir des données RÉELLES de la boutique connectée : produits,
 * vues, commandes, unités vendues, ruptures, note moyenne. Aucun chiffre n'est
 * simulé ; un indicateur que la plateforme ne sait pas encore fournir est
 * explicitement listé comme indisponible, pour que le modèle ne l'invente pas.
 *
 * SÉCURITÉ : le `sellerId` vient de la SESSION, jamais du corps de la requête.
 */

import { AI_TASKS, type AiStatus, type AiSurface } from "../constants";
import { runAiTask } from "../facade";
import { sanitizeModelText } from "../promptGuards";
import type { AiServiceClient } from "../types";

/** Statuts où la vente est acquise (mêmes définitions que le tableau de bord web). */
const REVENUE_STATUSES = [
  "paid",
  "preparing",
  "processing",
  "shipped",
  "in_delivery",
  "delivered",
  "confirmed",
];

export interface SellerFacts {
  shopName: string | null;
  totalProducts: number;
  activeProducts: number;
  outOfStock: number;
  /** Vues cumulées des produits (compteur réel `products.views_count`). */
  views: number | null;
  unitsSold: number;
  /** Chiffre d'affaires des lignes du vendeur, statuts « vente acquise ». */
  revenue: number | null;
  ordersCount: number;
  pendingOrders: number;
  /** Note moyenne des avis réels, ou `null` s'il n'y a aucun avis. */
  rating: number | null;
  /** Rapport commandes / vues (définition donnée au modèle, jamais un « taux » inventé). */
  ordersPerView: number | null;
  topProducts: { name: string; sold: number; views: number | null; stock: number }[];
  /** Indicateurs NON disponibles : annoncés, jamais devinés. */
  unavailable: string[];
}

function num(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Consigne système : ne parler QUE des chiffres fournis. */
export function sellerSystemPrompt(): string {
  return [
    "Tu es l'assistant du vendeur d'une boutique IBXpress.",
    "Tu réponds EXCLUSIVEMENT à partir des chiffres fournis dans le contexte.",
    "Règles strictes :",
    "- si un chiffre n'est pas dans le contexte, dis qu'il n'est pas disponible : ne l'estime jamais ;",
    "- ne compare pas la boutique à d'autres boutiques (aucune donnée concurrente n'est fournie) ;",
    "- donne au maximum 3 conseils concrets et vérifiables, tirés des chiffres fournis ;",
    "- pas de promesse de résultat, pas de chiffre inventé, pas d'emoji.",
    "Réponds dans la langue de l’utilisateur, en 5 phrases maximum.",
  ].join("\n");
}

/** Contexte chiffré injecté dans la demande (lisible et vérifiable par le vendeur). */
export function formatSellerFacts(facts: SellerFacts): string {
  const lines: string[] = [];

  lines.push(`Boutique : ${facts.shopName ?? "nom non renseigné"}`);
  lines.push(
    `Produits : ${facts.totalProducts} au total, ${facts.activeProducts} publiés, ${facts.outOfStock} en rupture.`,
  );
  lines.push(`Vues cumulées des produits : ${facts.views === null ? "non disponible" : facts.views}.`);
  lines.push(`Commandes : ${facts.ordersCount} au total, dont ${facts.pendingOrders} en attente.`);
  lines.push(`Unités vendues (statuts de vente acquise) : ${facts.unitsSold}.`);
  lines.push(
    `Chiffre d'affaires (mêmes statuts) : ${facts.revenue === null ? "non disponible" : facts.revenue} FCFA.`,
  );
  lines.push(
    `Note moyenne des avis : ${facts.rating === null ? "aucun avis pour l'instant" : `${facts.rating.toFixed(2)}/5`}.`,
  );
  lines.push(
    `Commandes par vue : ${
      facts.ordersPerView === null
        ? "non calculable (vues indisponibles)"
        : facts.ordersPerView.toFixed(4)
    } — c'est le nombre de commandes divisé par les vues cumulées, pas un taux de conversion officiel.`,
  );

  if (facts.topProducts.length > 0) {
    lines.push("Produits les plus vendus :");
    for (const product of facts.topProducts) {
      lines.push(
        `- ${product.name} : ${product.sold} vendu(s), ${
          product.views === null ? "vues inconnues" : `${product.views} vue(s)`
        }, stock ${product.stock}.`,
      );
    }
  }

  if (facts.unavailable.length > 0) {
    lines.push(
      `Indicateurs NON disponibles sur IBXpress aujourd'hui : ${facts.unavailable.join(", ")}.`,
    );
  }

  return lines.join("\n");
}

/**
 * Lit les chiffres RÉELS de la boutique.
 *
 * Une table indisponible ne fait pas échouer la lecture : l'indicateur devient
 * `null` (ou la valeur reste calculable) et il est annoncé comme non disponible.
 */
export async function loadSellerFacts(
  supabase: AiServiceClient,
  sellerId: string,
  options: { topLimit?: number } = {},
): Promise<SellerFacts> {
  const unavailable: string[] = ["ajouts au panier par produit", "visiteurs uniques"];

  const productsRes = await supabase
    .from("products")
    .select("id, name, price, stock, sold, views_count, is_active")
    .eq("seller_id", sellerId);

  const products = (productsRes?.error ? [] : (productsRes?.data ?? [])) as Record<string, unknown>[];
  const productIds = products.map((row) => String(row.id));

  if (productsRes?.error) unavailable.push("vues des produits");
  const views = productsRes?.error
    ? null
    : products.reduce((sum, row) => sum + num(row.views_count), 0);

  const itemsRes = await supabase
    .from("order_items")
    .select("order_id, product_id, quantity, total_price")
    .eq("seller_id", sellerId);

  const items = (itemsRes?.error ? [] : (itemsRes?.data ?? [])) as Record<string, unknown>[];
  const orderIds = [...new Set(items.map((row) => String(row.order_id)).filter((id) => id.length > 0))];

  let statusByOrder = new Map<string, string>();
  if (orderIds.length > 0) {
    const ordersRes = await supabase.from("orders").select("id, status").in("id", orderIds);
    if (!ordersRes?.error) {
      statusByOrder = new Map(
        ((ordersRes?.data ?? []) as Record<string, unknown>[]).map((row) => [
          String(row.id),
          String(row.status ?? ""),
        ]),
      );
    } else {
      unavailable.push("statuts de commande");
    }
  }

  let unitsSold = 0;
  let revenue = 0;

  for (const item of items) {
    const status = statusByOrder.get(String(item.order_id)) ?? "";
    if (!REVENUE_STATUSES.includes(status)) continue;
    unitsSold += num(item.quantity);
    revenue += num(item.total_price);
  }

  const ordersCount = orderIds.length;
  const pendingOrders = orderIds.filter((orderId) =>
    ["pending", "confirmed"].includes(statusByOrder.get(orderId) ?? ""),
  ).length;

  let rating: number | null = null;
  if (productIds.length > 0) {
    const reviewsRes = await supabase.from("reviews").select("rating").in("product_id", productIds);
    if (reviewsRes?.error) unavailable.push("note des avis");
    const ratings = ((reviewsRes?.data ?? []) as Record<string, unknown>[])
      .map((row) => num(row.rating))
      .filter((value) => value > 0);
    if (ratings.length > 0) {
      rating = ratings.reduce((sum, value) => sum + value, 0) / ratings.length;
    }
  }

  const topLimit = Math.max(1, Math.trunc(options.topLimit ?? 5));
  const topProducts = products
    .map((row) => ({
      name: String(row.name ?? "produit sans nom"),
      sold: num(row.sold),
      views: productsRes?.error ? null : num(row.views_count),
      stock: num(row.stock),
    }))
    .sort((a, b) => b.sold - a.sold)
    .slice(0, topLimit);

  const shopRes = await supabase.from("seller_profiles").select("shop_name").eq("id", sellerId).maybeSingle();
  const shopName = shopRes?.error ? null : ((shopRes?.data?.shop_name as string | undefined) ?? null);

  return {
    shopName,
    totalProducts: products.length,
    activeProducts: products.filter((row) => row.is_active !== false).length,
    outOfStock: products.filter((row) => num(row.stock) <= 0).length,
    views,
    unitsSold,
    revenue: itemsRes?.error ? null : revenue,
    ordersCount,
    pendingOrders,
    rating,
    ordersPerView: views !== null && views > 0 ? ordersCount / views : null,
    topProducts,
    unavailable,
  };
}

/**
 * Répond à une question du vendeur à partir de ses données réelles.
 * Le contexte chiffré est renvoyé avec la réponse : le vendeur peut vérifier.
 */
export async function askSellerAssistant(input: {
  supabase: AiServiceClient;
  sellerId: string;
  question: string;
  userId?: string | null;
  surface?: AiSurface;
}): Promise<{
  ok: boolean;
  status: AiStatus;
  text: string | null;
  reason: string;
  facts: SellerFacts;
  provider: string | null;
  model: string | null;
  costUsd: number | null;
}> {
  const facts = await loadSellerFacts(input.supabase, input.sellerId);
  const question = sanitizeModelText(input.question, 500) ?? "";

  const result = await runAiTask({
    task: AI_TASKS.SELLER_ASSISTANT,
    text: [
      "Contexte chiffré de MA boutique :",
      formatSellerFacts(facts),
      "",
      `Question du vendeur : ${question.length > 0 ? question : "Comment va ma boutique ?"}`,
    ].join("\n"),
    system: sellerSystemPrompt(),
    supabase: input.supabase,
    userId: input.userId ?? null,
    surface: input.surface,
    maxOutputTokens: 600,
  });

  return {
    ok: result.ok,
    status: result.status,
    text: result.text,
    reason: result.reason,
    facts,
    provider: result.provider,
    model: result.model,
    costUsd: result.costUsd,
  };
}

