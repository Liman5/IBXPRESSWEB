-- ═══════════════════════════════════════════════════════════════════════════════
-- IBXpress – NOTIFICATIONS : réglages ADMINISTRATEUR par catégorie × canal (106)
--
-- POURQUOI : les préférences PERSONNELLES existent déjà
-- (`notification_preferences`), mais l'administration ne pouvait pas décider, pour
-- TOUT LE MONDE, qu'une catégorie n'envoie plus d'e-mail ou plus de push. Elle
-- devait désactiver les événements un par un.
--
-- CE QUE FAIT CETTE MIGRATION : une ligne par catégorie, trois canaux.
--   * aucune autre table n'est modifiée ;
--   * AUCUNE policy d'écriture : seul le service role (après `requireAdmin`)
--     écrit ici ; un utilisateur ne peut pas changer ces réglages ;
--   * `payment` et `security` restent protégées par le CODE (cloche + push
--     toujours actives), même si une ligne prétendait le contraire.
--
-- Idempotente : réexécutable sans effet de bord.
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.notification_category_settings (
  category    TEXT        PRIMARY KEY
              CHECK (category IN (
                'commerce', 'delivery', 'payment', 'communication',
                'followed_sellers', 'product_alerts', 'recommendations',
                'promotions', 'security', 'account_kyc', 'system', 'support'
              )),
  in_app      BOOLEAN     NOT NULL DEFAULT TRUE,
  push        BOOLEAN     NOT NULL DEFAULT TRUE,
  email       BOOLEAN     NOT NULL DEFAULT FALSE,
  updated_by  UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.notification_category_settings IS
  'Réglages GLOBAUX de l''administration par catégorie : quels canaux sont autorisés. Distincts des préférences personnelles.';

ALTER TABLE public.notification_category_settings ENABLE ROW LEVEL SECURITY;
-- Aucune policy : lecture/écriture par le service role uniquement (API admin).

-- ─── Valeurs de départ (identiques aux défauts du code) ──────────────────────
INSERT INTO public.notification_category_settings (category, in_app, push, email)
VALUES
  ('commerce',        TRUE, TRUE,  FALSE),
  ('delivery',        TRUE, TRUE,  FALSE),
  ('payment',         TRUE, TRUE,  TRUE),
  ('communication',   TRUE, TRUE,  FALSE),
  ('followed_sellers',TRUE, TRUE,  FALSE),
  ('product_alerts',  TRUE, TRUE,  FALSE),
  ('recommendations', TRUE, FALSE, FALSE),
  ('promotions',      TRUE, TRUE,  FALSE),
  ('security',        TRUE, TRUE,  TRUE),
  ('account_kyc',     TRUE, TRUE,  TRUE),
  ('system',          TRUE, TRUE,  FALSE),
  ('support',         TRUE, TRUE,  FALSE)
ON CONFLICT (category) DO NOTHING;

-- ─── Vérification (lecture seule) ────────────────────────────────────────────
--   SELECT category, in_app, push, email FROM public.notification_category_settings
--   ORDER BY category;
-- Attendu : 12 lignes ; `payment` et `security` avec in_app = push = true.
