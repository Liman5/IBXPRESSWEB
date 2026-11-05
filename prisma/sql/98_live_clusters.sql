-- =============================================================================
-- 98 — IBXpress Live : INFRASTRUCTURE MULTI-CLUSTERS
-- =============================================================================
-- Objectif : rendre l'infrastructure média sélectionnable par live, SANS jamais
-- casser LiveKit Cloud actuel.
--
--   Live  ──►  assigned_cluster_id  ──►  live_clusters (URL + état)
--                                             └── live_cluster_nodes (futur)
--
-- Principes :
--   * un live GARDE son cluster jusqu'à sa fin (aucune migration à chaud) ;
--   * un cluster non ACTIF ne reçoit aucun nouveau live ;
--   * AUCUN SECRET n'est stocké ici : uniquement l'URL publique de signalisation.
--     Les clés API restent côté serveur (variables d'environnement).
--
-- Réversible : bloc « ROLLBACK » en fin de fichier.
-- =============================================================================

-- ─────────────────────────── 1. Clusters ────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.live_clusters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  provider text NOT NULL DEFAULT 'livekit-cloud',
  region text,
  status text NOT NULL DEFAULT 'DISABLED',
  selection_mode text NOT NULL DEFAULT 'AUTO',
  livekit_url text,
  is_enabled boolean NOT NULL DEFAULT false,
  is_default boolean NOT NULL DEFAULT false,
  priority integer NOT NULL DEFAULT 100,
  capacity_weight integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT live_clusters_status_check
    CHECK (status IN ('ACTIVE', 'DRAINING', 'MAINTENANCE', 'UNAVAILABLE', 'DISABLED')),
  CONSTRAINT live_clusters_selection_mode_check
    CHECK (selection_mode IN ('AUTO', 'MANUAL')),
  CONSTRAINT live_clusters_priority_check CHECK (priority >= 0 AND priority <= 10000),
  CONSTRAINT live_clusters_weight_check CHECK (capacity_weight >= 0 AND capacity_weight <= 10000),
  CONSTRAINT live_clusters_url_check
    CHECK (livekit_url IS NULL OR livekit_url ~* '^(wss|https)://')
);

COMMENT ON TABLE public.live_clusters IS
  'Infrastructures média (LiveKit Cloud, OVH, autre). Aucun secret ici : seulement l URL publique.';

-- Un seul cluster par défaut à la fois (index unique partiel).
CREATE UNIQUE INDEX IF NOT EXISTS live_clusters_single_default
  ON public.live_clusters ((is_default))
  WHERE is_default = true;

CREATE INDEX IF NOT EXISTS live_clusters_selection_idx
  ON public.live_clusters (status, is_enabled, priority DESC);

-- RLS : lecture réservée au serveur (service role). Aucune politique créée.
ALTER TABLE public.live_clusters ENABLE ROW LEVEL SECURITY;


-- ─────────────────────── 2. Nœuds d'un cluster ──────────────────────────────

CREATE TABLE IF NOT EXISTS public.live_cluster_nodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cluster_id uuid NOT NULL REFERENCES public.live_clusters(id) ON DELETE CASCADE,
  name text NOT NULL,
  hostname text,
  status text NOT NULL DEFAULT 'ACTIVE',
  is_enabled boolean NOT NULL DEFAULT true,
  max_participants integer,
  max_bandwidth_mbps integer,
  capacity_weight integer NOT NULL DEFAULT 100,
  last_health_check_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT live_cluster_nodes_status_check
    CHECK (status IN ('ACTIVE', 'DRAINING', 'MAINTENANCE', 'UNAVAILABLE', 'DISABLED'))
);

COMMENT ON TABLE public.live_cluster_nodes IS
  'Nœuds connus d un cluster auto-hébergé. Non utilisé par LiveKit Cloud (géré par le fournisseur).';

CREATE INDEX IF NOT EXISTS live_cluster_nodes_cluster_idx
  ON public.live_cluster_nodes (cluster_id, status);

