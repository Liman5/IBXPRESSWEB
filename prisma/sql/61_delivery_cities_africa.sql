-- =============================================================================
-- 61 – Livraison : catalogue des villes d'AFRIQUE
-- A executer apres 60_seller_coverage_zones.sql
--
-- OBJECTIF (methode appliquee au Togo, etendue pays par pays) :
--   chaque pays du catalogue `delivery_countries` recoit ses villes de
--   reference, avec la MEME structure que le Togo dans 13_delivery_catalog.sql :
--
--     (country_code, name, region, zone_code, lat, lng)
--        |             |      |            |        +--- position approximative
--        |             |      |            +------------ code de zone IBXpress
--        |             |      +------------------------- region (1er niveau)
--        |             +-------------------------------- ville
--        +---------------------------------------------- pays (ISO 3166-1)
--
--   Ces villes alimentent les listes « local » et « national » du vendeur
--   (« Zones de couverture et tarifs ») : sans elles, aucun vendeur de ce pays
--   ne peut declarer de zone locale ou nationale.
--
-- PROVENANCE ET PRECISION (a lire avant de modifier) :
--   * les villes listees sont les capitales et les grandes agglomerations des
--     pays africains, avec leur region administrative de premier niveau ;
--   * `zone_code` est construit sur le modele IBXpress : `<ISO2>-<REGION>`
--     (ex. TG-MARITIME, NG-LAGOS). Un regroupement plus fin (departements,
--     communes) sera ajoute progressivement, pays par pays ;
--   * `lat` / `lng` sont ARRONDIS au centieme de degre (ordre du kilometre) :
--     ils servent au zonage, pas a la navigation. Ils seront affines ville par
--     ville (et completes pour les localites) lors des mises a jour par pays ;
--   * ce fichier ne remplace JAMAIS une valeur deja saisie : un
--     `ON CONFLICT (country_code, name)` complete uniquement les champs vides.
--
-- PROCHAINE ETAPE : le reste du monde (Ameriques, Asie, Europe, Oceanie) dans
--   une migration 62, puis les LOCALITES (quartiers) ville par ville.
-- =============================================================================

