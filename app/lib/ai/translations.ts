/**
 * IBXpress – IBX AI Core : TRADUCTION a la demande (SERVEUR UNIQUEMENT).
 *
 * Le lot 1 livre cette fonction de bout en bout : elle traverse TOUT le socle
 * (reglages, routage, budget, appel, cout, journal, cache) et sert donc de preuve
 * que l'AI Core fonctionne. Les autres agents se brancheront sur `runAiTask` de la
 * meme maniere, sans rien reimplementer.
 *
 * DEUX CHOIX ASSUMES
 *   1. La traduction est DEMANDEE, jamais automatique : c'est la personne qui
 *      appuie sur « Traduire ». Cela evite de payer chaque message du chat.
 *   2. Un texte deja dans la langue demandee n'entraine AUCUN appel : on le dit.
 */

import {
  AI_LANGUAGE_CODES,
  AI_REASONS,
  AI_STATUS,
  AI_TASKS,
  isAiLanguageCode,
  languageLabel,
  type AiStatus,
  type AiSurface,
} from "./constants";
import { translationCacheKey } from "./cache";
import { runAiTask } from "./facade";
import { isIdenticalToSource } from "./promptGuards";
import { listProviderAvailability } from "./providers/registry";
import { routeAiTask } from "./router";
import { isMissingAiTable, loadAiSettings } from "./settingsService";
import type { AiServiceClient } from "./types";

export interface TranslateInput {
  supabase: AiServiceClient;
  text: string;
  /** Langue voulue (« fr », « en »). */
  target: string;
  /** Langue de depart, si elle est connue (facultatif). */
  source?: string | null;
  userId?: string | null;
  surface?: AiSurface;
}

export interface TranslateResult {
  ok: boolean;
  status: AiStatus;
  /** Langue demandee (code + libelle lisible). */
  language: { code: string; label: string };
  /** Traduction, ou `null` quand rien n'a pu etre produit. */
  translation: string | null;
  original: string;
  /** `true` : le texte etait deja dans la langue demandee (aucun appel paye). */
  identicalToSource: boolean;
  /** `true` : servie par le cache (aucun appel paye). */
  cacheHit: boolean;
  provider: string | null;
  model: string | null;
  /** Cout ESTIME (USD) ; `null` = inconnu, jamais 0 par defaut. */
  costUsd: number | null;
  /** Motif lisible quand rien n'a ete traduit. */
  reason: string;
}

/** Consigne systeme : le role ET les interdictions. */
export function translationSystemPrompt(): string {
  return [
    "Tu es un traducteur professionnel pour la marketplace IBXpress.",
    `Traduis le texte de l'utilisateur vers la langue demandée (codes acceptés : ${AI_LANGUAGE_CODES.join(", ")}).`,
    "Règles strictes :",
    "- réponds UNIQUEMENT par la traduction, sans commentaire, sans préambule, sans guillemets ;",
    "- ne traduis pas les noms de marques, les noms propres, les montants, les références ni les numéros ;",
    "- conserve la ponctuation et les retours à la ligne du texte d'origine ;",
    "- si le texte est déjà dans la langue demandée, renvoie-le tel quel ;",
    "- n'invente aucune information qui ne figure pas dans le texte.",
  ].join("\n");
}

/** Demande adressee au modele : langue cible, langue source, puis le texte. */
export function buildTranslationUserPrompt(input: {
  text: string;
  target: string;
  source?: string | null;
}): string {
  const target = languageLabel(input.target);
  const source = input.source ? languageLabel(input.source) : "inconnue";
  return [
    `Langue cible : ${target} (${input.target}).`,
    `Langue d'origine : ${source}.`,
    "--- TEXTE ---",
    input.text,
  ].join("\n");
}

/**
 * Traduit un texte, en s'appuyant sur le cache quand le meme moteur a deja
 * produit cette traduction.
 *
 * Aucune exception ne remonte : un refus, une absence de cle ou un budget atteint
 * ressortent en `status` + `reason`, jamais en erreur serveur.
 */
