/**
 * IBXpress – Live : accès aux clusters (base + credentials).
 *
 * Deux responsabilités, volontairement réunies ici :
 *   1. lire/écrire la table `live_clusters` (migration 98) ;
 *   2. résoudre la configuration LiveKit d'un cluster, en gardant TOUS les
 *      secrets côté serveur.
 *
 * COMPATIBILITÉ : si la migration 98 n'est pas encore jouée, toutes les
 * fonctions renvoient une valeur neutre (`available: false`, listes vides) et
 * l'appelant retombe sur la configuration globale actuelle. Le live ne casse
 * donc jamais, même sans la migration.
 */

import type { ServiceClient } from "../delivery/missionService";
import { readLiveKitConfig, type LiveKitConfig } from "./config";
import {
  LIVE_CLUSTER_STATUSES,
  buildClusterConfig,
  type ClusterCandidate,
  type LiveClusterSelectionMode,
  type LiveClusterStatus,
} from "./clusterSelection";

type Row = Record<string, unknown>;

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asInt(value: unknown, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : fallback;
}

function asStatus(value: unknown): LiveClusterStatus {
  const raw = asString(value).toUpperCase() as LiveClusterStatus;
  return LIVE_CLUSTER_STATUSES.includes(raw) ? raw : "DISABLED";
}

function asMode(value: unknown): LiveClusterSelectionMode {
  return asString(value).toUpperCase() === "MANUAL" ? "MANUAL" : "AUTO";
}

/** Représentation d'un cluster côté serveur (contient l'URL publique). */
export interface LiveClusterView extends ClusterCandidate {
  slug: string;
  provider: string;
  region: string | null;
  selectionMode: LiveClusterSelectionMode;
  livekitUrl: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export function mapClusterRow(row: Row): LiveClusterView {
  return {
    id: asString(row.id),
    name: asString(row.name) || "Cluster",
    slug: asString(row.slug) || asString(row.id),
    provider: asString(row.provider) || "livekit-cloud",
    region: row.region ? asString(row.region) : null,
    status: asStatus(row.status),
    selectionMode: asMode(row.selection_mode),
    livekitUrl: asString(row.livekit_url) || null,
    isEnabled: row.is_enabled === true,
    isDefault: row.is_default === true,
    priority: asInt(row.priority, 100),
    capacityWeight: asInt(row.capacity_weight, 100),
    activeLives: 0,
    createdAt: row.created_at ? asString(row.created_at) : null,
    updatedAt: row.updated_at ? asString(row.updated_at) : null,
  };
}


/**
 * Liste les clusters. `available: false` ⇒ la migration 98 n'est pas appliquée :
 * l'appelant doit retomber sur la configuration globale (aucune erreur visible).
 */
export async function listLiveClusters(
  supabase: ServiceClient,
): Promise<{ clusters: LiveClusterView[]; available: boolean }> {
  const { data, error } = await supabase
    .from("live_clusters")
    .select("*")
    .order("priority", { ascending: false })
    .order("name", { ascending: true });

  if (error) {
    // Table absente (migration non jouée) : cas NORMAL, pas une panne.
    return { clusters: [], available: false };
  }

  const clusters = ((data ?? []) as Row[]).map(mapClusterRow);
  const loads = await countActiveLivesByCluster(supabase);
  for (const cluster of clusters) {
    cluster.activeLives = loads.get(cluster.id) ?? 0;
  }

  return { clusters, available: true };
}

/** Nombre de lives EN COURS par cluster (répartition équitable). */
export async function countActiveLivesByCluster(
  supabase: ServiceClient,
): Promise<Map<string, number>> {
  const loads = new Map<string, number>();

  const { data, error } = await supabase
    .from("live_sessions")
    .select("assigned_cluster_id")
    .eq("status", "live");

  if (error) return loads;

  for (const row of (data ?? []) as Row[]) {
    const id = asString(row.assigned_cluster_id);
    if (!id) continue;
    loads.set(id, (loads.get(id) ?? 0) + 1);
  }

  return loads;
}

export async function loadLiveCluster(
  supabase: ServiceClient,
  clusterId: string,
): Promise<LiveClusterView | null> {
  if (!clusterId) return null;

  const { data, error } = await supabase
    .from("live_clusters")
    .select("*")
    .eq("id", clusterId)
    .maybeSingle();

  if (error || !data) return null;
  return mapClusterRow(data as Row);
}

/**
 * Crée le cluster « LiveKit Cloud » s'il n'en existe AUCUN.
 *
 * Objectif : que l'administration voie immédiatement une infrastructure même
 * quand la migration a été jouée sur une base vierge. On n'écrit JAMAIS de
 * secret ici : seule l'existence du cluster est assurée.
 */
export async function ensureDefaultCluster(supabase: ServiceClient): Promise<void> {
  const { clusters, available } = await listLiveClusters(supabase);
  if (!available || clusters.length > 0) return;

  await supabase.from("live_clusters").insert({
    name: "LiveKit Cloud Test",
    slug: "livekit-cloud",
    provider: "livekit-cloud",
    region: "eu",
    status: "ACTIVE",
    selection_mode: "AUTO",
    livekit_url: null,
    is_enabled: true,
    is_default: true,
    priority: 100,
    capacity_weight: 100,
  });
}

/* ─────────────────────── Credentials (JAMAIS côté client) ─────────────────── */

/**
 * Clés API propres à un cluster, lues dans l'environnement :
 *   LIVEKIT_<SLUG>_API_KEY / LIVEKIT_<SLUG>_API_SECRET
 * Exemple : slug `ovh-eu-1` → `LIVEKIT_OVH_EU_1_API_KEY`.
 *
 * Absence ⇒ `null` : on utilisera alors les clés globales (LiveKit Cloud).
 * Aucune clé n'est jamais écrite en base ni renvoyée au client.
 */
export function readClusterCredentials(
  slug: string,
): { apiKey: string; apiSecret: string } | null {
  const suffix = (slug || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  if (!suffix) return null;

  const apiKey = (process.env[`LIVEKIT_${suffix}_API_KEY`] ?? "").trim();
  const apiSecret = (process.env[`LIVEKIT_${suffix}_API_SECRET`] ?? "").trim();

  return apiKey && apiSecret ? { apiKey, apiSecret } : null;
}

/**
 * Configuration LiveKit effective d'un cluster.
 *
 * @param cluster cluster attribué (ou `null` → configuration globale actuelle)
 * @returns la configuration à utiliser pour signer un jeton / piloter la salle
 */
export function resolveClusterConfig(cluster: LiveClusterView | null): LiveKitConfig | null {
  const base = readLiveKitConfig();
  if (!cluster) return base;

  const merged = buildClusterConfig(base, cluster.livekitUrl);
  if (!merged) return null;

  const secrets = readClusterCredentials(cluster.slug);
  return secrets ? { ...merged, apiKey: secrets.apiKey, apiSecret: secrets.apiSecret } : merged;
}