-- ─── Amorce : villes de reference de l'Afrique ───────────────────────────────
INSERT INTO public.delivery_cities (country_code, name, region, zone_code, lat, lng) VALUES

  -- ── Afrique du Nord ───────────────────────────────────────────────────────
  -- Algérie (58 wilayas ; principales agglomérations)
  ('DZ','Alger','Alger','DZ-ALGER',36.75,3.06),
  ('DZ','Oran','Oran','DZ-ORAN',35.70,-0.65),
  ('DZ','Constantine','Constantine','DZ-CONSTANTINE',36.37,6.61),
  ('DZ','Annaba','Annaba','DZ-ANNABA',36.90,7.77),
  ('DZ','Blida','Blida','DZ-BLIDA',36.47,2.83),
  ('DZ','Batna','Batna','DZ-BATNA',35.55,6.17),
  ('DZ','Sétif','Sétif','DZ-SETIF',36.19,5.41),
  ('DZ','Tlemcen','Tlemcen','DZ-TLEMCEN',34.88,-1.32),
  ('DZ','Béjaïa','Béjaïa','DZ-BEJAIA',36.75,5.08),
  ('DZ','Tizi Ouzou','Tizi Ouzou','DZ-TIZI-OUZOU',36.72,4.05),
  ('DZ','Ouargla','Ouargla','DZ-OUARGLA',31.95,5.33),
  -- Libye (districts / municipalités)
  ('LY','Tripoli','Tripoli','LY-TRIPOLI',32.89,13.19),
  ('LY','Benghazi','Benghazi','LY-BENGHAZI',32.12,20.07),
  ('LY','Misrata','Misrata','LY-MISRATA',32.38,15.09),
  ('LY','Sabha','Sabha','LY-SABHA',27.04,14.43),
  ('LY','Zaouïa','Zaouïa','LY-ZAOUIA',32.75,12.73),
  ('LY','Tobrouk','Tobrouk','LY-TOBROUK',32.08,23.96),
  ('LY','Derna','Derna','LY-DERNA',32.77,22.64),
  -- Maroc (régions)
  ('MA','Rabat','Rabat-Salé-Kénitra','MA-RABAT-SALE-KENITRA',34.02,-6.83),
  ('MA','Casablanca','Casablanca-Settat','MA-CASABLANCA-SETTAT',33.57,-7.59),
  ('MA','Marrakech','Marrakech-Safi','MA-MARRAKECH-SAFI',31.63,-8.00),
  ('MA','Fès','Fès-Meknès','MA-FES-MEKNES',34.03,-5.00),
  ('MA','Tanger','Tanger-Tétouan-Al Hoceïma','MA-TANGER-TETOUAN',35.76,-5.83),
  ('MA','Agadir','Souss-Massa','MA-SOUS-MASSA',30.42,-9.60),
  ('MA','Meknès','Fès-Meknès','MA-FES-MEKNES',33.89,-5.55),
  ('MA','Oujda','Oriental','MA-ORIENTAL',34.68,-1.91),
  ('MA','Kénitra','Rabat-Salé-Kénitra','MA-RABAT-SALE-KENITRA',34.26,-6.58),
  ('MA','Tétouan','Tanger-Tétouan-Al Hoceïma','MA-TANGER-TETOUAN',35.57,-5.37),
  ('MA','Safi','Marrakech-Safi','MA-MARRAKECH-SAFI',32.30,-9.24),
  ('MA','El Jadida','Casablanca-Settat','MA-CASABLANCA-SETTAT',33.23,-8.50),
  ('MA','Nador','Oriental','MA-ORIENTAL',35.17,-2.93),
  ('MA','Béni Mellal','Béni Mellal-Khénifra','MA-BENI-MELLAL-KHENIFRA',32.34,-6.36),
  ('MA','Laâyoune','Laâyoune-Sakia El Hamra','MA-LAAYOUNE',27.15,-13.20),
  -- Soudan (États)
  ('SD','Khartoum','Khartoum','SD-KHARTOUM',15.50,32.56),
  ('SD','Omdourman','Khartoum','SD-KHARTOUM',15.64,32.48),
  ('SD','Port-Soudan','Mer Rouge','SD-MER-ROUGE',19.62,37.22),
  ('SD','Kassala','Kassala','SD-KASSALA',15.45,36.40),
  ('SD','Nyala','Darfour du Sud','SD-DARFOUR-SUD',12.05,24.88),
  ('SD','El Obeid','Kordofan du Nord','SD-KORDOFAN-NORD',13.18,30.22),
  ('SD','Wad Madani','Gezira','SD-GEZIRA',14.40,33.52),
  ('SD','Atbara','Nil','SD-NIL',17.70,33.98),
  -- Tunisie (gouvernorats)
  ('TN','Tunis','Tunis','TN-TUNIS',36.81,10.18),
  ('TN','Sfax','Sfax','TN-SFAX',34.74,10.76),
  ('TN','Sousse','Sousse','TN-SOUSSE',35.83,10.64),
  ('TN','Kairouan','Kairouan','TN-KAIROUAN',35.68,10.10),
  ('TN','Bizerte','Bizerte','TN-BIZERTE',37.27,9.87),
  ('TN','Gabès','Gabès','TN-GABES',33.88,10.10),
  ('TN','Ariana','Ariana','TN-ARIANA',36.86,10.19),
  ('TN','Gafsa','Gafsa','TN-GAFSA',34.42,8.78),
  ('TN','Monastir','Monastir','TN-MONASTIR',35.78,10.83),
  ('TN','Nabeul','Nabeul','TN-NABEUL',36.45,10.73),
  ('TN','Médenine','Médenine','TN-MEDENINE',33.35,10.50),
  ('TN','Béja','Béja','TN-BEJA',36.73,9.18),

  ('DZ','Tamanrasset','Tamanrasset','DZ-TAMANRASSET',22.79,5.53),
  -- Égypte (gouvernorats)
  ('EG','Le Caire','Le Caire','EG-LE-CAIRE',30.04,31.24),
  ('EG','Alexandrie','Alexandrie','EG-ALEXANDRIE',31.20,29.92),
  ('EG','Gizeh','Gizeh','EG-GIZEH',30.01,31.21),
  ('EG','Port-Saïd','Port-Saïd','EG-PORT-SAID',31.26,32.30),
  ('EG','Suez','Suez','EG-SUEZ',29.97,32.53),
  ('EG','Louxor','Louxor','EG-LOUXOR',25.69,32.64),
  ('EG','Assouan','Assouan','EG-ASSOUAN',24.09,32.90),
  ('EG','Assiout','Assiout','EG-ASSIOUT',27.18,31.19),
  ('EG','Mansourah','Daqahleya','EG-DAQAHLEYA',31.04,31.38),
  ('EG','Tanta','Gharbeya','EG-GHARBEYA',30.79,31.00),
  ('EG','Ismaïlia','Ismaïlia','EG-ISMAILIA',30.60,32.27),
  ('EG','Hurghada','Mer Rouge','EG-MER-ROUGE',27.26,33.81),
  -- ── Afrique de l'Ouest ────────────────────────────────────────────────────
  -- Bénin (départements) — complète les villes deja amorcees en 60
  ('BJ','Djougou','Donga','BJ-DONGA',9.71,1.67),
  ('BJ','Bohicon','Zou','BJ-ZOU',7.18,2.07),
  ('BJ','Abomey','Zou','BJ-ZOU',7.18,1.99),
  ('BJ','Lokossa','Mono','BJ-MONO',6.64,1.72),
  ('BJ','Ouidah','Atlantique','BJ-ATLANTIQUE',6.36,2.09),
  ('BJ','Kandi','Alibori','BJ-ALIBORI',11.13,2.94),
  ('BJ','Malanville','Alibori','BJ-ALIBORI',11.86,3.38),
  ('BJ','Savalou','Collines','BJ-COLLINES',7.93,1.98),
  ('BJ','Nikki','Borgou','BJ-BORGOU',9.94,3.21),
  -- Burkina Faso (régions)
  ('BF','Ouagadougou','Centre','BF-CENTRE',12.37,-1.52),
  ('BF','Bobo-Dioulasso','Hauts-Bassins','BF-HAUTS-BASSINS',11.18,-4.30),
  ('BF','Koudougou','Centre-Ouest','BF-CENTRE-OUEST',12.25,-2.37),
  ('BF','Ouahigouya','Nord','BF-NORD',13.58,-2.42),
  ('BF','Banfora','Cascades','BF-CASCADES',10.63,-4.77),
  ('BF','Kaya','Centre-Nord','BF-CENTRE-NORD',13.09,-1.08),
  ('BF','Tenkodogo','Centre-Est','BF-CENTRE-EST',11.78,-0.37),
  ('BF','Fada N''Gourma','Est','BF-EST',12.06,0.36),
  ('BF','Dori','Sahel','BF-SAHEL',14.03,-0.03),
  ('BF','Gaoua','Sud-Ouest','BF-SUD-OUEST',10.30,-3.18),
  ('BF','Dédougou','Boucle du Mouhoun','BF-BOUCLE-DU-MOUHOUN',12.46,-3.46),
  ('BF','Ziniaré','Plateau-Central','BF-PLATEAU-CENTRAL',12.58,-1.30),
  ('BF','Manga','Centre-Sud','BF-CENTRE-SUD',11.66,-1.07),
  -- Cabo Verde (îles)
  ('CV','Praia','Santiago','CV-SANTIAGO',14.93,-23.51),
  ('CV','Mindelo','São Vicente','CV-SAO-VICENTE',16.89,-24.98),
  ('CV','Espargos','Sal','CV-SAL',16.75,-22.94),
  ('CV','Assomada','Santa Catarina','CV-SANTA-CATARINA',15.10,-23.68),
  ('CV','São Filipe','Fogo','CV-FOGO',14.90,-24.50),
  ('CV','Tarrafal','Santiago','CV-SANTIAGO',15.28,-23.75),
  -- Côte d'Ivoire (districts) — complète les villes deja amorcees en 60
  ('CI','Daloa','Haut-Sassandra','CI-HAUT-SASSANDRA',6.88,-6.45),
  ('CI','Divo','Lôh-Djiboua','CI-LOH-DJIBOUA',5.84,-5.36),
  ('CI','Gagnoa','Gôh','CI-GOH',6.13,-5.95),
  ('CI','Abengourou','Indénié-Djuablin','CI-INDENIE-DJUABLIN',6.73,-3.50),
  ('CI','Grand-Bassam','Sud-Comoé','CI-SUD-COMOE',5.21,-3.74),
  ('CI','Bondoukou','Gontougo','CI-GONTOUGO',8.04,-2.80),
  ('CI','Séguéla','Worodougou','CI-WORODOUGOU',7.96,-6.67),
  ('CI','Odienné','Kabadougou','CI-KABADOUGOU',9.51,-7.56),
  ('CI','Anyama','Abidjan','CI-ABIDJAN',5.49,-4.05),
  -- Gambie (divisions)
  ('GM','Banjul','Banjul','GM-BANJUL',13.45,-16.58),
  ('GM','Serekunda','Kanifing','GM-KANIFING',13.44,-16.68),
  ('GM','Brikama','West Coast','GM-WEST-COAST',13.27,-16.65),
  ('GM','Bakau','Kanifing','GM-KANIFING',13.48,-16.68),
  ('GM','Farafenni','North Bank','GM-NORTH-BANK',13.57,-15.60),
  ('GM','Basse Santa Su','Upper River','GM-UPPER-RIVER',13.31,-14.21),
  -- Ghana (régions) — complète les villes deja amorcees en 60
  ('GH','Sunyani','Bono','GH-BONO',7.34,-2.33),
  ('GH','Ho','Volta','GH-VOLTA',6.60,0.47),
  ('GH','Koforidua','Eastern','GH-EASTERN',6.09,-0.26),
  ('GH','Techiman','Bono East','GH-BONO-EAST',7.59,-1.94),
  ('GH','Wa','Upper West','GH-UPPER-WEST',10.06,-2.50),
  ('GH','Bolgatanga','Upper East','GH-UPPER-EAST',10.79,-0.85),
  ('GH','Obuasi','Ashanti','GH-ASHANTI',6.20,-1.67),
  ('GH','Tarkwa','Western','GH-WESTERN',5.30,-1.99),


  -- Guinée (régions)
  ('GN','Conakry','Conakry','GN-CONAKRY',9.64,-13.58),
  ('GN','Nzérékoré','Nzérékoré','GN-NZEREKORE',7.76,-8.82),
  ('GN','Kindia','Kindia','GN-KINDIA',10.06,-12.87),
  ('GN','Labé','Labé','GN-LABE',11.32,-12.28),
  ('GN','Kankan','Kankan','GN-KANKAN',10.39,-9.31),
  ('GN','Mamou','Mamou','GN-MAMOU',10.38,-12.09),
  ('GN','Boké','Boké','GN-BOKE',10.94,-14.30),
  ('GN','Faranah','Faranah','GN-FARANAH',10.04,-10.74),
  ('GN','Kissidougou','Faranah','GN-FARANAH',9.18,-10.10),
  ('GN','Siguiri','Kankan','GN-KANKAN',11.42,-9.17),
  -- Guinée-Bissau (régions)
  ('GW','Bissau','Bissau','GW-BISSAU',11.86,-15.60),
  ('GW','Bafatá','Bafatá','GW-BAFATA',12.17,-14.66),
  ('GW','Gabú','Gabú','GW-GABU',12.28,-14.22),
  ('GW','Bissorã','Oio','GW-OIO',12.22,-15.45),
  ('GW','Bolama','Bolama','GW-BOLAMA',11.58,-15.47),
  ('GW','Cacheu','Cacheu','GW-CACHEU',12.27,-16.17),
  -- Libéria (comtés)
  ('LR','Monrovia','Montserrado','LR-MONTSERRADO',6.31,-10.80),
  ('LR','Gbarnga','Bong','LR-BONG',6.99,-9.47),
  ('LR','Buchanan','Grand Bassa','LR-GRAND-BASSA',5.88,-10.05),
  ('LR','Kakata','Margibi','LR-MARGIBI',6.53,-10.35),
  ('LR','Harper','Maryland','LR-MARYLAND',4.38,-7.72),
  ('LR','Voinjama','Lofa','LR-LOFA',8.42,-9.75),
  ('LR','Zwedru','Grand Gedeh','LR-GRAND-GEDEH',6.07,-8.13),
  -- Mali (régions)
  ('ML','Bamako','Bamako','ML-BAMAKO',12.64,-8.00),
  ('ML','Sikasso','Sikasso','ML-SIKASSO',11.32,-5.67),
  ('ML','Mopti','Mopti','ML-MOPTI',14.48,-4.18),
  ('ML','Ségou','Ségou','ML-SEGOU',13.44,-6.26),
  ('ML','Kayes','Kayes','ML-KAYES',14.45,-11.44),
  ('ML','Gao','Gao','ML-GAO',16.27,-0.04),
  ('ML','Tombouctou','Tombouctou','ML-TOMBOUCTOU',16.77,-3.01),
  ('ML','Koutiala','Sikasso','ML-SIKASSO',12.39,-5.46),
  ('ML','Kati','Koulikoro','ML-KOULIKORO',12.74,-8.07),
  ('ML','Nioro du Sahel','Kayes','ML-KAYES',15.23,-9.59),
  -- Mauritanie (wilayas)
  ('MR','Nouakchott','Nouakchott','MR-NOUAKCHOTT',18.08,-15.98),
  ('MR','Nouadhibou','Dakhlet Nouadhibou','MR-DAKHLET-NOUADHIBOU',20.93,-17.03),
  ('MR','Kiffa','Assaba','MR-ASSABA',16.62,-11.40),
  ('MR','Rosso','Trarza','MR-TRARZA',16.51,-15.80),
  ('MR','Zouérat','Tiris Zemmour','MR-TIRIS-ZEMMOUR',22.74,-12.47),
  ('MR','Atar','Adrar','MR-ADRAR',20.52,-13.05),
  ('MR','Kaédi','Gorgol','MR-GORGOL',16.15,-13.50),
  ('MR','Néma','Hodh Ech Chargui','MR-HODH-ECH-CHARGUI',16.62,-7.25),
  -- Niger (régions)
  ('NE','Niamey','Niamey','NE-NIAMEY',13.51,2.11),
  ('NE','Zinder','Zinder','NE-ZINDER',13.80,8.99),
  ('NE','Maradi','Maradi','NE-MARADI',13.49,7.10),
  -- Nigéria (États)
  ('NG','Lagos','Lagos','NG-LAGOS',6.52,3.38),
  ('NG','Abuja','Federal Capital Territory','NG-ABUJA',9.06,7.49),
  ('NG','Kano','Kano','NG-KANO',12.00,8.52),
  ('NG','Ibadan','Oyo','NG-OYO',7.38,3.90),
  ('NG','Port Harcourt','Rivers','NG-RIVERS',4.78,7.01),
  ('NG','Benin City','Edo','NG-EDO',6.34,5.62),
  ('NG','Kaduna','Kaduna','NG-KADUNA',10.52,7.44),
  ('NG','Enugu','Enugu','NG-ENUGU',6.44,7.50),
  ('NG','Jos','Plateau','NG-PLATEAU',9.90,8.86),
  ('NG','Maiduguri','Borno','NG-BORNO',11.83,13.15),
  ('NG','Onitsha','Anambra','NG-ANAMBRA',6.14,6.79),
  ('NG','Aba','Abia','NG-ABIA',5.11,7.37),
  ('NG','Ilorin','Kwara','NG-KWARA',8.50,4.55),
  ('NG','Warri','Delta','NG-DELTA',5.52,5.75),
  -- Sénégal (régions) — complète les villes deja amorcees en 60
  ('SN','Kaolack','Kaolack','SN-KAOLACK',14.15,-16.07),
  ('SN','Mbour','Thiès','SN-THIES',14.42,-16.96),
  ('SN','Rufisque','Dakar','SN-DAKAR',14.72,-17.27),
  ('SN','Diourbel','Diourbel','SN-DIOURBEL',14.65,-16.23),
  ('SN','Tambacounda','Tambacounda','SN-TAMBACOUNDA',13.77,-13.67),
  ('SN','Kolda','Kolda','SN-KOLDA',12.89,-14.94),
  ('SN','Matam','Matam','SN-MATAM',15.66,-13.26),
  ('SN','Fatick','Fatick','SN-FATICK',14.34,-16.41),
  ('SN','Louga','Louga','SN-LOUGA',15.62,-16.23),
  -- Sierra Leone (provinces / régions)
  ('SL','Freetown','Western Area','SL-WESTERN-AREA',8.48,-13.23),
  ('SL','Bo','Southern','SL-SOUTHERN',7.96,-11.74),
  ('SL','Kenema','Eastern','SL-EASTERN',7.88,-11.19),
  ('SL','Makeni','Northern','SL-NORTHERN',8.88,-12.04),
  ('SL','Koidu','Eastern','SL-EASTERN',8.64,-10.97),
  ('SL','Lunsar','Northern','SL-NORTHERN',8.68,-12.53),
  ('SL','Port Loko','Northern','SL-NORTHERN',8.77,-12.79),
  -- Togo (régions) — complète les 9 villes de 13_delivery_catalog.sql.
  -- Le Togo garde la convention de zone POSÉE EN 13 : 5 régions
  -- (TG-MARITIME, TG-PLATEAUX, TG-CENTRALE, TG-KARA, TG-SAVANES).
  ('TG','Vogan','Vo','TG-MARITIME',6.33,1.53),
  ('TG','Tabligbo','Yoto','TG-MARITIME',6.59,1.49),
  ('TG','Afagnan','Lacs','TG-MARITIME',6.44,1.63),
  ('TG','Agbélouvé','Yoto','TG-MARITIME',6.55,1.35),
  ('TG','Ahépé','Yoto','TG-MARITIME',6.51,1.28),
  ('TG','Kévé','Avé','TG-MARITIME',6.66,0.93),
  ('TG','Notsé','Haho','TG-PLATEAUX',6.95,1.17),
  ('TG','Badou','Wawa','TG-PLATEAUX',7.58,0.60),
  ('TG','Amlamé','Ogou','TG-PLATEAUX',7.47,0.90),
  ('TG','Tohoun','Moyen-Mono','TG-PLATEAUX',7.03,1.62),
  ('TG','Elavagnon','Est-Mono','TG-PLATEAUX',7.85,1.55),
  ('TG','Amou-Oblo','Moyen-Mono','TG-PLATEAUX',7.32,1.45),
  ('TG','Danyi-Apéyémé','Danyi','TG-PLATEAUX',7.20,0.60),
  ('TG','Sotouboua','Sotouboua','TG-CENTRALE',8.51,0.98),
  ('TG','Tchamba','Tchamba','TG-CENTRALE',8.99,1.42),
  ('TG','Blitta','Blitta','TG-CENTRALE',8.32,0.98),
  ('TG','Bafilo','Assoli','TG-KARA',9.35,1.27),
  ('TG','Kandé','Kéran','TG-KARA',9.96,1.05),
  ('TG','Pagouda','Binah','TG-KARA',9.75,1.35),
  ('TG','Niamtougou','Doufelgou','TG-KARA',9.77,1.11),
  ('TG','Mango','Oti','TG-SAVANES',10.36,0.47),

  ('NE','Agadez','Agadez','NE-AGADEZ',16.97,7.99),
  ('NE','Tahoua','Tahoua','NE-TAHOUA',14.89,5.27),
  ('NE','Dosso','Dosso','NE-DOSSO',13.05,3.19),
  ('NE','Diffa','Diffa','NE-DIFFA',13.32,12.61),
  ('NE','Arlit','Agadez','NE-AGADEZ',18.74,7.39),
  ('NE','Birni N''Konni','Tahoua','NE-TAHOUA',13.80,5.25),
  -- ── Afrique centrale ──────────────────────────────────────────────────────
  -- Angola (provinces)
  ('AO','Luanda','Luanda','AO-LUANDA',-8.84,13.23),
  ('AO','Huambo','Huambo','AO-HUAMBO',-12.78,15.74),
  ('AO','Lobito','Benguela','AO-BENGUELA',-12.36,13.55),
  ('AO','Benguela','Benguela','AO-BENGUELA',-12.58,13.41),
  ('AO','Lubango','Huíla','AO-HUILA',-14.92,13.49),
  ('AO','Cabinda','Cabinda','AO-CABINDA',-5.55,12.20),
  ('AO','Malanje','Malanje','AO-MALANJE',-9.54,16.34),
  ('AO','Namibe','Namibe','AO-NAMIBE',-15.20,12.15),
  ('AO','Kuito','Bié','AO-BIE',-12.39,16.94),
  ('AO','Uíge','Uíge','AO-UIGE',-7.61,15.06),
  -- Cameroun (régions)
  ('CM','Yaoundé','Centre','CM-CENTRE',3.87,11.52),
  ('CM','Douala','Littoral','CM-LITTORAL',4.05,9.70),
  ('CM','Bamenda','Nord-Ouest','CM-NORD-OUEST',5.96,10.15),
  ('CM','Garoua','Nord','CM-NORD',9.30,13.40),
  ('CM','Maroua','Extrême-Nord','CM-EXTREME-NORD',10.60,14.32),
  ('CM','Bafoussam','Ouest','CM-OUEST',5.48,10.42),
  ('CM','Ngaoundéré','Adamaoua','CM-ADAMAOUA',7.32,13.58),
  ('CM','Bertoua','Est','CM-EST',4.58,13.68),
  ('CM','Buéa','Sud-Ouest','CM-SUD-OUEST',4.15,9.24),
  ('CM','Ebolowa','Sud','CM-SUD',2.90,11.15),
  ('CM','Kribi','Sud','CM-SUD',2.94,9.91),
  ('CM','Limbé','Sud-Ouest','CM-SUD-OUEST',4.02,9.20),
  -- République centrafricaine (préfectures)
  ('CF','Bangui','Bangui','CF-BANGUI',4.36,18.55),
  ('CF','Bimbo','Ombella-M''Poko','CF-OMBELLA-MPOKO',4.26,18.52),
  ('CF','Berbérati','Mambéré-Kadéï','CF-MAMBERE-KADEI',4.26,15.79),
  ('CF','Bouar','Nana-Mambéré','CF-NANA-MAMBERE',5.95,15.59),
  ('CF','Bambari','Ouaka','CF-OUAKA',5.77,20.68),
  ('CF','Bossangoa','Ouham','CF-OUHAM',6.49,17.45),
  ('CF','Bria','Haute-Kotto','CF-HAUTE-KOTTO',6.54,21.99),
  ('CF','Bangassou','Mbomou','CF-MBOMOU',4.74,22.82),
  -- Tchad (régions)
  ('TD','N''Djamena','N''Djamena','TD-NDJAMENA',12.11,15.05),
  ('TD','Moundou','Logone Occidental','TD-LOGONE-OCCIDENTAL',8.57,16.08),
  ('TD','Sarh','Moyen-Chari','TD-MOYEN-CHARI',9.14,18.39),
  ('TD','Abéché','Ouaddaï','TD-OUADDAI',13.83,20.83),
  ('TD','Kélo','Tandjilé','TD-TANDJILE',9.31,15.81),
  ('TD','Koumra','Mandoul','TD-MANDOUL',8.91,17.55),
  ('TD','Pala','Mayo-Kebbi Ouest','TD-MAYO-KEBBI-OUEST',9.36,14.90),
  ('TD','Bongor','Mayo-Kebbi Est','TD-MAYO-KEBBI-EST',10.28,15.37),
  ('TD','Am Timan','Salamat','TD-SALAMAT',11.03,20.28),
  ('TD','Faya-Largeau','Borkou','TD-BORKOU',17.92,19.11),
  -- Congo-Brazzaville (départements)
  ('CG','Brazzaville','Brazzaville','CG-BRAZZAVILLE',-4.27,15.28),
  ('CG','Pointe-Noire','Pointe-Noire','CG-POINTE-NOIRE',-4.79,11.85),
  ('CG','Dolisie','Niari','CG-NIARI',-4.20,12.67),
  ('CG','Nkayi','Bouenza','CG-BOUENZA',-4.18,13.29),
  ('CG','Owando','Cuvette','CG-CUVETTE',-0.48,15.90),
  ('CG','Ouésso','Sangha','CG-SANGHA',1.61,16.05),
  ('CG','Impfondo','Likouala','CG-LIKOUALA',1.62,18.06),
  ('CG','Gamboma','Plateaux','CG-PLATEAUX',-1.87,15.86),
  -- République démocratique du Congo (provinces)
  ('CD','Kinshasa','Kinshasa','CD-KINSHASA',-4.33,15.31),
  ('CD','Lubumbashi','Haut-Katanga','CD-HAUT-KATANGA',-11.66,27.48),
  ('CD','Mbuji-Mayi','Kasaï-Oriental','CD-KASAI-ORIENTAL',-6.15,23.60),
  ('CD','Kananga','Kasaï-Central','CD-KASAI-CENTRAL',-5.90,22.42),
  ('CD','Kisangani','Tshopo','CD-TSHOPO',0.52,25.20),
  ('CD','Bukavu','Sud-Kivu','CD-SUD-KIVU',-2.51,28.86),
  ('CD','Goma','Nord-Kivu','CD-NORD-KIVU',-1.68,29.23),
  ('CD','Kolwezi','Lualaba','CD-LUALABA',-10.72,25.47),
  ('CD','Likasi','Haut-Katanga','CD-HAUT-KATANGA',-10.98,26.73),
  ('CD','Matadi','Kongo-Central','CD-KONGO-CENTRAL',-5.82,13.45),
  ('CD','Boma','Kongo-Central','CD-KONGO-CENTRAL',-5.85,13.06),
  ('CD','Uvira','Sud-Kivu','CD-SUD-KIVU',-3.40,29.14),
  ('CD','Tshikapa','Kasaï','CD-KASAI',-6.42,20.80),
  ('CD','Mbandaka','Équateur','CD-EQUATEUR',0.05,18.26),
  -- Guinée équatoriale (provinces)
  ('GQ','Malabo','Bioko Norte','GQ-BIOKO-NORTE',3.75,8.78),
  ('GQ','Bata','Litoral','GQ-LITORAL',1.86,9.77),
  ('GQ','Ebebiyín','Kié-Ntem','GQ-KIE-NTEM',2.15,11.33),
  ('GQ','Mongomo','Wele-Nzas','GQ-WELE-NZAS',1.63,11.31),
  ('GQ','Luba','Bioko Sud','GQ-BIOKO-SUD',3.46,8.55),
  -- Gabon (provinces)
  ('GA','Libreville','Estuaire','GA-ESTUAIRE',0.39,9.45),
  ('GA','Port-Gentil','Ogooué-Maritime','GA-OGOQUE-MARITIME',-0.72,8.78),
  ('GA','Franceville','Haut-Ogooué','GA-HAUT-OGOQUE',-1.63,13.58),
  ('GA','Oyem','Woleu-Ntem','GA-WOLEU-NTEM',1.60,11.58),
  ('GA','Moanda','Haut-Ogooué','GA-HAUT-OGOQUE',-1.57,13.20),
  ('GA','Lambaréné','Moyen-Ogooué','GA-MOYEN-OGOQUE',-0.70,10.23),
  ('GA','Mouila','Ngounié','GA-NGOUNIE',-1.87,11.06),
  ('GA','Tchibanga','Nyanga','GA-NYANGA',-2.93,10.99),
  ('GA','Makokou','Ogooué-Ivindo','GA-OGOQUE-IVINDO',0.57,12.86),
  -- São Tomé-et-Príncipe (districts)
  ('ST','São Tomé','São Tomé','ST-SAO-TOME',0.34,6.73),
  ('ST','Santo António','Príncipe','ST-PRINCIPE',1.64,7.41),
  ('ST','Neves','Lembá','ST-LEMBA',0.36,6.55),
  ('ST','Trindade','Mé-Zóchi','ST-ME-ZOCHI',0.30,6.68),

  -- ── Afrique de l'Est & océan Indien ───────────────────────────────────────
  -- Burundi (provinces)
  ('BI','Bujumbura','Bujumbura Mairie','BI-BUJUMBURA-MAIRIE',-3.38,29.36),
  ('BI','Gitega','Gitega','BI-GITEGA',-3.43,29.93),
  ('BI','Ngozi','Ngozi','BI-NGOZI',-2.91,29.83),
  ('BI','Rumonge','Rumonge','BI-RUMONGE',-3.97,29.43),
  ('BI','Muyinga','Muyinga','BI-MUYINGA',-2.85,30.34),
  ('BI','Ruyigi','Ruyigi','BI-RUYIGI',-3.48,30.25),
  ('BI','Kayanza','Kayanza','BI-KAYANZA',-2.92,29.63),
  ('BI','Makamba','Makamba','BI-MAKAMBA',-4.13,29.80),
  -- Comores (îles)
  ('KM','Moroni','Grande Comore','KM-GRANDE-COMORE',-11.70,43.26),
  ('KM','Mutsamudu','Anjouan','KM-ANJOUAN',-12.17,44.39),
  ('KM','Fomboni','Mohéli','KM-MOHELI',-12.28,43.74),
  ('KM','Domoni','Anjouan','KM-ANJOUAN',-12.25,44.53),
  ('KM','Mitsamiouli','Grande Comore','KM-GRANDE-COMORE',-11.38,43.30),
  -- Djibouti (régions)
  ('DJ','Djibouti','Djibouti','DJ-DJIBOUTI',11.59,43.15),
  ('DJ','Ali Sabieh','Ali Sabieh','DJ-ALI-SABIEH',11.16,42.71),
  ('DJ','Dikhil','Dikhil','DJ-DIKHIL',11.10,42.38),
  ('DJ','Tadjourah','Tadjourah','DJ-TADJOURAH',11.79,42.88),
  ('DJ','Obock','Obock','DJ-OBOCK',11.96,43.29),
  ('DJ','Arta','Arta','DJ-ARTA',11.52,42.84),
  -- Érythrée (régions)
  ('ER','Asmara','Maekel','ER-MAEKEL',15.34,38.93),
  ('ER','Keren','Anseba','ER-ANSEBA',15.78,38.45),
  ('ER','Massawa','Semien-Keih-Bahri','ER-SEMIEN-KEIH-BAHRI',15.61,39.45),
  ('ER','Assab','Debub-Keih-Bahri','ER-DEBUB-KEIH-BAHRI',13.01,42.73),
  ('ER','Mendefera','Debub','ER-DEBUB',14.89,38.81),
  ('ER','Barentu','Gash-Barka','ER-GASH-BARKA',15.11,37.59),
  -- Éthiopie (régions / villes-régions)
  ('ET','Addis-Abeba','Addis-Abeba','ET-ADDIS-ABEBA',9.03,38.74),
  ('ET','Dire Dawa','Dire Dawa','ET-DIRE-DAWA',9.59,41.87),
  ('ET','Mekele','Tigré','ET-TIGRE',13.50,39.47),
  ('ET','Gondar','Amhara','ET-AMHARA',12.60,37.47),
  ('ET','Bahir Dar','Amhara','ET-AMHARA',11.59,37.39),
  ('ET','Hawassa','Sidama','ET-SIDAMA',7.06,38.48),
  ('ET','Adama','Oromia','ET-OROMIA',8.54,39.27),
  ('ET','Jimma','Oromia','ET-OROMIA',7.67,36.83),
  ('ET','Dessie','Amhara','ET-AMHARA',11.13,39.63),
  ('ET','Djidjiga','Somali','ET-SOMALI',9.35,42.80),
  ('ET','Arba Minch','Éthiopie du Sud','ET-ETHIOPIE-DU-SUD',6.03,37.55),
  ('ET','Nekemte','Oromia','ET-OROMIA',9.09,36.55),
  -- Kenya (comtés)
  ('KE','Nairobi','Nairobi','KE-NAIROBI',-1.29,36.82),
  ('KE','Mombasa','Mombasa','KE-MOMBASA',-4.04,39.67),
  ('KE','Kisumu','Kisumu','KE-KISUMU',-0.09,34.77),
  ('KE','Nakuru','Nakuru','KE-NAKURU',-0.30,36.07),
  ('KE','Eldoret','Uasin Gishu','KE-UASIN-GISHU',0.52,35.27),
  ('KE','Thika','Kiambu','KE-KIAMBU',-1.03,37.07),
  ('KE','Malindi','Kilifi','KE-KILIFI',-3.22,40.12),
  ('KE','Kitale','Trans Nzoia','KE-TRANS-NZOIA',1.01,35.00),
  ('KE','Nyeri','Nyeri','KE-NYERI',-0.42,36.95),
  ('KE','Garissa','Garissa','KE-GARISSA',-0.45,39.66),
  ('KE','Kakamega','Kakamega','KE-KAKAMEGA',0.28,34.75),
  ('KE','Meru','Meru','KE-MERU',0.05,37.65),
  -- Madagascar (régions)
  ('MG','Antananarivo','Analamanga','MG-ANALAMANGA',-18.91,47.53),
  ('MG','Toamasina','Atsinanana','MG-ATSINANANA',-18.15,49.40),
  ('MG','Antsirabe','Vakinankaratra','MG-VAKINANKARATRA',-19.87,47.03),
  ('MG','Fianarantsoa','Haute Matsiatra','MG-HAUTE-MATSIATRA',-21.45,47.09),
  ('MG','Mahajanga','Boeny','MG-BOENY',-15.72,46.32),
  ('MG','Toliara','Atsimo-Andrefana','MG-ATSIMO-ANDREFANA',-23.36,43.67),
  ('MG','Antsiranana','Diana','MG-DIANA',-12.28,49.29),
  ('MG','Ambovombe','Androy','MG-ANDROY',-25.18,46.09),
  ('MG','Sambava','Sava','MG-SAVA',-14.27,50.17),
  ('MG','Manakara','Vatovavy','MG-VATOVAVY',-22.14,48.01),
  -- Maurice (districts)
  ('MU','Port-Louis','Port-Louis','MU-PORT-LOUIS',-20.16,57.50),
  ('MU','Beau-Bassin','Plaines Wilhems','MU-PLAINES-WILHEMS',-20.24,57.47),
  ('MU','Vacoas-Phœnix','Plaines Wilhems','MU-PLAINES-WILHEMS',-20.30,57.48),
  ('MU','Curepipe','Plaines Wilhems','MU-PLAINES-WILHEMS',-20.31,57.52),
  ('MU','Quatre Bornes','Plaines Wilhems','MU-PLAINES-WILHEMS',-20.26,57.48),
  ('MU','Mahébourg','Grand Port','MU-GRAND-PORT',-20.41,57.70),
  ('MU','Triolet','Pamplemousses','MU-PAMPLEMOUSSES',-20.05,57.55),
  ('MU','Goodlands','Rivière du Rempart','MU-RIVIERE-DU-REMPART',-20.04,57.65),
  -- Malawi (régions)
  ('MW','Lilongwe','Centre','MW-CENTRE',-13.97,33.79),
  ('MW','Blantyre','Sud','MW-SUD',-15.79,35.00),
  ('MW','Mzuzu','Nord','MW-NORD',-11.47,34.02),
  ('MW','Zomba','Sud','MW-SUD',-15.39,35.32),
  ('MW','Kasungu','Centre','MW-CENTRE',-13.03,33.48),
  ('MW','Mangochi','Sud','MW-SUD',-14.48,35.26),
  ('MW','Karonga','Nord','MW-NORD',-9.93,33.93),
  ('MW','Salima','Centre','MW-CENTRE',-13.78,34.46),

  -- Mozambique (provinces)
  ('MZ','Maputo','Maputo','MZ-MAPUTO',-25.97,32.57),
  ('MZ','Matola','Maputo','MZ-MAPUTO',-25.96,32.46),
  ('MZ','Beira','Sofala','MZ-SOFALA',-19.84,34.84),
  ('MZ','Nampula','Nampula','MZ-NAMPULA',-15.12,39.27),
  ('MZ','Chimoio','Manica','MZ-MANICA',-19.12,33.48),
  ('MZ','Nacala','Nampula','MZ-NAMPULA',-14.54,40.68),
  ('MZ','Quelimane','Zambézia','MZ-ZAMBEZIA',-17.88,36.89),
  ('MZ','Tete','Tete','MZ-TETE',-16.16,33.59),
  ('MZ','Pemba','Cabo Delgado','MZ-CABO-DELGADO',-12.97,40.52),
  ('MZ','Xai-Xai','Gaza','MZ-GAZA',-25.05,33.64),
  ('MZ','Lichinga','Niassa','MZ-NIASSA',-13.31,35.24),
  ('MZ','Inhambane','Inhambane','MZ-INHAMBANE',-23.87,35.38),
  -- Rwanda (provinces / ville de Kigali)
  ('RW','Kigali','Kigali','RW-KIGALI',-1.95,30.06),
  ('RW','Huye','Sud','RW-SUD',-2.60,29.74),
  ('RW','Muhanga','Sud','RW-SUD',-2.08,29.76),
  ('RW','Musanze','Nord','RW-NORD',-1.50,29.63),
  ('RW','Rubavu','Ouest','RW-OUEST',-1.70,29.26),
  ('RW','Byumba','Nord','RW-NORD',-1.58,30.07),
  ('RW','Karongi','Ouest','RW-OUEST',-2.06,29.35),
  ('RW','Rwamagana','Est','RW-EST',-1.95,30.43),
  ('RW','Nyagatare','Est','RW-EST',-1.29,30.33),
  -- Seychelles (îles)
  ('SC','Victoria','Mahé','SC-MAHE',-4.62,55.45),
  ('SC','Anse Royale','Mahé','SC-MAHE',-4.74,55.51),
  ('SC','Beau Vallon','Mahé','SC-MAHE',-4.62,55.43),
  ('SC','Takamaka','Mahé','SC-MAHE',-4.77,55.50),
  -- Somalie (régions)
  ('SO','Mogadiscio','Banadir','SO-BANADIR',2.05,45.34),
  ('SO','Hargeisa','Somaliland','SO-SOMALILAND',9.56,44.07),
  ('SO','Bosaso','Bari','SO-BARI',11.28,49.18),
  ('SO','Kismayo','Jubaland','SO-JUBALAND',-0.36,42.55),
  ('SO','Baidoa','Bay','SO-BAY',3.11,43.65),
  ('SO','Galkayo','Mudug','SO-MUDUG',6.77,47.43),
  ('SO','Berbera','Somaliland','SO-SOMALILAND',10.44,45.01),
  ('SO','Beledweyne','Hiran','SO-HIRAN',4.74,45.20),
  -- Soudan du Sud (États)
  ('SS','Djouba','Équatoria central','SS-EQUATORIA-CENTRAL',4.85,31.58),
  ('SS','Wau','Bahr el Ghazal occidental','SS-BAHR-EL-GHAZAL-OCCIDENTAL',7.70,28.00),
  ('SS','Malakal','Haut-Nil','SS-HAUT-NIL',9.53,31.66),
  ('SS','Yei','Équatoria central','SS-EQUATORIA-CENTRAL',4.09,30.68),
  ('SS','Aweil','Bahr el Ghazal du Nord','SS-BAHR-EL-GHAZAL-DU-NORD',8.77,27.40),
  ('SS','Bentiu','Unité','SS-UNITE',9.23,29.80),
  ('SS','Torit','Équatoria oriental','SS-EQUATORIA-ORIENTAL',4.41,32.57),
  ('SS','Rumbek','Lacs','SS-LACS',6.80,29.68),
  -- Tanzanie (régions)
  ('TZ','Dar es Salaam','Dar es Salaam','TZ-DAR-ES-SALAAM',-6.79,39.21),
  ('TZ','Dodoma','Dodoma','TZ-DODOMA',-6.16,35.75),
  ('TZ','Mwanza','Mwanza','TZ-MWANZA',-2.52,32.90),
  ('TZ','Arusha','Arusha','TZ-ARUSHA',-3.37,36.68),
  ('TZ','Mbeya','Mbeya','TZ-MBEYA',-8.90,33.46),
  ('TZ','Morogoro','Morogoro','TZ-MOROGORO',-6.82,37.66),
  ('TZ','Tanga','Tanga','TZ-TANGA',-5.07,39.10),
  ('TZ','Zanzibar','Zanzibar','TZ-ZANZIBAR',-6.16,39.20),
  ('TZ','Kigoma','Kigoma','TZ-KIGOMA',-4.88,29.63),
  ('TZ','Moshi','Kilimandjaro','TZ-KILIMANDJARO',-3.34,37.34),
  ('TZ','Iringa','Iringa','TZ-IRINGA',-7.77,35.69),
  ('TZ','Musoma','Mara','TZ-MARA',-1.50,33.80),
  -- Ouganda (régions / districts)
  ('UG','Kampala','Kampala','UG-KAMPALA',0.32,32.58),
  ('UG','Gulu','Gulu','UG-GULU',2.77,32.30),
  ('UG','Lira','Lira','UG-LIRA',2.25,32.90),
  ('UG','Mbarara','Mbarara','UG-MBARARA',-0.61,30.65),
  ('UG','Jinja','Jinja','UG-JINJA',0.42,33.20),
  ('UG','Mbale','Mbale','UG-MBALE',1.08,34.18),
  ('UG','Masaka','Masaka','UG-MASAKA',-0.34,31.73),
  ('UG','Fort Portal','Kabarole','UG-KABAROLE',0.66,30.27),
  ('UG','Arua','Arua','UG-ARUA',3.02,30.91),
  ('UG','Entebbe','Wakiso','UG-WAKISO',0.05,32.46),
  ('UG','Soroti','Soroti','UG-SOROTI',1.71,33.61),
  -- Zambie (provinces)
  ('ZM','Lusaka','Lusaka','ZM-LUSAKA',-15.42,28.28),
  ('ZM','Kitwe','Copperbelt','ZM-COPPERBELT',-12.80,28.21),
  ('ZM','Ndola','Copperbelt','ZM-COPPERBELT',-12.96,28.63),
  ('ZM','Kabwe','Central','ZM-CENTRAL',-14.45,28.45),
  ('ZM','Chingola','Copperbelt','ZM-COPPERBELT',-12.53,27.85),
  ('ZM','Livingstone','Sud','ZM-SUD',-17.85,25.86),
  ('ZM','Luanshya','Copperbelt','ZM-COPPERBELT',-13.14,28.42),
  ('ZM','Chipata','Est','ZM-EST',-13.63,32.65),
  ('ZM','Kasama','Nord','ZM-NORD',-10.21,31.18),
  ('ZM','Mongu','Ouest','ZM-OUEST',-15.25,23.13),
  -- Zimbabwe (provinces)
  ('ZW','Harare','Harare','ZW-HARARE',-17.83,31.05),
  ('ZW','Bulawayo','Bulawayo','ZW-BULAWAYO',-20.15,28.58),
  ('ZW','Chitungwiza','Harare','ZW-HARARE',-18.01,31.07),
  ('ZW','Mutare','Manicaland','ZW-MANICALAND',-18.97,32.67),
  ('ZW','Gweru','Midlands','ZW-MIDLANDS',-19.45,29.82),
  ('ZW','Kwekwe','Midlands','ZW-MIDLANDS',-18.93,29.81),
  ('ZW','Masvingo','Masvingo','ZW-MASVINGO',-20.07,30.83),
  ('ZW','Victoria Falls','Matabeleland Nord','ZW-MATABELELAND-NORD',-17.93,25.83),
  ('ZW','Hwange','Matabeleland Nord','ZW-MATABELELAND-NORD',-18.36,26.50),

  -- ── Afrique australe ──────────────────────────────────────────────────────
  -- Botswana (districts)
  ('BW','Gaborone','Sud-Est','BW-SUD-EST',-24.66,25.91),
  ('BW','Francistown','Nord-Est','BW-NORD-EST',-21.17,27.51),
  ('BW','Maun','Nord-Ouest','BW-NORD-OUEST',-19.98,23.42),
  ('BW','Serowe','Centre','BW-CENTRE',-22.39,26.71),
  ('BW','Selebi-Phikwe','Centre','BW-CENTRE',-21.98,27.84),
  ('BW','Molepolole','Kweneng','BW-KWENENG',-24.41,25.50),
  ('BW','Kanye','Sud','BW-SUD',-24.97,25.33),
  ('BW','Palapye','Centre','BW-CENTRE',-22.55,27.13),
  -- Lesotho (districts)
  ('LS','Maseru','Maseru','LS-MASERU',-29.31,27.48),
  ('LS','Teyateyaneng','Berea','LS-BEREA',-29.15,27.74),
  ('LS','Mafeteng','Mafeteng','LS-MAFETENG',-29.82,27.24),
  ('LS','Hlotse','Leribe','LS-LERIBE',-28.87,28.05),
  ('LS','Mohale''s Hoek','Mohale''s Hoek','LS-MOHALES-HOEK',-30.15,27.48),
  ('LS','Maputsoe','Leribe','LS-LERIBE',-28.89,27.90),
  ('LS','Quthing','Quthing','LS-QUTHING',-30.40,27.70),
  ('LS','Butha-Buthe','Butha-Buthe','LS-BUTHA-BUTHE',-28.77,28.25),
  -- Namibie (régions)
  ('NA','Windhoek','Khomas','NA-KHOMAS',-22.56,17.08),
  ('NA','Walvis Bay','Erongo','NA-ERONGO',-22.96,14.51),
  ('NA','Swakopmund','Erongo','NA-ERONGO',-22.68,14.53),
  ('NA','Rundu','Kavango Est','NA-KAVANGO-EST',-17.93,19.77),
  ('NA','Oshakati','Oshana','NA-OSHANA',-17.79,15.70),
  ('NA','Katima Mulilo','Zambezi','NA-ZAMBEZI',-17.50,24.28),
  ('NA','Grootfontein','Otjozondjupa','NA-OTJOZONDJUPA',-19.57,18.10),
  ('NA','Keetmanshoop','ǁKaras','NA-KARAS',-26.58,18.13),
  -- Afrique du Sud (provinces)
  ('ZA','Johannesburg','Gauteng','ZA-GAUTENG',-26.20,28.05),
  ('ZA','Le Cap','Cap-Occidental','ZA-CAP-OCCIDENTAL',-33.92,18.42),
  ('ZA','Durban','KwaZulu-Natal','ZA-KWAZULU-NATAL',-29.86,31.02),
  ('ZA','Pretoria','Gauteng','ZA-GAUTENG',-25.75,28.19),
  ('ZA','Gqeberha','Cap-Oriental','ZA-CAP-ORIENTAL',-33.96,25.60),
  ('ZA','Bloemfontein','État-Libre','ZA-ETAT-LIBRE',-29.09,26.21),
  ('ZA','East London','Cap-Oriental','ZA-CAP-ORIENTAL',-33.02,27.90),
  ('ZA','Polokwane','Limpopo','ZA-LIMPOPO',-23.90,29.45),
  ('ZA','Mbombela','Mpumalanga','ZA-MPUMALANGA',-25.47,30.97),
  ('ZA','Kimberley','Cap-Nord','ZA-CAP-NORD',-28.73,24.76),
  ('ZA','Pietermaritzburg','KwaZulu-Natal','ZA-KWAZULU-NATAL',-29.62,30.39),
  ('ZA','Rustenburg','Nord-Ouest','ZA-NORD-OUEST',-25.67,27.24),
  ('ZA','Mthatha','Cap-Oriental','ZA-CAP-ORIENTAL',-31.59,28.78),
  -- Eswatini (régions)
  ('SZ','Mbabane','Hhohho','SZ-HHOHHO',-26.32,31.14),
  ('SZ','Manzini','Manzini','SZ-MANZINI',-26.50,31.38),
  ('SZ','Siteki','Lubombo','SZ-LUBOMBO',-26.45,31.95),
  ('SZ','Nhlangano','Shiselweni','SZ-SHISELWENI',-27.12,31.20),
  ('SZ','Piggs Peak','Hhohho','SZ-HHOHHO',-25.96,31.25),
  ('SZ','Big Bend','Lubombo','SZ-LUBOMBO',-26.82,31.93)
