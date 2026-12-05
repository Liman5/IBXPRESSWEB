/**
 * IBXpress – Agent RECHERCHE : texte et PHOTO (SERVEUR UNIQUEMENT).
 *
 * Le modèle ne fournit QUE des filtres (mots, prix maximum, catégorie) ; les
 * produits viennent TOUJOURS du catalogue réel. Si rien ne correspond, la réponse
 * est « aucun résultat » — jamais une liste inventée.
 *
 * Sans IA configurée, la recherche fonctionne quand même : les filtres sont
 * déduits du texte (« moins de 30 000 FCFA », mots significatifs), et le résultat
 * dit clairement si l'IA a été utilisée.
 */

import { AI_REASONS, AI_TASKS, type AiStatus, type AiSurface } from "../constants";
import { isVectorSearchEnabled, searchSimilarProducts } from "../embeddings";
import { runAiTask } from "../facade";
import { parseJsonObject } from "../promptGuards";
import {
  loadProductsByIds,
  searchCatalogProducts,
  type CatalogProductView,
  type CatalogServiceClient,
} from "../../products/catalogSearchService";
import {
  buildSearchFilters,
  describeFilters,
  passesHardConstraints,
  type CatalogSearchFilters,
} from "../../products/searchFilters";

/** Mode de recherche réellement utilisé pour servir la demande. */
export type SearchMode = "vectors" | "keywords";

export interface SearchAgentInput {
  supabase: CatalogServiceClient;
  /** Demande en langage naturel (« chaussures Nike noires homme < 30 000 »). */
  query: string;
  userId?: string | null;
  surface?: AiSurface;
  /** Photo à analyser (recherche par photo). */
  image?: { mimeType: string; dataBase64: string } | null;
}

export interface SearchAgentResult {
  ok: boolean;
  /** Filtres réellement appliqués : inspectables par l'utilisateur. */
  filters: CatalogSearchFilters;
  summary: string;
  products: CatalogProductView[];
  found: number;
  truncated: boolean;
  /** Mode RÉELLEMENT utilisé : proximité sémantique ou mots-clés. */
  searchMode: SearchMode;
  /** Pourquoi ce mode — et pourquoi l'autre n'a pas servi. Toujours lisible. */
  modeReason: string;
  /** Ce que l'IA a réellement fait (jamais présenté comme indispensable). */
  ai: {
    used: boolean;
    status: AiStatus | null;
    provider: string | null;
    model: string | null;
    reason: string;
  };
  reason: string;
}

/** Consigne système : produire des FILTRES, jamais des produits. */
export function searchSystemPrompt(hasImage: boolean): string {
  return [
    "Tu transformes une demande d'acheteur en FILTRES de recherche pour un catalogue.",
    hasImage
      ? "Observe d'abord la photo : décris ce qui est RÉELLEMENT visible (type d'objet, couleur dominante, style)."
      : "Appuie-toi uniquement sur le texte de la demande.",
    "Réponds UNIQUEMENT par un objet JSON, sans texte autour :",
    '{"keywords":["..."],"minPrice":null,"maxPrice":null,"category":null,"inStockOnly":false,"sort":"pertinence"}',
    "Règles :",
    "- `keywords` : 1 à 6 mots simples (marque, type d'objet, couleur, genre). Jamais de phrase.",
    "- N'invente AUCUN détail absent : sans marque ni couleur indiquée, ne les mets pas.",
    "- `maxPrice` : nombre en FCFA si un budget maximum est exprimé, sinon null.",
    "- `category` : seulement si une catégorie est explicitement nommée, sinon null.",
    "- Tu ne proposes JAMAIS de produits, de prix ni de noms de boutiques.",
  ].join("\n");
}

/** Demande envoyée au modèle (le texte de l'utilisateur, tel quel). */
export function buildSearchUserPrompt(query: string): string {
  const trimmed = String(query ?? "").trim();
  return trimmed.length > 0
    ? `Demande de l'acheteur : ${trimmed}`
    : "L'acheteur n'a rien écrit : déduis les mots-clés de la photo uniquement.";
}

/**
 * Comprend la demande puis cherche dans le catalogue RÉEL.
 *
 * L'IA est un ACCÉLÉRATEUR, pas une dépendance : coupée, sans clé ou en panne, la
 * recherche déterministe prend le relais et le motif est renvoyé dans `ai.reason`.
 */
