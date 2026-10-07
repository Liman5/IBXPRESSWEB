/**
 * IBXpress – IBX AI Core : INDEX VECTORIEL (SERVEUR UNIQUEMENT).
 *
 * La recherche par photo lit une image puis cherche par mots-clés. L'index
 * vectoriel permet de chercher un SENS (« ce fauteuil bleu » ≈ « chaise navy »).
 *
 * CE QUI EST LIVRÉ (et rien de plus) : de quoi INDEXER des PRODUITS RÉELS et
 * comparer des vecteurs. Rien n'est indexé automatiquement : tant que l'index est
 * vide, la recherche par mots-clés reste la seule utilisée, et l'interface le dit.
 *
 * GOUVERNANCE : ces appels respectent les MÊMES réglages (interrupteur, plafonds)
 * et le MÊME journal que le reste de l'AI Core. Un index qui coûte de l'argent
 * doit être aussi traçable qu'une traduction.
 */

import { AI_CAPABILITIES, AI_ENV, AI_REASONS, type AiProviderName, type AiStatus } from "./constants";
import { fnv1a32, normalizeTextForCache } from "./cache";
import { checkAiBudget } from "./costGuard";
import { loadAiSpendContext, recordAiUsage } from "./meter";
import { estimateCost } from "./pricing";
import { getProviderAdapter, listProviderAvailability } from "./providers/registry";
import { isMissingAiTable, loadAiPrices, loadAiSettings } from "./settingsService";
import type { AiServiceClient } from "./types";

/** Tâche journalisée pour l'indexation (visible dans le Centre de contrôle). */
export const EMBEDDING_TASK = "embedding";

export interface EmbeddableProduct {
  id: string;
  name: string;
  description?: string | null;
  category?: string | null;
}

/**
 * Texte réellement vectorisé (PUR, testable).
 *
 * On n'envoie QUE ce que la fiche contient : aucun mot-clé ajouté « pour aider le
 * modèle ». Un vecteur construit sur des données inventées rendrait la recherche
 * flatteuse et fausse.
 */
export function productEmbeddingText(product: EmbeddableProduct): string {
  const name = String(product.name ?? "").trim();
  const category = String(product.category ?? "").trim();
  const description = String(product.description ?? "").replace(/\s+/g, " ").trim().slice(0, 600);

  return [name, category ? `Catégorie : ${category}` : "", description]
    .filter((line) => line.length > 0)
    .join("\n");
}

/** Empreinte du texte indexé : permet de NE PAS réindexer un produit inchangé. */
export function embeddingSourceHash(text: string): string {
  return fnv1a32(normalizeTextForCache(text));
}

/** Fournisseur capable de produire des vecteurs (configuré et autorisé). */
export function resolveEmbeddingProvider(settings: { enabledProviders: string[] }): {
  provider: AiProviderName;
  model: string;
} | null {
  for (const entry of listProviderAvailability()) {
    if (!entry.configured) continue;
    if (!entry.capabilities.includes(AI_CAPABILITIES.EMBED)) continue;
    if (
      settings.enabledProviders.length > 0 &&
      !settings.enabledProviders.includes(entry.provider)
    ) {
      continue;
    }
    const model = entry.models[AI_CAPABILITIES.EMBED];
    if (typeof model === "string" && model.length > 0) return { provider: entry.provider, model };
  }
  return null;
}

export interface EmbedTextsResult {
  ok: boolean;
  status: AiStatus;
  reason: string;
  vectors: number[][];
  provider: string | null;
  model: string | null;
  dimensions: number;
  costUsd: number | null;
}

const EMPTY_EMBED: EmbedTextsResult = {
  ok: false,
  status: "skipped",
  reason: "",
  vectors: [],
  provider: null,
  model: null,
  dimensions: 0,
  costUsd: null,
};