-- Une valeur déjà saisie n'est JAMAIS écrasée : on ne complète que les vides.
ON CONFLICT (country_code, name) DO UPDATE
  SET region    = COALESCE(public.delivery_cities.region, EXCLUDED.region),
      zone_code = COALESCE(public.delivery_cities.zone_code, EXCLUDED.zone_code),
      lat       = COALESCE(public.delivery_cities.lat, EXCLUDED.lat),
      lng       = COALESCE(public.delivery_cities.lng, EXCLUDED.lng);

-- ─── Positions des villes amorcees en 60 ─────────────────────────────────────
-- 60_seller_coverage_zones.sql a insere ces villes SANS coordonnees : on les
-- complete ici (et jamais on ne remplace une position deja connue). Sans elles,
-- IBXpress ne pourrait pas calculer de distance depuis/vers ces villes.
UPDATE public.delivery_cities AS c
   SET lat = v.lat,
       lng = v.lng
  FROM (VALUES
    ('BJ','Cotonou',6.37,2.42),
    ('BJ','Porto-Novo',6.50,2.60),
    ('BJ','Parakou',9.35,2.63),
    ('BJ','Abomey-Calavi',6.45,2.36),
    ('BJ','Natitingou',10.30,1.38),
    ('GH','Accra',5.56,-0.20),
    ('GH','Tema',5.67,0.02),
    ('GH','Kumasi',6.69,-1.62),
    ('GH','Tamale',9.40,-0.84),
    ('GH','Takoradi',4.90,-1.76),
    ('GH','Cape Coast',5.11,-1.25),
    ('CI','Abidjan',5.36,-4.01),
    ('CI','Yamoussoukro',6.83,-5.29),
    ('CI','Bouaké',7.69,-5.03),
    ('CI','Korhogo',9.46,-5.63),
    ('CI','San-Pédro',4.75,-6.64),
    ('CI','Man',7.41,-7.55),
    ('SN','Dakar',14.69,-17.44),
    ('SN','Thiès',14.79,-16.93),
    ('SN','Touba',14.85,-15.88),
    ('SN','Saint-Louis',16.03,-16.49),
    ('SN','Ziguinchor',12.57,-16.27)
  ) AS v (country_code, name, lat, lng)
 WHERE c.country_code = v.country_code
   AND c.name = v.name
   AND (c.lat IS NULL OR c.lng IS NULL);

-- ─── Verification (lecture seule) ────────────────────────────────────────────
-- Villes de reference par pays africain : un pays sans ville ne peut pas avoir
-- de zone locale ou nationale cote vendeur.
-- SELECT c.country_code, c.name, count(v.id) AS villes
--   FROM public.delivery_countries c
--   LEFT JOIN public.delivery_cities v ON v.country_code = c.country_code
--  WHERE c.country_code IN (
--    'DZ','AO','BJ','BW','BF','BI','CM','CV','CF','TD','KM','CG','CD','CI','DJ','EG',
--    'GQ','ER','SZ','ET','GA','GM','GH','GN','GW','KE','LS','LR','LY','MG','MW','ML',
--    'MR','MU','MA','MZ','NA','NE','NG','RW','ST','SN','SC','SL','SO','ZA','SS','SD',
--    'TZ','TG','TN','UG','ZM','ZW')
--  GROUP BY c.country_code, c.name
--  ORDER BY villes ASC, c.name ASC;