export async function translateText(input: TranslateInput): Promise<TranslateResult> {
  const text = typeof input.text === "string" ? input.text : "";
  const target = String(input.target ?? "").toLowerCase().trim();
  const source = input.source ? String(input.source).toLowerCase().trim() : null;

  const base: TranslateResult = {
    ok: false,
    status: AI_STATUS.SKIPPED,
    language: { code: target, label: languageLabel(target) },
    translation: null,
    original: text,
    identicalToSource: false,
    cacheHit: false,
    provider: null,
    model: null,
    costUsd: null,
    reason: "",
  };

  if (!isAiLanguageCode(target)) {
    return { ...base, reason: AI_REASONS.UNSUPPORTED_LANGUAGE };
  }

  // Meme langue des deux cotes : aucun appel, aucune depense — et on le dit.
  if (source && source === target) {
    return {
      ...base,
      ok: true,
      status: AI_STATUS.OK,
      translation: text,
      identicalToSource: true,
      reason: AI_REASONS.ALREADY_ORIGINAL,
    };
  }

  const settings = await loadAiSettings(input.supabase);
  const availability = listProviderAvailability();

  // Le routage est DETERMINISTE : le calculer ici permet de fabriquer la cle de
  // cache (qui porte le moteur). `runAiTask` reprendra exactement la meme decision.
  const decision = routeAiTask({
    task: AI_TASKS.TRANSLATION,
    settings: settings.settings,
    availability,
  });

  if (!decision.ok || !decision.provider || !decision.model) {
    return { ...base, reason: decision.reason };
  }

  const engine = `${decision.provider}/${decision.model}`;
  const cacheKey = translationCacheKey({
    text,
    targetLanguage: target,
    sourceLanguage: source,
    engine,
  });

  const cached = await readCachedTranslation(input.supabase, cacheKey);
  if (cached) {
    return {
      ...base,
      ok: true,
      status: AI_STATUS.OK,
      translation: cached,
      cacheHit: true,
      provider: decision.provider,
      model: decision.model,
      costUsd: 0,
      reason: "",
    };
  }

  const result = await runAiTask({
    task: AI_TASKS.TRANSLATION,
    text: buildTranslationUserPrompt({ text, target, source }),
    system: translationSystemPrompt(),
    supabase: input.supabase,
    userId: input.userId ?? null,
    surface: input.surface,
  });

  if (!result.ok || !result.text) {
    return {
      ...base,
      status: result.status,
      provider: result.provider,
      model: result.model,
      costUsd: result.costUsd,
      reason: result.reason,
    };
  }

  await writeCachedTranslation(input.supabase, {
    cacheKey,
    sourceLanguage: source,
    targetLanguage: target,
    sourceText: text,
    translatedText: result.text,
    provider: result.provider,
    model: result.model,
  });

  return {
    ...base,
    ok: true,
    status: AI_STATUS.OK,
    translation: result.text,
    identicalToSource: isIdenticalToSource(text, result.text),
    provider: result.provider,
    model: result.model,
    costUsd: result.costUsd,
    reason: "",
  };
}

/* ─────────────────────────────── Cache ──────────────────────────────────── */

/**
 * Traduction deja produite par le MEME moteur, ou `null`.
 *
 * Une table de cache absente n'est pas une erreur : le cache est simplement
 * inactif, et la traduction sera refaite (et repayee). On le tait volontairement,
 * car cela ne doit rien changer pour l'utilisateur.
 */
async function readCachedTranslation(
  supabase: AiServiceClient,
  cacheKey: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from("ai_translations")
    .select("translated_text, hits")
    .eq("cache_key", cacheKey)
    .maybeSingle();

  if (error) return null;

  const row = (data ?? null) as { translated_text?: unknown; hits?: unknown } | null;
  const translated = row?.translated_text;
  if (typeof translated !== "string" || translated.length === 0) return null;

  const hits = Number(row?.hits ?? 0);
  await supabase
    .from("ai_translations")
    .update({
      hits: Number.isFinite(hits) ? hits + 1 : 1,
      last_used_at: new Date().toISOString(),
    })
    .eq("cache_key", cacheKey);

  return translated;
}

/** Enregistre une traduction. Un echec d'ecriture ne remonte jamais. */
async function writeCachedTranslation(
  supabase: AiServiceClient,
  entry: {
    cacheKey: string;
    sourceLanguage: string | null;
    targetLanguage: string;
    sourceText: string;
    translatedText: string;
    provider: string | null;
    model: string | null;
  },
): Promise<void> {
  const { error } = await supabase.from("ai_translations").upsert(
    {
      cache_key: entry.cacheKey,
      source_language: entry.sourceLanguage,
      target_language: entry.targetLanguage,
      source_text: entry.sourceText,
      translated_text: entry.translatedText,
      provider: entry.provider,
      model: entry.model,
      last_used_at: new Date().toISOString(),
    },
    { onConflict: "cache_key", ignoreDuplicates: true },
  );

  if (error && !isMissingAiTable(error)) {
    console.warn(`[ai] cache de traduction indisponible : ${error.message ?? "erreur"}`);
  }
}


