-- =============================================================================
-- 64 – Taux de change : ajustables par l'administration IBXpress
-- A executer apres 63_currency_normalization.sql
--
-- POURQUOI
--   Les taux vivaient UNIQUEMENT dans le code (`app/lib/currency.js`) : changer un
--   taux demandait une modification du site, puis une republication, puis une
--   mise a jour de l'application mobile. Impossible a tenir : le taux du dollar
--   bouge tous les jours.
--
-- PRINCIPE
--   * le FCFA (XOF) reste la DEVISE DE REFERENCE : les montants enregistres ne
--     changent jamais, et son taux est donc fige a 1 ;
--   * cette table porte les taux D'AFFICHAGE : « combien de FCFA vaut 1 unite ».
--     Un administrateur les ajuste depuis l'ecran Administration > Devises ;
--   * le site web et l'application mobile lisent CES taux : tout le monde suit la
--     meme valeur, sans redeploiement ;
--   * un taux n'est jamais saisi « a l'envers » : c'est toujours
--     `xof_per_unit` (1 EUR = 655,957 XOF), pour qu'aucune confusion ne soit
--     possible entre « 1 XOF = x EUR » et « 1 EUR = x XOF ».
--
-- RE-EXECUTION SANS DANGER
--   Les insertions utilisent `ON CONFLICT (code) DO NOTHING` : un taux ajuste par
--   un administrateur n'est JAMAIS ecrase par la re-execution de ce fichier.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.currency_rates (
  code           TEXT          PRIMARY KEY,
  label          TEXT          NOT NULL,
  symbol         TEXT          NOT NULL,
  xof_per_unit   NUMERIC(18,6) NOT NULL CHECK (xof_per_unit > 0),
  decimals       SMALLINT      NOT NULL DEFAULT 2 CHECK (decimals BETWEEN 0 AND 4),
  sort_order     INTEGER       NOT NULL DEFAULT 100,
  is_active      BOOLEAN       NOT NULL DEFAULT TRUE,
  updated_by     UUID          REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  CONSTRAINT currency_rates_code_format CHECK (char_length(code) = 3),
  -- Le FCFA ne se convertit pas : ce serait une source d'erreur irreparable.
  CONSTRAINT currency_rates_base_rate CHECK (code <> 'XOF' OR xof_per_unit = 1)
);

COMMENT ON TABLE public.currency_rates IS
  'Taux d''affichage : combien de FCFA vaut 1 unite de la devise. Le FCFA (XOF) vaut toujours 1.';
COMMENT ON COLUMN public.currency_rates.xof_per_unit IS
  '1 unite de cette devise = xof_per_unit FCFA (ex. EUR = 655.957).';

DROP TRIGGER IF EXISTS trg_currency_rates_updated_at ON public.currency_rates;
CREATE TRIGGER trg_currency_rates_updated_at
  BEFORE UPDATE ON public.currency_rates
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_currency_rates_order ON public.currency_rates (sort_order);

-- ─── Taux initiaux (identiques a ceux du code, qui restent le repli) ─────────
INSERT INTO public.currency_rates (code, label, symbol, xof_per_unit, decimals, sort_order) VALUES
  ('XOF', 'Franc CFA (FCFA) – UEMOA',   'FCFA', 1,        0,   1),
  ('XAF', 'Franc CFA (FCFA) – CEMAC',   'FCFA', 1,        0,   2),
  ('EUR', 'Euro (€)',                   '€',    655.957,  2,   3),
  ('USD', 'Dollar américain ($)',       '$',    623.16,   2,   4),
  ('GBP', 'Livre sterling (£)',         '£',    759.95,   2,   5),
  ('CHF', 'Franc suisse',               'CHF',  684.79,   2,   6),
  ('CAD', 'Dollar canadien',            'CA$',  458.21,   2,   7),
  ('MAD', 'Dirham marocain',            'MAD',  59.35,    2,   8),
  ('DZD', 'Dinar algérien',             'DA',   4.65,     2,   9),
  ('TND', 'Dinar tunisien',             'DT',   200.5,    2,  10),
  ('EGP', 'Livre égyptienne',           'E£',   12.6,     2,  11),
  ('GHS', 'Cedi ghanéen',               'GH₵',  40.2,     2,  12),
  ('NGN', 'Naira nigérian',             '₦',    0.4,      0,  13),
  ('ZAR', 'Rand sud-africain',          'R',    34.1,     2,  14),
  ('KES', 'Shilling kényan',            'KSh',  4.82,     2,  15),
  ('GNF', 'Franc guinéen',              'GNF',  0.072,    0,  16),
  ('CDF', 'Franc congolais',            'FC',   0.22,     0,  17)
ON CONFLICT (code) DO NOTHING;

-- ─── RLS : lecture publique (l'affichage doit marcher sans compte), ecriture admin ──
ALTER TABLE public.currency_rates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "currency_rates_read" ON public.currency_rates;
CREATE POLICY "currency_rates_read"
  ON public.currency_rates FOR SELECT
  TO anon, authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "currency_rates_admin_write" ON public.currency_rates;
CREATE POLICY "currency_rates_admin_write"
  ON public.currency_rates FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

GRANT SELECT ON public.currency_rates TO anon, authenticated;
GRANT ALL    ON public.currency_rates TO service_role;

-- ─── Controle (relecture seule) ─────────────────────────────────────────────
--   SELECT code, label, xof_per_unit FROM public.currency_rates ORDER BY sort_order;