/** Vectorise une liste de textes, sous contrôle du budget et du journal. */
export async function embedTexts(input: {
  supabase: AiServiceClient;
  texts: readonly string[];
  userId?: string | null;
}): Promise<EmbedTextsResult> {
  const texts = (input.texts ?? [])
    .map((text) => String(text ?? "").trim())
    .filter((text) => text.length > 0);

  if (texts.length === 0) return { ...EMPTY_EMBED, reason: "Aucun texte à vectoriser." };

  const settingsState = await loadAiSettings(input.supabase);
  if (!settingsState.settings.enabled) return { ...EMPTY_EMBED, reason: AI_REASONS.DISABLED };

  const target = resolveEmbeddingProvider(settingsState.settings);
  if (!target) {
    return {
      ...EMPTY_EMBED,
      reason:
        "Aucun fournisseur ne produit de vecteurs : renseignez une clé API compatible (OpenAI ou Gemini).",
    };
  }

  const adapter = getProviderAdapter(target.provider);
  if (!adapter?.completeEmbedding) {
    return { ...EMPTY_EMBED, reason: `Le fournisseur ${target.provider} ne produit pas de vecteurs.` };
  }

  const { prices } = await loadAiPrices(input.supabase);
  const spend = await loadAiSpendContext(input.supabase, { userId: input.userId ?? null });
  const budget = checkAiBudget({
    settings: settingsState.settings,
    spent: {
      todayUsd: spend.todayUsd,
      monthUsd: spend.monthUsd,
      todayRequests: spend.todayRequests,
    },
    // Sans prix connu, le plafond ne peut pas être vérifié : on laisse passer, et
    // le coût restera « inconnu » dans le journal (jamais un 0 trompeur).
    projectedCostUsd: null,
    hasUser: Boolean(input.userId),
  });

  if (!budget.allowed) {
    await recordAiUsage(input.supabase, {
      task: EMBEDDING_TASK,
      provider: target.provider,
      model: target.model,
      status: "refused",
      reason: budget.reason,
      userId: input.userId ?? null,
      surface: "server",
      tokensIn: null,
      tokensOut: null,
      images: null,
      latencyMs: null,
      costEstimateUsd: null,
      cacheHit: false,
      requestId: null,
    });
    return {
      ...EMPTY_EMBED,
      status: "refused",
      reason: budget.reason,
      provider: target.provider,
      model: target.model,
    };
  }

  const call = await adapter.completeEmbedding({ model: target.model, texts });

  const cost = estimateCost(prices, {
    provider: target.provider,
    model: target.model,
    tokensIn: call.tokensIn,
    tokensOut: null,
    images: null,
  });

  await recordAiUsage(input.supabase, {
    task: EMBEDDING_TASK,
    provider: target.provider,
    model: target.model,
    status: call.status,
    reason: call.reason,
    userId: input.userId ?? null,
    surface: "server",
    tokensIn: call.tokensIn,
    tokensOut: null,
    images: null,
    latencyMs: call.latencyMs,
    costEstimateUsd: cost.costUsd,
    cacheHit: false,
    requestId: null,
  });

  return {
    ok: call.ok,
    status: call.status,
    reason: call.reason,
    vectors: call.vectors,
    provider: target.provider,
    model: target.model,
    dimensions: call.dimensions,
    costUsd: cost.costUsd,
  };
}

/** Vecteur -> littéral pgvector (`[0.1,0.2]`). Les valeurs non finies sont neutralisées. */
export function toPgVectorLiteral(vector: readonly number[]): string {
  return `[${vector.map((value) => (Number.isFinite(value) ? value : 0)).join(",")}]`;
}

export interface IndexProductsResult {
  ok: boolean;
  status: AiStatus;
  reason: string;
  /** Produits réellement (ré)indexés pendant cet appel. */
  indexed: number;
  /** Produits dont la fiche n'a pas changé : aucun appel payé pour eux. */
  unchanged: number;
  examined: number;
  provider: string | null;
  model: string | null;
  dimensions: number;
  costUsd: number | null;
  /** `true` quand la migration 78 n'est pas exécutée. */
  missingTable: boolean;
}

function embeddableFromRow(row: Record<string, unknown>): EmbeddableProduct {
  return {
    id: String(row.id),
    name: String(row.name ?? ""),
    description: (row.description as string | null) ?? null,
    category: (row.category as string | null) ?? null,
  };
}

/**
 * Indexe un LOT de produits RÉELS.
 *
 * Trois garanties :
 *   * seuls des produits existants et actifs sont indexés ;
 *   * un produit dont la fiche n'a pas changé n'est PAS repayé (empreinte) ;
 *   * un vecteur manquant annule l'écriture de ce produit (jamais un vecteur
 *     associé au mauvais produit).
 */