export async function searchProductsWithAi(input: SearchAgentInput): Promise<SearchAgentResult> {
  const query = typeof input.query === "string" ? input.query.trim() : "";
  const hasImage = Boolean(input.image && input.image.dataBase64.length > 0);

  // 1) Filtres déterministes : toujours disponibles, même sans IA.
  let filters = buildSearchFilters(null, query);
  let ai: SearchAgentResult["ai"] = {
    used: false,
    status: null,
    provider: null,
    model: null,
    reason: "",
  };

  // 2) L'IA précise la demande (texte ou photo) : elle ne choisit pas les produits.
  const understood = await runAiTask({
    task: hasImage ? AI_TASKS.SEARCH_PHOTO : AI_TASKS.SEARCH,
    text: buildSearchUserPrompt(query),
    system: searchSystemPrompt(hasImage),
    supabase: input.supabase as unknown as never,
    userId: input.userId ?? null,
    surface: input.surface,
    image: input.image ?? null,
    maxOutputTokens: 500,
  });

  if (understood.ok && understood.text) {
    const parsed = parseJsonObject(understood.text);
    if (parsed.ok) {
      filters = buildSearchFilters(parsed.value, query);
      ai = {
        used: true,
        status: understood.status,
        provider: understood.provider,
        model: understood.model,
        reason: "",
      };
    } else {
      ai = {
        used: false,
        status: understood.status,
        provider: understood.provider,
        model: understood.model,
        reason: `Lecture de la demande impossible (${parsed.reason}) : recherche sur le texte brut.`,
      };
    }
  } else {
    ai = {
      used: false,
      status: understood.status,
      provider: understood.provider,
      model: understood.model,
      reason: understood.reason || AI_REASONS.NO_PROVIDER,
    };
  }

  // 3) Recherche : proximité sémantique si elle est activée ET alimentée, sinon
  //    mots-clés. Dans les deux cas, seuls des produits RÉELS sont renvoyés.
  const resolved = await resolveCatalogResults({
    supabase: input.supabase,
    filters,
    query,
    userId: input.userId ?? null,
  });

  const summary = describeFilters(filters);
  const reason =
    resolved.reason ||
    (resolved.products.length === 0
      ? "Aucun produit du catalogue IBXpress ne correspond à cette recherche."
      : "");

  return {
    ok: resolved.products.length > 0,
    filters,
    summary,
    products: resolved.products,
    found: resolved.products.length,
    truncated: resolved.truncated,
    ai,
    searchMode: resolved.mode,
    modeReason: resolved.modeReason,
    reason,
  };
}

/**
 * Texte envoyé à l'index vectoriel (PUR, testable).
 *
 * On préfère la DEMANDE TELLE QUELLE — elle porte le sens (« fauteuil bleu pour
 * le salon ») — aux mots-clés extraits, qui l'appauvrissent.
 */
export function buildVectorQuery(input: { query: string; keywords: readonly string[] }): string {
  const query = String(input.query ?? "").trim();
  if (query.length > 0) return query;
  return input.keywords.join(" ").trim();
}

interface ResolvedResults {
  products: CatalogProductView[];
  mode: SearchMode;
  modeReason: string;
  truncated: boolean;
  reason: string;
}

/**
 * Choisit les produits réellement renvoyés.
 *
 * RÈGLE : la proximité sémantique n'est tentée que si elle est activée ET que
 * l'agent peut l'interroger ; si elle ne rend rien (index vide ou partiel), la
 * recherche par mots-clés prend le relais et le motif est CONSERVÉ. On ne perd
 * donc jamais un produit réel parce que l'index était incomplet.
 */
async function resolveCatalogResults(input: {
  supabase: CatalogServiceClient;
  filters: CatalogSearchFilters;
  query: string;
  userId: string | null;
}): Promise<ResolvedResults> {
  const vectorEnabled = isVectorSearchEnabled(process.env as Record<string, string | undefined>);
  const vectorQuery = buildVectorQuery({ query: input.query, keywords: input.filters.keywords });

  if (vectorEnabled && vectorQuery.length > 0 && input.supabase.rpc) {
    const similar = await searchSimilarProducts({
      supabase: input.supabase,
      text: vectorQuery,
      limit: input.filters.limit,
      userId: input.userId,
    });

    if (similar.ok && similar.hits.length > 0) {
      const products = await loadProductsByIds(
        input.supabase,
        similar.hits.map((hit) => hit.productId),
      );
      // Budget et disponibilité restent des contraintes DURES, même en similarité.
      const allowed = products.filter((product) => passesHardConstraints(product, input.filters));

      if (allowed.length > 0) {
        return {
          products: allowed,
          mode: "vectors",
          modeReason: `Sélection par proximité sémantique : ${allowed.length} produit(s) réel(s) du catalogue.`,
          truncated: false,
          reason: "",
        };
      }

      const keywordResult = await searchCatalogProducts(input.supabase, input.filters);
      return {
        products: keywordResult.products,
        mode: "keywords",
        modeReason:
          "Proximité sémantique : des produits approchaient mais ont été écartés par le prix ou le stock demandés. Recherche par mots-clés appliquée.",
        truncated: keywordResult.truncated,
        reason: keywordResult.reason,
      };
    }

    const keywordResult = await searchCatalogProducts(input.supabase, input.filters);
    return {
      products: keywordResult.products,
      mode: "keywords",
      modeReason:
        similar.reason ||
        "Proximité sémantique sans résultat (index vide ou incomplet) : recherche par mots-clés appliquée.",
      truncated: keywordResult.truncated,
      reason: keywordResult.reason,
    };
  }

  const keywordResult = await searchCatalogProducts(input.supabase, input.filters);
  return {
    products: keywordResult.products,
    mode: "keywords",
    modeReason: vectorEnabled
      ? "Recherche par mots-clés : aucun texte exploitable pour la proximité sémantique."
      : "Recherche par mots-clés : index vectoriel désactivé (IBX_AI_VECTOR_SEARCH=0).",
    truncated: keywordResult.truncated,
    reason: keywordResult.reason,
  };
}
