/**
 * IBXpress – Live : SÉLECTION DE CLUSTER (logique PURE, sans I/O).
 *
 * Ce module ne connaît ni Supabase ni LiveKit : il ne manipule que des objets.
 * C'est volontaire : la règle de sélection est ainsi TESTABLE et ne peut pas
 * être contournée par une route API.
 *
 * Règles (dans l'ordre) :
 *   1. une attribution FORCÉE par l'administration est respectée — mais elle est
 *      REFUSÉE si le cluster n'est pas en état d'accepter un live ;
 *   2. seuls les clusters ACTIFS et activés reçoivent de nouveaux lives
 *      (DRAINING, MAINTENANCE, UNAVAILABLE, DISABLED sont exclus) ;
 *   3. à égalité, on classe par priorité, puis poids de capacité, puis par le
 *      moins de lives actifs (répartition), puis cluster par défaut, puis nom.
 *
 * Aucune métrique réseau/CPU n'est inventée : `activeLives` est optionnel et
 * vaut 0 lorsqu'il n'est pas connu.
 */

export type LiveClusterStatus = "ACTIVE" | "DRAINING" | "MAINTENANCE" | "UNAVAILABLE" | "DISABLED";
export type LiveClusterSelectionMode = "AUTO" | "MANUAL";

/** Statuts qu'un cluster peut avoir (source de vérité côté serveur). */
export const LIVE_CLUSTER_STATUSES: readonly LiveClusterStatus[] = [
  "ACTIVE",
  "DRAINING",
  "MAINTENANCE",
  "UNAVAILABLE",
  "DISABLED",
] as const;

/** Vue minimale d'un cluster, suffisante pour décider. */
export interface ClusterCandidate {
  id: string;
  name: string;
  status: LiveClusterStatus;
  isEnabled: boolean;
  isDefault: boolean;
  priority: number;
  capacityWeight: number;
  /** Lives actuellement rattachés au cluster (0 si inconnu). */
  activeLives?: number;
}

/** Un cluster peut-il accueillir un NOUVEAU live ? */
export function isClusterEligibleForNewLive(cluster: ClusterCandidate): boolean {
  return cluster.isEnabled === true && cluster.status === "ACTIVE";
}

function normaliseNumber(value: unknown, fallback = 0): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

/** Tri déterministe des clusters éligibles (meilleur en premier). */
export function rankClustersForNewLive(clusters: ClusterCandidate[]): ClusterCandidate[] {
  return [...clusters].sort((a, b) => {
    const priority = normaliseNumber(b.priority) - normaliseNumber(a.priority);
    if (priority !== 0) return priority;

    const weight = normaliseNumber(b.capacityWeight) - normaliseNumber(a.capacityWeight);
    if (weight !== 0) return weight;

    const load = normaliseNumber(a.activeLives) - normaliseNumber(b.activeLives);
    if (load !== 0) return load;

    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;

    return a.name.localeCompare(b.name);
  });
}

/**
 * Choisit le cluster d'un NOUVEAU live.
 *
 * @param clusters tous les clusters connus (y compris désactivés)
 * @param options.forcedClusterId attribution imposée par l'administration
 * @returns le cluster retenu, ou `null` si aucun n'est disponible
 */
export function selectClusterForNewLive(
  clusters: ClusterCandidate[],
  options: { forcedClusterId?: string | null } = {},
): ClusterCandidate | null {
  const forcedId = options.forcedClusterId ?? null;

  if (forcedId) {
    const forced = clusters.find((cluster) => cluster.id === forcedId);
    /*
     * Une attribution forcée ne contourne JAMAIS la sécurité : si le cluster est
     * en maintenance ou désactivé, on refuse plutôt que de créer un live
     * impossible à diffuser.
     */
    return forced && isClusterEligibleForNewLive(forced) ? forced : null;
  }

  const eligible = clusters.filter(isClusterEligibleForNewLive);
  if (eligible.length === 0) return null;
  if (eligible.length === 1) return eligible[0];

  return rankClustersForNewLive(eligible)[0] ?? null;
}

/**
 * Configuration minimale nécessaire pour signer un jeton.
 * (Structure dupliquée volontairement pour que ce module reste PUR.)
 */
export interface ClusterConfigShape {
  url: string;
  apiKey: string;
  apiSecret: string;
  tokenTtlSeconds: number;
  maxParticipants: number;
  anonymousViewerLimit: number;
  maxVideoHeight: number;
}

/**
 * Fusionne la configuration SERVEUR (secrets, limites) avec l'URL du cluster.
 *
 * - `null` en entrée ⇒ `null` en sortie : si LiveKit n'est pas configuré, on ne
 *   fabrique pas une fausse configuration.
 * - `clusterUrl` vide (cas de LiveKit Cloud, migration 98) ⇒ on garde l'URL de
 *   l'environnement : c'est ce qui garantit la compatibilité totale.
 */
export function buildClusterConfig<T extends ClusterConfigShape>(
  base: T | null,
  clusterUrl: string | null | undefined,
): T | null {
  if (!base) return null;
  const url = typeof clusterUrl === "string" ? clusterUrl.trim() : "";
  if (url.length === 0) return base;
  if (!/^(wss|https):\/\//i.test(url)) return base; // URL invalide : on garde l'existant
  return { ...base, url };
}
