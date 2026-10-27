/**
 * IBXpress – Maintenance du stockage et des compteurs (SERVEUR uniquement).
 *
 * DEUX TÂCHES :
 *   1. fichiers R2 envoyés mais JAMAIS enregistrés en base (onglet fermé entre
 *      le PUT et l'enregistrement) : suppression après 24 h minimum, et
 *      **simulation par défaut** (`R2_ORPHAN_CLEANUP_MODE=dry-run`) ;
 *   2. anciens compteurs de limitation de débit (par défaut > 24 h).
 *
 * RÈGLE DE SÉCURITÉ ABSOLUE : si les références en base ne peuvent pas être
 * lues (erreur Supabase, URL publique absente), le nettoyage R2 est ANNULÉ.
 * On ne supprime jamais un fichier dont on n'est pas certain qu'il est orphelin.
 */

import { HttpError } from "../http";
import type { ServiceClient } from "../delivery/missionService";
import { isR2Configured, readR2Settings } from "./config";
import { deleteObjectFile, listObjects } from "./r2Client";
import {
  DEFAULT_ORPHAN_MIN_AGE_HOURS,
  PRODUCT_OBJECT_PREFIX,
  clampOrphanMinAgeHours,
  clampRateLimitRetentionHours,
  isOrphanCandidate,
  parseCleanupMode,
  publicUrlToObjectKey,
  rateLimitCutoffIso,
  type R2CleanupMode,
} from "./orphanPolicy";

type Row = Record<string, unknown>;

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const raw = Number(value);
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(Math.max(Math.trunc(raw), min), max);
}

function isMissingTable(error: { message?: string } | null | undefined): boolean {
  return /does not exist|Could not find the table|schema cache/i.test(error?.message ?? "");
}

/**
 * Traduit une erreur de schéma en consigne d'installation précise.
 * Sans cela, l'exploitant voit « nettoyage annulé » sans savoir quelle
 * migration appliquer.
 */
function schemaHint(error: { message?: string } | null | undefined): string | null {
  const message = error?.message ?? "";
  if (/rate_limit_counters/i.test(message)) {
    return "La table rate_limit_counters n'existe pas : exécutez prisma/sql/90_rate_limit_counters.sql.";
  }
  if (/thumbnail_object_key/i.test(message)) {
    return "La colonne product_media.thumbnail_object_key n'existe pas : exécutez prisma/sql/92_product_media_thumbnail.sql.";
  }
  if (isMissingTable(error)) {
    return "Le schéma de maintenance est incomplet : exécutez les migrations 89 à 92 dans Supabase.";
  }
  return null;
}

/* ───────────────────────── Références en base ─────────────────────────────── */

/**
 * Toutes les clés R2 encore référencées par un produit ou un média.
 * Les colonnes historiques (`products.image_url`, `images`, `video_url`) sont
 * incluses : un ancien fichier peut y être référencé sans ligne `product_media`.
 */
export async function collectReferencedProductKeys(
  supabase: ServiceClient,
  publicBaseUrl: string,
): Promise<Set<string>> {
  const referenced = new Set<string>();

  const { data: media, error: mediaError } = await supabase
    .from("product_media")
    .select("object_key, thumbnail_object_key");

  if (mediaError) {
    throw new HttpError(
      503,
      schemaHint(mediaError) ??
        "Impossible de lire les médias produits : nettoyage annulé par sécurité.",
    );
  }

  for (const row of (media ?? []) as Row[]) {
    if (typeof row.object_key === "string" && row.object_key) referenced.add(row.object_key);
    if (typeof row.thumbnail_object_key === "string" && row.thumbnail_object_key) {
      referenced.add(row.thumbnail_object_key);
    }
  }

  const { data: products, error: productError } = await supabase
    .from("products")
    .select("image_url, images, video_url");

  if (productError) {
    throw new HttpError(
      503,
      schemaHint(productError) ??
        "Impossible de lire les produits : nettoyage annulé par sécurité.",
    );
  }

  for (const row of (products ?? []) as Row[]) {
    const candidates: unknown[] = [row.image_url, row.video_url];
    if (Array.isArray(row.images)) candidates.push(...row.images);

    for (const value of candidates) {
      if (typeof value !== "string" || value.length === 0) continue;
      // Référence déjà sous forme de clé.
      if (value.startsWith(PRODUCT_OBJECT_PREFIX)) referenced.add(value);
      const key = publicUrlToObjectKey(value, publicBaseUrl);
      if (key) referenced.add(key);
    }
  }

  return referenced;
}

/* ────────────────────────── Orphelins R2 ──────────────────────────────────── */

export interface OrphanCleanupReport {
  mode: R2CleanupMode;
  dryRun: boolean;
  minAgeHours: number;
  scanned: number;
  referenced: number;
  candidates: number;
  deleted: number;
  failed: number;
  truncated: boolean;
  samples: string[];
}

