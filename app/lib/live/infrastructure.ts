/**
 * IBXpress – Live : **LiveInfrastructureManager**
 *
 * Point d'entrée UNIQUE pour savoir « quelle infrastructure porte ce live ».
 * Aucune route API ne doit choisir un cluster elle-même : elles passent toutes
 * par ce module (règle §6 du cahier des charges).
 *
 * Garanties :
 *   * compatibilité totale : sans la migration 98 (ou sans cluster), on retombe
 *     sur la configuration d'environnement actuelle — comportement identique ;
 *   * un live conserve son cluster (jamais de déplacement à chaud) ;
 *   * un cluster non ACTIF ne reçoit aucun nouveau live ;
 *   * aucun secret ne sort d'ici : on ne renvoie qu'un `LiveKitConfig` serveur.
 */

import type { ServiceClient } from "../delivery/missionService";
import { readLiveKitConfig, type LiveKitConfig } from "./config";
import { isClusterEligibleForNewLive, selectClusterForNewLive } from "./clusterSelection";
import {
  ensureDefaultCluster,
  listLiveClusters,
  loadLiveCluster,
  resolveClusterConfig,
  type LiveClusterView,
} from "./clusters";

/** Infrastructure retenue pour un live (cluster + configuration signable). */
export interface ResolvedLiveInfrastructure {
  /** `null` = aucune ligne en base : on utilise la configuration d'environnement. */
  cluster: LiveClusterView | null;
  /** `null` = LiveKit n'est pas configuré du tout (message clair côté API). */
  config: LiveKitConfig | null;
  /** Origine de la configuration, utile aux journaux et à l'administration. */
  source: "cluster" | "environment" | "unavailable";
}

/** Clusters pouvant accueillir un NOUVEAU live (état ACTIF + activé). */
export async function getAvailableClusters(supabase: ServiceClient): Promise<LiveClusterView[]> {
  const { clusters } = await listLiveClusters(supabase);
  return clusters.filter(isClusterEligibleForNewLive);
}

/** Cluster marqué par défaut (repli), même s'il n'est pas éligible. */
export async function getDefaultCluster(supabase: ServiceClient): Promise<LiveClusterView | null> {
  const { clusters } = await listLiveClusters(supabase);
  return clusters.find((cluster) => cluster.isDefault) ?? null;
}

/** Un cluster donné peut-il recevoir un nouveau live ? */
export function canAcceptNewLive(cluster: LiveClusterView | null): boolean {
  return Boolean(cluster) && isClusterEligibleForNewLive(cluster as LiveClusterView);
}

/**
 * Infrastructure d'un NOUVEAU live.
 *
 * @returns la meilleure infrastructure, ou `null` si aucune ne peut accepter de
 *          live (tous désactivés / en maintenance) — l'appelant renvoie alors un
 *          message clair au vendeur.
 */
export async function selectInfrastructureForNewLive(
  supabase: ServiceClient,
  options: { forcedClusterId?: string | null } = {},
): Promise<ResolvedLiveInfrastructure | null> {
  const base = readLiveKitConfig();
  let { clusters, available } = await listLiveClusters(supabase);

  /*
   * Migration 98 absente : on ne prétend pas gérer des clusters, on utilise
   * exactement la configuration actuelle (aucune régression).
   */
  if (!available) {
    return base ? { cluster: null, config: base, source: "environment" } : null;
  }

  /* Base vierge : on matérialise le cluster LiveKit Cloud une seule fois. */
  if (clusters.length === 0) {
    await ensureDefaultCluster(supabase);
    clusters = (await listLiveClusters(supabase)).clusters;
  }

  const chosen = selectClusterForNewLive(clusters, {
    forcedClusterId: options.forcedClusterId ?? null,
  });

  if (!chosen) return null;

  const full = clusters.find((cluster) => cluster.id === chosen.id) ?? null;
  const config = resolveClusterConfig(full) ?? base;

  return {
    cluster: full,
    config,
    source: config ? "cluster" : "unavailable",
  };
}

/**
 * Cache mémoire (par instance serveur) de la configuration d'un cluster.
 *
 * Pourquoi : le chat diffuse un événement à CHAQUE message. Sans cache, cela
 * ferait une lecture `live_clusters` par message. Avec 60 s de cache, on garde
 * la réactivité tout en protégeant la base. L'administration peut vider le cache
 * après modification (`clearInfrastructureCache`).
 */
const CACHE_TTL_MS = 60_000;
const cache = new Map<string, { value: ResolvedLiveInfrastructure; expiresAt: number }>();

export function clearInfrastructureCache(): void {
  cache.clear();
}

/** Comme `getInfrastructureForLive`, mais mémoïsé 60 s par cluster. */
export async function getInfrastructureForLiveCached(
  supabase: ServiceClient,
  clusterId: string | null | undefined,
): Promise<ResolvedLiveInfrastructure> {
  const key = clusterId ?? "__environment__";
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expiresAt > now) return hit.value;

  const value = await getInfrastructureForLive(supabase, clusterId);
  cache.set(key, { value, expiresAt: now + CACHE_TTL_MS });
  return value;
}

/**
 * Infrastructure D'UN LIVE EXISTANT (le cluster attribué ne change jamais).
 *
 * Si la colonne `assigned_cluster_id` est vide (live créé avant la migration, ou
 * migration absente), on retombe sur le cluster par défaut puis sur
 * l'environnement : un live en cours ne doit jamais être interrompu.
 */
export async function getInfrastructureForLive(
  supabase: ServiceClient,
  clusterId: string | null | undefined,
): Promise<ResolvedLiveInfrastructure> {
  const base = readLiveKitConfig();

  const assigned = clusterId ? await loadLiveCluster(supabase, clusterId) : null;
  if (assigned) {
    const config = resolveClusterConfig(assigned) ?? base;
    return { cluster: assigned, config, source: config ? "cluster" : "unavailable" };
  }

  const fallback = await getDefaultCluster(supabase);
  if (fallback) {
    const config = resolveClusterConfig(fallback) ?? base;
    return { cluster: fallback, config, source: config ? "cluster" : "unavailable" };
  }

  return {
    cluster: null,
    config: base,
    source: base ? "environment" : "unavailable",
  };
}
