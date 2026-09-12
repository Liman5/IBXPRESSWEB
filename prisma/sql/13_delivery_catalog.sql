-- =============================================================================
-- 13 – Livraison : Catalogue pays & villes
-- A executer apres 12_delivery_helpers.sql
--
-- IBXpress demarre au Togo : seul 'TG' est ACTIF. Les autres pays existent
-- mais restent inactifs : une livraison nationale/regionale/internationale
-- ne doit jamais etre supposee disponible, elle doit etre explicitement
-- activee par IBXpress (voir §2 : "Ne jamais supposer qu'une livraison
-- internationale est disponible").
-- =============================================================================

-- ─── Pays desservis ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.delivery_countries (
  country_code           TEXT        PRIMARY KEY,            -- ISO 3166-1 alpha-2
  name                   TEXT        NOT NULL,
  currency               TEXT        NOT NULL DEFAULT 'XOF',
  is_active              BOOLEAN     NOT NULL DEFAULT FALSE, -- pays ouvert a la livraison
  supports_national      BOOLEAN     NOT NULL DEFAULT TRUE,
  supports_international BOOLEAN     NOT NULL DEFAULT FALSE,
  sort_order             INTEGER     NOT NULL DEFAULT 100,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_delivery_countries_updated_at ON public.delivery_countries;
CREATE TRIGGER trg_delivery_countries_updated_at
  BEFORE UPDATE ON public.delivery_countries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── Villes & zones du catalogue ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.delivery_cities (
  id           UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  country_code TEXT          NOT NULL REFERENCES public.delivery_countries (country_code) ON DELETE CASCADE,
  name         TEXT          NOT NULL,
  region       TEXT,
  zone_code    TEXT,                                          -- regroupement de zone (ex : TG-MARITIME)
  lat          NUMERIC(10,7),
  lng          NUMERIC(10,7),
  is_active    BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  UNIQUE (country_code, name)
);

CREATE INDEX IF NOT EXISTS idx_delivery_cities_country ON public.delivery_cities (country_code);
CREATE INDEX IF NOT EXISTS idx_delivery_cities_zone    ON public.delivery_cities (zone_code);

DROP TRIGGER IF EXISTS trg_delivery_cities_updated_at ON public.delivery_cities;
CREATE TRIGGER trg_delivery_cities_updated_at
  BEFORE UPDATE ON public.delivery_cities
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── Donnees initiales ───────────────────────────────────────────────────────
INSERT INTO public.delivery_countries
  (country_code, name, currency, is_active, supports_national, supports_international, sort_order)
VALUES
  ('TG', 'Togo',              'XOF', TRUE,  TRUE, TRUE,  1),
  ('BJ', 'Bénin',             'XOF', FALSE, TRUE, TRUE,  2),
  ('GH', 'Ghana',             'GHS', FALSE, TRUE, TRUE,  3),
  ('CI', 'Côte d''Ivoire',    'XOF', FALSE, TRUE, TRUE,  4),
  ('SN', 'Sénégal',           'XOF', FALSE, TRUE, TRUE,  5)
ON CONFLICT (country_code) DO NOTHING;

INSERT INTO public.delivery_cities (country_code, name, region, zone_code, lat, lng)
VALUES
  ('TG', 'Lomé',      'Maritime',  'TG-MARITIME',  6.1319440, 1.2227780),
  ('TG', 'Tsévié',    'Maritime',  'TG-MARITIME',  6.4261100, 1.2133300),
  ('TG', 'Aného',     'Maritime',  'TG-MARITIME',  6.2288900, 1.5919400),
  ('TG', 'Kpalimé',   'Plateaux',  'TG-PLATEAUX',  6.9000000, 0.6333300),
  ('TG', 'Atakpamé',  'Plateaux',  'TG-PLATEAUX',  7.5333300, 1.1333300),
  ('TG', 'Sokodé',    'Centrale',  'TG-CENTRALE',  8.9833300, 1.1333300),
  ('TG', 'Bassar',    'Kara',      'TG-KARA',      9.2500000, 0.7833300),
  ('TG', 'Kara',      'Kara',      'TG-KARA',      9.5511100, 1.1861100),
  ('TG', 'Dapaong',   'Savanes',   'TG-SAVANES',  10.8625000, 0.2075000)
ON CONFLICT (country_code, name) DO NOTHING;

-- ─── RLS ─────────────────────────────────────────────────────────────────────
ALTER TABLE public.delivery_countries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_cities    ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "delivery_countries_read"  ON public.delivery_countries;
CREATE POLICY "delivery_countries_read"
  ON public.delivery_countries FOR SELECT
  USING (TRUE);

DROP POLICY IF EXISTS "delivery_countries_admin" ON public.delivery_countries;
CREATE POLICY "delivery_countries_admin"
  ON public.delivery_countries FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "delivery_cities_read"     ON public.delivery_cities;
CREATE POLICY "delivery_cities_read"
  ON public.delivery_cities FOR SELECT
  USING (TRUE);

DROP POLICY IF EXISTS "delivery_cities_admin"    ON public.delivery_cities;
CREATE POLICY "delivery_cities_admin"
  ON public.delivery_cities FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
