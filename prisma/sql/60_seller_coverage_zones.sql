-- =============================================================================
-- 60 – Livraison : zones de couverture du vendeur + tarifs par zone
-- A executer apres 59_contact_seller_mode.sql
--
-- REFONTE « Param. livraison » (tableau de bord vendeur) :
--   * ETAPE 1 – le vendeur DEFINIT SA ZONE : pays + ville de reference
--     (`seller_delivery_settings.base_city_id` / `base_zone_code`).
--   * ETAPE 2 – il coche les zones qu'il dessert, une par une, AVEC son tarif.
--     Chaque ligne creee s'appelle « <zone du vendeur> - <zone choisie> »,
--     conformement a la regle produit :
--       - local         : villes du catalogue IBXpress de son pays ;
--       - national      : regions de son pays ;
--       - international : pays qu'il dessert (presque tous les pays du monde).
--     Le NOM vit dans `delivery_zones`, le PRIX dans `delivery_rates`
--     (`rate_model` = 'zone' pour un forfait par zone, 'distance' pour un
--     tarif au kilometre) — aucun montant n'est code dans l'application.
--
-- CE FICHIER :
--   1. ouvre le catalogue pays (presque tous les pays du monde) : sans pays au
--      catalogue, un vendeur ne peut pas declarer livrer hors de son pays ;
--   2. ajoute la zone de base du vendeur (ville + code de zone) ;
--   3. SUPPRIME les colonnes devenues ORPHELINES apres refonte de l'interface :
--        `default_rate_model`  <- « Modele de tarification par defaut »
--        `requires_quote`      <- « Livraison sur devis par defaut »
--        `notes`               <- « Note interne (visible par vos equipes) »
--      Le devis reste possible : il vient du mode « contact_seller » et du
--      modele de tarif 'quote' d'une zone, jamais d'un reglage global.
--   4. amorce les villes de reference des pays voisins directs : IBXpress
--      complete le catalogue pays par pays, localite par localite.
-- =============================================================================