export async function runOrphanCleanup(
  supabase: ServiceClient,
  options: { apply?: boolean; nowMs?: number } = {},
): Promise<OrphanCleanupReport> {
  const settings = readR2Settings();
  if (!isR2Configured()) {
    throw new HttpError(503, "Le stockage R2 n'est pas configuré : nettoyage impossible.");
  }
  if (!settings.publicBaseUrl) {
    throw new HttpError(
      503,
      "CLOUDFLARE_R2_PUBLIC_URL est vide : impossible de comparer les URL aux clés, nettoyage annulé.",
    );
  }

  const mode = parseCleanupMode(process.env.R2_ORPHAN_CLEANUP_MODE);
  const minAgeHours = clampOrphanMinAgeHours(
    process.env.R2_ORPHAN_MIN_AGE_HOURS ?? DEFAULT_ORPHAN_MIN_AGE_HOURS,
  );
  const maxScan = clampInt(process.env.R2_ORPHAN_MAX_OBJECTS, 2000, 1, 10000);
  const maxDeletions = clampInt(process.env.R2_ORPHAN_MAX_DELETIONS, 200, 1, 1000);
  const nowMs = Number.isFinite(options.nowMs) ? Number(options.nowMs) : Date.now();

  // 1. Références : si cette étape échoue, on s'arrête AVANT toute suppression.
  const referenced = await collectReferencedProductKeys(supabase, settings.publicBaseUrl);

  // 2. Inventaire du bucket public, limité au dossier produit.
  const objects = await listObjects({
    bucket: "public",
    prefix: PRODUCT_OBJECT_PREFIX,
    maxKeys: maxScan,
  });

  const minAgeMs = minAgeHours * 60 * 60 * 1000;
  const eligible = objects
    .filter((object) =>
      isOrphanCandidate({
        key: object.key,
        lastModified: object.lastModified,
        nowMs,
        minAgeMs,
        referenced,
      }),
    )
    .sort(
      (a, b) =>
        (a.lastModified?.getTime() ?? 0) - (b.lastModified?.getTime() ?? 0),
    );

  const toDelete = eligible.slice(0, maxDeletions);
  const apply = options.apply === true && mode === "apply";

  let deleted = 0;
  let failed = 0;

  if (apply) {
    for (const object of toDelete) {
      const removed = await deleteObjectFile({ bucket: "public", objectKey: object.key });
      if (removed) deleted += 1;
      else failed += 1;
    }
  }

  console.log(
    `[storage] orphelins R2 — mode=${mode}, simulation=${!apply}, scannés=${objects.length}, ` +
      `référencés=${referenced.size}, candidats=${eligible.length}, supprimés=${deleted}, échecs=${failed}`,
  );

  return {
    mode,
    dryRun: !apply,
    minAgeHours,
    scanned: objects.length,
    referenced: referenced.size,
    candidates: eligible.length,
    deleted,
    failed,
    truncated: objects.length >= maxScan,
    samples: toDelete.slice(0, 20).map((object) => object.key),
  };
}

/* ──────────────────── Compteurs de limitation de débit ───────────────────── */

export interface RateLimitCleanupReport {
  dryRun: boolean;
  retentionHours: number;
  candidates: number;
  deleted: number;
}

export async function cleanupExpiredRateLimits(
  supabase: ServiceClient,
  options: { apply?: boolean; retentionHours?: number; nowMs?: number } = {},
): Promise<RateLimitCleanupReport> {
  const retentionHours = clampRateLimitRetentionHours(
    options.retentionHours ?? process.env.RATE_LIMIT_RETENTION_HOURS,
  );
  const nowMs = Number.isFinite(options.nowMs) ? Number(options.nowMs) : Date.now();
  const cutoff = rateLimitCutoffIso(nowMs, retentionHours);

  const countResult = await supabase
    .from("rate_limit_counters")
    .select("bucket_key", { count: "exact", head: true })
    .lt("window_started_at", cutoff);

  if (countResult.error) {
    throw new HttpError(
      503,
      schemaHint(countResult.error) ?? "Lecture des compteurs de débit impossible.",
    );
  }

  const candidates = countResult.count ?? 0;
  let deleted = 0;

  if (options.apply === true && candidates > 0) {
    const { data, error } = await supabase
      .from("rate_limit_counters")
      .delete()
      .lt("window_started_at", cutoff)
      .select("bucket_key");

    if (error) {
      throw new HttpError(500, `Purge des compteurs impossible : ${error.message}`);
    }
    deleted = data?.length ?? 0;
  }

  return {
    dryRun: options.apply !== true,
    retentionHours,
    candidates,
    deleted,
  };
}

export interface MaintenanceReport {
  orphanCleanup: OrphanCleanupReport | null;
  orphanError: string | null;
  rateLimitCleanup: RateLimitCleanupReport | null;
  rateLimitError: string | null;
}

/**
 * Tâche de maintenance complète.
 *
 * Les deux opérations sont INDÉPENDANTES : un schéma R2 incomplet n'empêche pas
 * la purge des compteurs, et inversement. Chaque erreur est renvoyée dans le
 * rapport (et journalisée), jamais avalée silencieusement.
 *
 * Les orphelins R2 ne sont réellement supprimés que si
 * `R2_ORPHAN_CLEANUP_MODE=apply` ET `apply=true`.
 */
export async function runStorageMaintenance(
  supabase: ServiceClient,
  options: { apply?: boolean } = {},
): Promise<MaintenanceReport> {
  let orphanCleanup: OrphanCleanupReport | null = null;
  let orphanError: string | null = null;

  try {
    orphanCleanup = await runOrphanCleanup(supabase, { apply: options.apply === true });
  } catch (error) {
    orphanError =
      error instanceof Error ? error.message : "Nettoyage des orphelins R2 impossible.";
    console.error("[storage] nettoyage orphelins :", orphanError);
  }

  let rateLimitCleanup: RateLimitCleanupReport | null = null;
  let rateLimitError: string | null = null;

  try {
    rateLimitCleanup = await cleanupExpiredRateLimits(supabase, {
      apply: options.apply === true,
    });
  } catch (error) {
    rateLimitError =
      error instanceof Error ? error.message : "Purge des compteurs de débit impossible.";
    console.error("[storage] purge des compteurs :", rateLimitError);
  }

  return { orphanCleanup, orphanError, rateLimitCleanup, rateLimitError };
}