export async function indexProducts(input: {
  supabase: AiServiceClient;
  limit?: number;
  /**
   * Produits PRÉCIS à (ré)indexer. Sert à la réindexation automatique après
   * modification d'une fiche : on ne réindexe que ce qui a changé.
   */
  productIds?: readonly string[];
  userId?: string | null;
}): Promise<IndexProductsResult> {
  const requested = (input.productIds ?? [])
    .map((id) => String(id ?? "").trim())
    .filter((id) => id.length > 0);

  const limit = Math.max(1, Math.min(Math.trunc(input.limit ?? 25), 100));
  const base: IndexProductsResult = {
    ok: false,
    status: "skipped",
    reason: "",
    indexed: 0,
    unchanged: 0,
    examined: 0,
    provider: null,
    model: null,
    dimensions: 0,
    costUsd: null,
    missingTable: false,
  };

  const settingsState = await loadAiSettings(input.supabase);
  const target = resolveEmbeddingProvider(settingsState.settings);
  if (!target) {
    return {
      ...base,
      reason:
        "Aucun fournisseur ne produit de vecteurs : renseignez une clé API compatible, puis indexez.",
    };
  }

  let query = input.supabase
    .from("products")
    .select("id, name, description, category")
    .eq("is_active", true);

  if (requested.length > 0) {
    // Réindexation CIBLÉE : on ne touche qu'aux produits demandés.
    query = query.in("id", requested);
  } else {
    query = query.order("created_at", { ascending: false }).limit(limit);
  }

  const { data, error } = await query;

  if (error) {
    return {
      ...base,
      provider: target.provider,
      model: target.model,
      reason: "Catalogue illisible : réessayez.",
    };
  }

  const products = (data ?? []) as Record<string, unknown>[];
  if (products.length === 0) {
    return {
      ...base,
      ok: true,
      status: "ok",
      provider: target.provider,
      model: target.model,
      reason: "Aucun produit actif à indexer.",
    };
  }

  const ids = products.map((row) => String(row.id));
  const { data: existing, error: existingError } = await input.supabase
    .from("ai_embeddings")
    .select("product_id, source_hash")
    .eq("provider", target.provider)
    .eq("model", target.model)
    .in("product_id", ids);

  if (existingError && isMissingAiTable(existingError)) {
    return {
      ...base,
      provider: target.provider,
      model: target.model,
      missingTable: true,
      reason: "Exécutez prisma/sql/78_ai_embeddings.sql pour activer l'index vectoriel.",
    };
  }
  if (existingError) {
    return {
      ...base,
      provider: target.provider,
      model: target.model,
      reason: "Index illisible : vérifiez la migration 78.",
    };
  }

  const hashes = new Map<string, string>(
    ((existing ?? []) as Record<string, unknown>[]).map((row) => [
      String(row.product_id),
      String(row.source_hash ?? ""),
    ]),
  );

  const pending = products.filter(
    (row) => hashes.get(String(row.id)) !== embeddingSourceHash(productEmbeddingText(embeddableFromRow(row))),
  );
  const unchanged = products.length - pending.length;

  if (pending.length === 0) {
    return {
      ...base,
      ok: true,
      status: "ok",
      provider: target.provider,
      model: target.model,
      unchanged,
      examined: products.length,
      reason: "Tous les produits examinés sont déjà à jour : aucun appel payé.",
    };
  }

  const texts = pending.map((row) => productEmbeddingText(embeddableFromRow(row)));
  const embedded = await embedTexts({
    supabase: input.supabase,
    texts,
    userId: input.userId ?? null,
  });

  if (!embedded.ok) {
    return {
      ...base,
      status: embedded.status,
      provider: embedded.provider ?? target.provider,
      model: embedded.model ?? target.model,
      unchanged,
      examined: products.length,
      costUsd: embedded.costUsd,
      reason: embedded.reason,
    };
  }

  let indexed = 0;
  for (let index = 0; index < pending.length; index += 1) {
    const vector = embedded.vectors[index];
    if (!vector || vector.length === 0) continue;

    const { error: upsertError } = await input.supabase.from("ai_embeddings").upsert(
      {
        product_id: String(pending[index].id),
        provider: target.provider,
        model: target.model,
        dimensions: vector.length,
        embedding: toPgVectorLiteral(vector),
        source_hash: embeddingSourceHash(texts[index] ?? ""),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "product_id,provider,model" },
    );

    if (!upsertError) indexed += 1;
  }

  return {
    ok: indexed > 0,
    status: indexed > 0 ? "ok" : "failed",
    indexed,
    unchanged,
    examined: products.length,
    provider: embedded.provider,
    model: embedded.model,
    dimensions: embedded.dimensions,
    costUsd: embedded.costUsd,
    missingTable: false,
    reason:
      indexed > 0
        ? ""
        : "Aucun vecteur n'a pu être enregistré : vérifiez la migration 78 et réessayez.",
  };
}

/**
 * La recherche par similarite est-elle activee ? (PUR : l'environnement est
 * fourni par l'appelant, jamais lu ici.)
 *
 * Desactivee par defaut : tant que l'index n'est pas alimente, la recherche par
 * mots-cles reste la seule verite. Activer une recherche qui ne trouverait rien
 * ferait perdre des produits reels — ce serait moins honnete, pas plus moderne.
 */
export function isVectorSearchEnabled(env: Record<string, string | undefined> = {}): boolean {
  const raw = env[AI_ENV.VECTOR_SEARCH];
  if (typeof raw !== "string") return false;
  return ["1", "true", "yes", "oui", "on"].includes(raw.trim().toLowerCase());
}

export interface SimilarProductHit {
  productId: string;
  /** Similarite renvoyee par la base (plus grand = plus proche). */
  similarity: number;
}