-- ─── 1. Catalogue pays : presque tous les pays ───────────────────────────────
-- `is_active` = TRUE : le pays est propose au vendeur ET a l'acheteur. IBXpress
-- ouvre les dessertes etape par etape ; un pays reste toujours choisissable
-- cote vendeur pour declarer une zone internationale tarifee.
WITH pays (country_code, name, currency) AS (
  VALUES
    -- Afrique
    ('DZ','Algérie','DZD'),
    ('AO','Angola','AOA'),
    ('BJ','Bénin','XOF'),
    ('BW','Botswana','BWP'),
    ('BF','Burkina Faso','XOF'),
    ('BI','Burundi','BIF'),
    ('CM','Cameroun','XAF'),
    ('CV','Cabo Verde','CVE'),
    ('CF','République centrafricaine','XAF'),
    ('TD','Tchad','XAF'),
    ('KM','Comores','KMF'),
    ('CG','Congo-Brazzaville','XAF'),
    ('CD','République démocratique du Congo','CDF'),
    ('CI','Côte d''Ivoire','XOF'),
    ('DJ','Djibouti','DJF'),
    ('EG','Égypte','EGP'),
    ('GQ','Guinée équatoriale','XAF'),
    ('ER','Érythrée','ERN'),
    ('SZ','Eswatini','SZL'),
    ('ET','Éthiopie','ETB'),
    ('GA','Gabon','XAF'),
    ('GM','Gambie','GMD'),
    ('GH','Ghana','GHS'),
    ('GN','Guinée','GNF'),
    ('GW','Guinée-Bissau','XOF'),
    ('KE','Kenya','KES'),
    ('LS','Lesotho','LSL'),
    ('LR','Libéria','LRD'),
    ('LY','Libye','LYD'),
    ('MG','Madagascar','MGA'),
    ('MW','Malawi','MWK'),
    ('ML','Mali','XOF'),
    ('MR','Mauritanie','MRU'),
    ('MU','Maurice','MUR'),
    ('MA','Maroc','MAD'),
    ('MZ','Mozambique','MZN'),
    ('NA','Namibie','NAD'),
    ('NE','Niger','XOF'),
    ('NG','Nigéria','NGN'),
    ('RW','Rwanda','RWF'),
    ('ST','São Tomé-et-Príncipe','STN'),
    ('SN','Sénégal','XOF'),
    ('SC','Seychelles','SCR'),
    ('SL','Sierra Leone','SLL'),
    ('SO','Somalie','SOS'),
    ('ZA','Afrique du Sud','ZAR'),
    ('SS','Soudan du Sud','SSP'),
    ('SD','Soudan','SDG'),
    ('TZ','Tanzanie','TZS'),
    ('TG','Togo','XOF'),
    ('TN','Tunisie','TND'),
    ('UG','Ouganda','UGX'),
    ('ZM','Zambie','ZMW'),
    ('ZW','Zimbabwe','ZWL'),

    -- Amériques
    ('AG','Antigua-et-Barbuda','XCD'),
    ('AR','Argentine','ARS'),
    ('BS','Bahamas','BSD'),
    ('BB','Barbade','BBD'),
    ('BZ','Belize','BZD'),
    ('BO','Bolivie','BOB'),
    ('BR','Brésil','BRL'),
    ('CA','Canada','CAD'),
    ('CL','Chili','CLP'),
    ('CO','Colombie','COP'),
    ('CR','Costa Rica','CRC'),
    ('CU','Cuba','CUP'),
    ('DM','Dominique','XCD'),
    ('DO','République dominicaine','DOP'),
    ('EC','Équateur','USD'),
    ('SV','Salvador','USD'),
    ('GD','Grenade','XCD'),
    ('GT','Guatemala','GTQ'),
    ('GY','Guyana','GYD'),
    ('HT','Haïti','HTG'),
    ('HN','Honduras','HNL'),
    ('JM','Jamaïque','JMD'),
    ('MX','Mexique','MXN'),
    ('NI','Nicaragua','NIO'),
    ('PA','Panama','PAB'),
    ('PY','Paraguay','PYG'),
    ('PE','Pérou','PEN'),
    ('KN','Saint-Christophe-et-Niévès','XCD'),
    ('LC','Sainte-Lucie','XCD'),
    ('VC','Saint-Vincent-et-les-Grenadines','XCD'),
    ('SR','Suriname','SRD'),
    ('TT','Trinité-et-Tobago','TTD'),
    ('US','États-Unis','USD'),
    ('UY','Uruguay','UYU'),
    ('VE','Venezuela','VES'),
    -- Asie & Moyen-Orient
    ('AF','Afghanistan','AFN'),
    ('SA','Arabie saoudite','SAR'),
    ('AM','Arménie','AMD'),
    ('AZ','Azerbaïdjan','AZN'),
    ('BH','Bahreïn','BHD'),
    ('BD','Bangladesh','BDT'),
    ('BT','Bhoutan','BTN'),
    ('MM','Birmanie','MMK'),
    ('BN','Brunei','BND'),
    ('KH','Cambodge','KHR'),
    ('CN','Chine','CNY'),
    ('KR','Corée du Sud','KRW'),
    ('KP','Corée du Nord','KPW'),
    ('AE','Émirats arabes unis','AED'),
    ('GE','Géorgie','GEL'),
    ('IN','Inde','INR'),
    ('ID','Indonésie','IDR'),
    ('IQ','Irak','IQD'),
    ('IR','Iran','IRR'),
    ('IL','Israël','ILS'),
    ('JP','Japon','JPY'),
    ('JO','Jordanie','JOD'),
    ('KZ','Kazakhstan','KZT'),
    ('KG','Kirghizistan','KGS'),
    ('KW','Koweït','KWD'),
    ('LA','Laos','LAK'),
    ('LB','Liban','LBP'),
    ('MY','Malaisie','MYR'),
    ('MV','Maldives','MVR'),
    ('MN','Mongolie','MNT'),
    ('NP','Népal','NPR'),
    ('OM','Oman','OMR'),
    ('UZ','Ouzbékistan','UZS'),
    ('PK','Pakistan','PKR'),
    ('PH','Philippines','PHP'),
    ('QA','Qatar','QAR'),
    ('SG','Singapour','SGD'),
    ('LK','Sri Lanka','LKR'),
    ('SY','Syrie','SYP'),
    ('TJ','Tadjikistan','TJS'),
    ('TW','Taïwan','TWD'),
    ('TH','Thaïlande','THB'),
    ('TL','Timor oriental','USD'),
    ('TM','Turkménistan','TMT'),
    ('TR','Turquie','TRY'),
    ('VN','Viêt Nam','VND'),
    ('YE','Yémen','YER'),
    -- Europe
    ('AL','Albanie','ALL'),
    ('DE','Allemagne','EUR'),
    ('AD','Andorre','EUR'),
    ('AT','Autriche','EUR'),
    ('BE','Belgique','EUR'),
    ('BY','Bélarus','BYN'),
    ('BA','Bosnie-Herzégovine','BAM'),
    ('BG','Bulgarie','BGN'),
    ('HR','Croatie','EUR'),
    ('DK','Danemark','DKK'),
    ('ES','Espagne','EUR'),
    ('EE','Estonie','EUR'),
    ('FI','Finlande','EUR'),
    ('FR','France','EUR'),
    ('GR','Grèce','EUR'),
    ('HU','Hongrie','HUF'),
    ('IE','Irlande','EUR'),
    ('IS','Islande','ISK'),
    ('IT','Italie','EUR'),
    ('LV','Lettonie','EUR'),
    ('LT','Lituanie','EUR'),
    ('LU','Luxembourg','EUR'),
    ('MK','Macédoine du Nord','MKD'),
    ('MT','Malte','EUR'),
    ('MD','Moldavie','MDL'),
    ('MC','Monaco','EUR'),
    ('ME','Monténégro','EUR'),
    ('NO','Norvège','NOK'),
    ('NL','Pays-Bas','EUR'),
    ('PL','Pologne','PLN'),
    ('PT','Portugal','EUR'),
    ('CZ','Tchéquie','CZK'),
    ('RO','Roumanie','RON'),
    ('GB','Royaume-Uni','GBP'),
    ('RU','Russie','RUB'),
    ('SM','Saint-Marin','EUR'),
    ('RS','Serbie','RSD'),
    ('SK','Slovaquie','EUR'),
    ('SI','Slovénie','EUR'),
    ('SE','Suède','SEK'),
    ('CH','Suisse','CHF'),
    ('UA','Ukraine','UAH'),
    -- Océanie
    ('AU','Australie','AUD'),
    ('FJ','Fidji','FJD'),
    ('NZ','Nouvelle-Zélande','NZD'),
    ('PG','Papouasie-Nouvelle-Guinée','PGK'),
    ('SB','Îles Salomon','SBD'),
    ('WS','Samoa','WST'),
    ('TO','Tonga','TOP'),
    ('VU','Vanuatu','VUV')
)
INSERT INTO public.delivery_countries
  (country_code, name, currency, is_active, supports_national, supports_international, sort_order)