ALTER TABLE public.live_cluster_nodes ENABLE ROW LEVEL SECURITY;

-- ────────────────── 3. Attribution du cluster à un live ─────────────────────

ALTER TABLE public.live_sessions
  ADD COLUMN IF NOT EXISTS assigned_cluster_id uuid
    REFERENCES public.live_clusters(id) ON DELETE SET NULL;

ALTER TABLE public.live_sessions
  ADD COLUMN IF NOT EXISTS assigned_node_id uuid
    REFERENCES public.live_cluster_nodes(id) ON DELETE SET NULL;

/*
 * Stratégie de diffusion (préparation) : le WebRTC reste la valeur par défaut ;
 * BROADCAST_HLS / BROADCAST_LL_HLS serviront plus tard aux très gros lives,
 * sans changer le modèle métier.
 */
ALTER TABLE public.live_sessions
  ADD COLUMN IF NOT EXISTS broadcast_mode text NOT NULL DEFAULT 'REALTIME_WEBRTC';

DO $$
BEGIN
  ALTER TABLE public.live_sessions
    ADD CONSTRAINT live_sessions_broadcast_mode_check
    CHECK (broadcast_mode IN ('REALTIME_WEBRTC', 'BROADCAST_HLS', 'BROADCAST_LL_HLS'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS live_sessions_cluster_idx
  ON public.live_sessions (assigned_cluster_id, status);

-- ───────────────────── 4. Les trois premiers emplacements ───────────────────

/*
 * Cluster 1 : LiveKit Cloud (ACTIF). `livekit_url` reste NULL : le serveur
 * reprend l'URL de l'environnement (LIVEKIT_URL) — aucune duplication de
 * configuration, aucun secret en base.
 */
INSERT INTO public.live_clusters
  (name, slug, provider, region, status, selection_mode, livekit_url, is_enabled, is_default, priority, capacity_weight)
VALUES
  ('LiveKit Cloud Test', 'livekit-cloud', 'livekit-cloud', 'eu', 'ACTIVE', 'AUTO', NULL, true, true, 100, 100)
ON CONFLICT (slug) DO NOTHING;

-- Cluster 2 : réservé (aucun serveur acheté → DÉSACTIVÉ).
INSERT INTO public.live_clusters
  (name, slug, provider, region, status, selection_mode, livekit_url, is_enabled, is_default, priority, capacity_weight)
VALUES
  ('Cluster 2 (réservé)', 'cluster-2', 'self-hosted', NULL, 'DISABLED', 'AUTO', NULL, false, false, 50, 100)
ON CONFLICT (slug) DO NOTHING;

-- Cluster 3 : réservé (aucun serveur acheté → DÉSACTIVÉ).
INSERT INTO public.live_clusters
  (name, slug, provider, region, status, selection_mode, livekit_url, is_enabled, is_default, priority, capacity_weight)
VALUES
  ('Cluster 3 (réservé)', 'cluster-3', 'provider', NULL, 'DISABLED', 'AUTO', NULL, false, false, 40, 100)
ON CONFLICT (slug) DO NOTHING;

-- ───────────────────────── 5. ROLLBACK (manuel) ────────────────────────────
--   DROP INDEX IF EXISTS public.live_sessions_cluster_idx;
--   ALTER TABLE public.live_sessions DROP CONSTRAINT IF EXISTS live_sessions_broadcast_mode_check;
--   ALTER TABLE public.live_sessions DROP COLUMN IF EXISTS broadcast_mode;
--   ALTER TABLE public.live_sessions DROP COLUMN IF EXISTS assigned_node_id;
--   ALTER TABLE public.live_sessions DROP COLUMN IF EXISTS assigned_cluster_id;
--   DROP TABLE IF EXISTS public.live_cluster_nodes;
--   DROP TABLE IF EXISTS public.live_clusters;
-- =============================================================================

