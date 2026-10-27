-- =============================================================================
-- 87 – Emplacements : page CATEGORIES + formats proposees + lien configurable
-- A executer apres 86_shop_page_sections.sql
--
-- CE QUI MANQUAIT (signale par l'administration) :
--   1. Aucun emplacement pour la page CATEGORIES : `page` n'acceptait que
--      ('home','product','shop','global'), donc un vendeur ne pouvait pas
--      acheter de bannière de catégorie.
--   2. Le lien « emplacement de la régie -> emplacement de la page » était FIGE
--      dans le code SQL (un CASE). Impossible de placer autrement une bannière
--      sans modifier la base. On ajoute une colonne `section_placement` : la
--      fonction de publication la lit, et le CASE ne sert plus que de repli.
--   3. Aucune indication de TAILLE d'affichage : on ajoute `display_height`,
--      hauteur conseillée à l'écran pour cet emplacement.
--
-- Re-executable sans risque.
-- =============================================================================

-- ─── 1. La page « category » doit etre autorisee ─────────────────────────────
DO $$
DECLARE
  v_constraint RECORD;
BEGIN
  FOR v_constraint IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'public.banner_placements'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%page%'
  LOOP
    EXECUTE format('ALTER TABLE public.banner_placements DROP CONSTRAINT %I', v_constraint.conname);
  END LOOP;
END $$;

ALTER TABLE public.banner_placements
  ADD CONSTRAINT banner_placements_page_check
  CHECK (page IN ('home','category','product','shop','global'));

-- ─── 2. Le lien vers l'emplacement de page devient CONFIGURABLE ──────────────
ALTER TABLE public.banner_placements
  ADD COLUMN IF NOT EXISTS section_placement TEXT,
  ADD COLUMN IF NOT EXISTS display_height    INTEGER;

COMMENT ON COLUMN public.banner_placements.section_placement IS
  'Emplacement de la PAGE ou publier les campagnes : top, mid, sponsored, bottom... (NULL = repli automatique).';
COMMENT ON COLUMN public.banner_placements.display_height IS
  'Hauteur d''affichage conseillee (px). Sert de valeur par defaut aux sections de page.';

-- ─── 3. Emplacements de départ : le lien est desormais ECRIT en clair ────────
UPDATE public.banner_placements SET section_placement = 'top',       display_height = 200 WHERE code = 'HOME_HERO';
UPDATE public.banner_placements SET section_placement = 'mid',       display_height = 180 WHERE code = 'HOME_SECONDARY';
UPDATE public.banner_placements SET section_placement = 'sponsored', display_height = 200 WHERE code = 'PRODUCT_BANNER';
UPDATE public.banner_placements SET section_placement = 'top',       display_height = 200 WHERE code = 'SHOP_BANNER';
UPDATE public.banner_placements SET section_placement = 'top',       display_height = 200 WHERE code = 'MOBILE_HERO';

-- Les emplacements QUI MANQUAIENT : la page Catégories.
INSERT INTO public.banner_placements
  (code, label, description, page, width, height, price_24h, capacity, rotation_mode, priority, sort_order, section_placement, display_height)
VALUES
  ('CATEGORY_BANNER', 'Catégories — Bannière principale',
   'Bandeau en haut d''une page de catégorie (Électronique, Mode…).',
   'category', 1200, 250, 400, 5, 'round_robin', 2, 60, 'top', 200),

  ('CATEGORY_INLINE', 'Catégories — Bannière entre les produits',
   'Bandeau inséré ENTRE deux grilles de produits d''une catégorie.',
   'category', 1200, 200, 300, 5, 'round_robin', 2, 70, 'mid', 180)
ON CONFLICT (code) DO NOTHING;


-- ─── 4. La publication lit le lien CONFIGURABLE (le CASE ne sert que de repli) ─
-- Fonction reprise à l'identique de la migration 82 ; la SEULE différence est
-- que l'emplacement de page vient maintenant de `pl.section_placement`.
CREATE OR REPLACE FUNCTION public.banner_campaigns_tick()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expired   INTEGER := 0;
  v_activated INTEGER := 0;
  v_placement RECORD;
  v_campaign  RECORD;
  v_active    INTEGER;
  v_room      INTEGER;
BEGIN
  -- (1) Expiration automatique.
  UPDATE public.banner_campaigns
     SET status = 'expired', queue_position = NULL
   WHERE status = 'active' AND ends_at <= NOW();
  GET DIAGNOSTICS v_expired = ROW_COUNT;

  -- (2) Rangs de file d'attente (1 = prochaine servie) par emplacement.
  WITH ranked AS (
    SELECT id,
           ROW_NUMBER() OVER (
             PARTITION BY placement_code
             ORDER BY starts_at ASC, created_at ASC
           ) AS rn
      FROM public.banner_campaigns
     WHERE status = 'scheduled'
  )
  UPDATE public.banner_campaigns c
     SET queue_position = r.rn
    FROM ranked r
   WHERE c.id = r.id;

  -- (3) Activation dans la limite de la capacite de chaque emplacement.
  FOR v_placement IN
    SELECT code, capacity FROM public.banner_placements WHERE is_active
  LOOP
    SELECT COUNT(*) INTO v_active
      FROM public.banner_campaigns
     WHERE placement_code = v_placement.code AND status = 'active';

    v_room := GREATEST(COALESCE(v_placement.capacity, 0) - v_active, 0);

    IF v_room > 0 THEN
      FOR v_campaign IN
        SELECT id FROM public.banner_campaigns
         WHERE placement_code = v_placement.code
           AND status = 'scheduled'
           AND starts_at <= NOW()
         ORDER BY starts_at ASC, created_at ASC
         LIMIT v_room
      LOOP
        UPDATE public.banner_campaigns
           SET status = 'active', queue_position = NULL
         WHERE id = v_campaign.id;
        v_activated := v_activated + 1;
      END LOOP;
    END IF;
  END LOOP;

  -- (4) Diffusion : on retire du marketplace tout ce qui n'est plus actif.
  UPDATE public.marketplace_banners b
     SET is_active = FALSE
   WHERE b.banner_campaign_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.banner_campaigns c
        WHERE c.id = b.banner_campaign_id
          AND c.status = 'active'
          AND c.starts_at <= NOW()
          AND c.ends_at > NOW()
     );

  -- (5) On (re)publie les campagnes actives. L'emplacement de PAGE est celui de
  --     l'emplacement publicitaire (`section_placement`), avec repli sur l'ancien
  --     comportement pour les installations non encore mises a jour.
  INSERT INTO public.marketplace_banners (
    placement, kind, title, subtitle, image_url, link_url, seller_id,
    banner_campaign_id, placement_code, width, height, cta_label, badge, priority,
    is_active, starts_at, ends_at, created_by, position
  )
  SELECT
    COALESCE(
      pl.section_placement,
      CASE c.placement_code
        WHEN 'HOME_HERO'      THEN 'top'
        WHEN 'HOME_SECONDARY' THEN 'mid'
        WHEN 'PRODUCT_BANNER' THEN 'sponsored'
        WHEN 'SHOP_BANNER'    THEN 'top'
        ELSE 'bottom'
      END
    ),
    CASE WHEN c.kind = 'admin' THEN 'admin_ad' ELSE 'seller_campaign' END,
    c.title, c.subtitle, c.image_url, c.target_url, c.seller_id,
    c.id, c.placement_code, pl.width, pl.height,
    c.cta_type, c.badge, pl.priority,
    TRUE, c.starts_at, c.ends_at, c.created_by, 0
  FROM public.banner_campaigns c
  JOIN public.banner_placements pl ON pl.code = c.placement_code
  WHERE c.status = 'active'
    AND c.starts_at <= NOW()
    AND c.ends_at > NOW()
  ON CONFLICT (banner_campaign_id) DO UPDATE SET
    placement      = EXCLUDED.placement,
    kind           = EXCLUDED.kind,
    title          = EXCLUDED.title,
    subtitle       = EXCLUDED.subtitle,
    image_url      = EXCLUDED.image_url,
    link_url       = EXCLUDED.link_url,
    placement_code = EXCLUDED.placement_code,
    width          = EXCLUDED.width,
    height         = EXCLUDED.height,
    cta_label      = EXCLUDED.cta_label,
    badge          = EXCLUDED.badge,
    priority       = EXCLUDED.priority,
    is_active      = TRUE,
    starts_at      = EXCLUDED.starts_at,
    ends_at        = EXCLUDED.ends_at,
    updated_at     = NOW();

  RETURN jsonb_build_object('expired', v_expired, 'activated', v_activated);
END;
$$;

COMMENT ON FUNCTION public.banner_campaigns_tick() IS
  'Expiration, file d''attente, activation dans la limite de capacite, puis diffusion (emplacement de page configurable). Idempotente.';

-- CONTROLES (lecture seule) :
--   SELECT code, page, width, height, section_placement, display_height
--     FROM public.banner_placements ORDER BY sort_order;
--   SELECT * FROM public.banner_campaigns_tick();