export interface SimilarSearchResult {
  ok: boolean;
  status: AiStatus;
  reason: string;
  hits: SimilarProductHit[];
}

/**
 * Produits les plus proches d'un texte, via l'index vectoriel.
 *
 * Ne renvoie QUE des produits deja indexes, donc REELS. Aucune similarite n'est
 * inventee : le score vient de la fonction SQL `match_ai_embeddings`.
 */
export async function searchSimilarProducts(input: {
  supabase: AiServiceClient;
  text: string;
  limit?: number;
  minScore?: number;
  userId?: string | null;
}): Promise<SimilarSearchResult> {
  const text = String(input.text ?? "").trim();
  if (text.length === 0) {
    return { ok: false, status: "skipped", reason: "Aucun texte à comparer.", hits: [] };
  }

  const embedded = await embedTexts({
    supabase: input.supabase,
    texts: [text],
    userId: input.userId ?? null,
  });

  const vector = embedded.vectors[0];
  if (!embedded.ok || !vector || !embedded.provider || !embedded.model) {
    return { ok: false, status: embedded.status, reason: embedded.reason, hits: [] };
  }

  // `rpc` est facultatif dans le contrat : on le lie explicitement (certains
  // clients PostgREST perdent `this` si la méthode est détachée de son objet).
  const rpc = input.supabase.rpc?.bind(input.supabase);
  if (!rpc) {
    return {
      ok: false,
      status: "skipped",
      reason: "La recherche par similarité n'est pas disponible sur ce client.",
      hits: [],
    };
  }

  const { data, error } = await rpc("match_ai_embeddings", {
    p_embedding: toPgVectorLiteral(vector),
    p_dimensions: vector.length,
    p_provider: embedded.provider,
    p_model: embedded.model,
    p_limit: Math.max(1, Math.min(Math.trunc(input.limit ?? 20), 50)),
    p_min_score: typeof input.minScore === "number" ? input.minScore : 0.2,
  });

  if (error) {
    if (isMissingAiTable(error)) {
      return {
        ok: false,
        status: "skipped",
        reason: "L'index vectoriel n'est pas installé (migration 78) : recherche par mots-clés.",
        hits: [],
      };
    }
    return {
      ok: false,
      status: "failed",
      reason: `Recherche par similarité indisponible : ${error.message ?? "erreur"}.`,
      hits: [],
    };
  }

  const hits = ((data ?? []) as Record<string, unknown>[])
    .map((row) => ({
      productId: String(row.product_id ?? ""),
      similarity: Number(row.similarity ?? 0),
    }))
    .filter((hit) => hit.productId.length > 0 && Number.isFinite(hit.similarity));

  return {
    ok: hits.length > 0,
    status: "ok",
    reason: hits.length === 0 ? "Aucun produit indexé ne correspond à cette recherche." : "",
    hits,
  };
}

export interface EmbeddingStatus {
  /** `true` quand la migration 78 n'est pas exécutée. */
  missingTable: boolean;
  /** Produits actifs du catalogue, donc indexables. */
  indexable: number;
  /** Vecteurs déjà enregistrés pour le moteur courant. */
  indexed: number;
  provider: string | null;
  model: string | null;
  reason: string;
}

/** État de l'index, pour l'administration (aucune donnée inventée). */
export async function loadEmbeddingStatus(supabase: AiServiceClient): Promise<EmbeddingStatus> {
  const { count: indexable, error: productsError } = await supabase
    .from("products")
    .select("id", { count: "exact", head: true })
    .eq("is_active", true);

  const settingsState = await loadAiSettings(supabase);
  const target = resolveEmbeddingProvider(settingsState.settings);
  const indexableCount = productsError ? 0 : Number(indexable ?? 0);

  if (!target) {
    return {
      missingTable: false,
      indexable: indexableCount,
      indexed: 0,
      provider: null,
      model: null,
      reason: "Aucun fournisseur ne produit de vecteurs : renseignez une clé API compatible.",
    };
  }

  const { count: indexed, error } = await supabase
    .from("ai_embeddings")
    .select("product_id", { count: "exact", head: true })
    .eq("provider", target.provider)
    .eq("model", target.model);

  if (error && isMissingAiTable(error)) {
    return {
      missingTable: true,
      indexable: indexableCount,
      indexed: 0,
      provider: target.provider,
      model: target.model,
      reason: "Exécutez prisma/sql/78_ai_embeddings.sql pour activer l'index vectoriel.",
    };
  }

  return {
    missingTable: false,
    indexable: indexableCount,
    indexed: error ? 0 : Number(indexed ?? 0),
    provider: target.provider,
    model: target.model,
    reason: error ? "Index illisible : vérifiez la migration 78." : "",
  };
}