SELECT
  country_code,
  name,
  currency,
  TRUE,
  TRUE,
  TRUE,
  (ROW_NUMBER() OVER (ORDER BY name))::INT
FROM pays
ON CONFLICT (country_code) DO UPDATE
  SET name                   = EXCLUDED.name,
      currency               = EXCLUDED.currency,
      is_active              = TRUE,
      supports_national      = TRUE,
      supports_international = TRUE,
      sort_order             = EXCLUDED.sort_order;

-- ─── 2. Zone de base du vendeur (etape 1 de la refonte) ─────────────────────
-- Le vendeur declare la zone ou il se trouve : ville de reference + code de
-- zone du catalogue. C'est cette zone qui nomme toutes les autres :
--   « <ville du vendeur> - <zone desservie> ».
ALTER TABLE public.seller_delivery_settings
  ADD COLUMN IF NOT EXISTS base_city_id   UUID REFERENCES public.delivery_cities (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS base_zone_code TEXT;

COMMENT ON COLUMN public.seller_delivery_settings.base_city_id IS
  'Ville de reference du vendeur (delivery_cities) : origine des zones desservies.';
COMMENT ON COLUMN public.seller_delivery_settings.base_zone_code IS
  'Code de zone du catalogue (ex : TG-MARITIME) ou se trouve le vendeur.';


-- ─── 3. Colonnes ORPHELINES apres refonte de l'interface ────────────────────
-- L'interface « Param. livraison » ne propose plus :
--   * « Modele de tarification par defaut »      -> default_rate_model
--   * « Livraison sur devis par defaut »         -> requires_quote
--   * « Note interne (visible par vos equipes) » -> notes
-- Le tarif est desormais porte par CHAQUE zone (delivery_rates) et le devis par
-- le mode « contact_seller » ou le modele 'quote' d'une zone.
DROP INDEX IF EXISTS public.idx_seller_delivery_settings_default_rate_model;

ALTER TABLE public.seller_delivery_settings DROP COLUMN IF EXISTS default_rate_model;
ALTER TABLE public.seller_delivery_settings DROP COLUMN IF EXISTS requires_quote;
ALTER TABLE public.seller_delivery_settings DROP COLUMN IF EXISTS notes;

-- ─── 4. Zones de reference des pays voisins directs ─────────────────────────
-- IBXpress complete le catalogue pays par pays, localite par localite : ces
-- villes alimentent les listes « local » et « national » du vendeur.
INSERT INTO public.delivery_cities (country_code, name, region, zone_code) VALUES
  ('BJ','Cotonou','Littoral','BJ-LITTORAL'),
  ('BJ','Porto-Novo','Ouémé','BJ-OUEME'),
  ('BJ','Parakou','Borgou','BJ-BORGOU'),
  ('BJ','Abomey-Calavi','Atlantique','BJ-ATLANTIQUE'),
  ('BJ','Natitingou','Atacora','BJ-ATACORA'),
  ('GH','Accra','Greater Accra','GH-ACCRA'),
  ('GH','Tema','Greater Accra','GH-ACCRA'),
  ('GH','Kumasi','Ashanti','GH-ASHANTI'),
  ('GH','Tamale','Northern','GH-NORTHERN'),
  ('GH','Takoradi','Western','GH-WESTERN'),
  ('GH','Cape Coast','Central','GH-CENTRAL'),
  ('CI','Abidjan','Abidjan','CI-ABIDJAN'),
  ('CI','Yamoussoukro','Lacs','CI-LACS'),
  ('CI','Bouaké','Vallée du Bandama','CI-BANDAMA'),
  ('CI','Korhogo','Savanes','CI-SAVANES'),
  ('CI','San-Pédro','Bas-Sassandra','CI-BAS-SASSANDRA'),
  ('CI','Man','Montagnes','CI-MONTAGNES'),
  ('SN','Dakar','Dakar','SN-DAKAR'),
  ('SN','Thiès','Thiès','SN-THIES'),
  ('SN','Touba','Diourbel','SN-DIOURBEL'),
  ('SN','Saint-Louis','Saint-Louis','SN-SAINT-LOUIS'),
  ('SN','Ziguinchor','Ziguinchor','SN-ZIGUINCHOR')
ON CONFLICT (country_code, name) DO NOTHING;

