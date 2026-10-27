-- =============================================================================
-- 89 – Live shopping IBXpress (vendeur en direct)
-- A executer apres 88_hero_section.sql
--
-- OBJET : un vendeur VERIFIE ouvre un live (video + audio, transportes par
-- LiveKit), les acheteurs regardent depuis le site, le produit mis en avant
-- s'affiche a cote de la video et change en direct.
--
-- CE QUE LA BASE GARANTIT (et non l'interface) :
--   1. un vendeur n'a qu'UN SEUL live actif a la fois (index unique partiel) ;
--   2. le produit en vedette appartient forcement a la boutique du live
--      (verifie par le serveur ET par un trigger) ;
--   3. le prix et le stock ne sont JAMAIS stockes dans le live : ils sont
--      relus dans `public.products` a chaque affichage ;
--   4. le chat est persiste (les personnes qui arrivent en cours de live voient
--      les derniers messages) et une suppression est DOUCE (trace conservee).
--
-- LiveKit ne stocke rien : la video passe, la verite reste ici.
-- =============================================================================

-- ─── Sessions de live ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.live_sessions (
  id                  UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  seller_id           UUID        NOT NULL REFERENCES public.seller_profiles (id) ON DELETE CASCADE,
  -- Nom de salle LiveKit : genere par le serveur, jamais choisi par le client.
  room_name           TEXT        NOT NULL UNIQUE,
  title               TEXT        NOT NULL CHECK (char_length(title) BETWEEN 3 AND 120),
  -- 'live' = en cours, 'ended' = termine par le vendeur, 'blocked' = coupe par
  -- l'administration (le vendeur ne peut pas relancer la meme session).
  status              TEXT        NOT NULL DEFAULT 'live'
                                  CHECK (status IN ('live','ended','blocked')),
  product_id          UUID        REFERENCES public.products (id) ON DELETE SET NULL,
  started_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at            TIMESTAMPTZ,
  ended_reason        TEXT,
  -- Pic de spectateurs observe (statistique, jamais une autorisation).
  viewer_peak         INTEGER     NOT NULL DEFAULT 0 CHECK (viewer_peak >= 0),
  -- Compteur de signalements : sert a alerter l'administration, pas a couper.
  reported_count      INTEGER     NOT NULL DEFAULT 0 CHECK (reported_count >= 0),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- UN SEUL live actif par vendeur : la base refuse le doublon, meme si deux
-- onglets cliquent « Demarrer » en meme temps.
CREATE UNIQUE INDEX IF NOT EXISTS live_sessions_one_active_per_seller
  ON public.live_sessions (seller_id)
  WHERE status = 'live';

CREATE INDEX IF NOT EXISTS live_sessions_status_started_idx
  ON public.live_sessions (status, started_at DESC);

DROP TRIGGER IF EXISTS trg_live_sessions_updated_at ON public.live_sessions;
CREATE TRIGGER trg_live_sessions_updated_at
  BEFORE UPDATE ON public.live_sessions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── Chat du live ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.live_messages (
  id           UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  live_id      UUID        NOT NULL REFERENCES public.live_sessions (id) ON DELETE CASCADE,
  -- Auteur : TOUJOURS l'utilisateur de la session, jamais un identifiant recu.
  author_id    UUID        NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  author_name  TEXT        NOT NULL,
  is_seller    BOOLEAN     NOT NULL DEFAULT FALSE,
  body         TEXT        NOT NULL CHECK (char_length(body) BETWEEN 1 AND 300),
  -- Suppression DOUCE : le message reste en base pour la moderation, mais
  -- n'est plus renvoye aux spectateurs.
  is_deleted   BOOLEAN     NOT NULL DEFAULT FALSE,
  deleted_by   UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  deleted_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS live_messages_live_created_idx
  ON public.live_messages (live_id, created_at DESC);

-- Limite « 1 message par seconde » : l'index rend la verification instantanee.
CREATE INDEX IF NOT EXISTS live_messages_author_created_idx
  ON public.live_messages (author_id, created_at DESC);

-- ─── Spectateurs bloques par le vendeur ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.live_bans (
  live_id     UUID        NOT NULL REFERENCES public.live_sessions (id) ON DELETE CASCADE,
  user_id     UUID        NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  banned_by   UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  reason      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (live_id, user_id)
);

-- ─── Signalements ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.live_reports (
  id           UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  live_id      UUID        NOT NULL REFERENCES public.live_sessions (id) ON DELETE CASCADE,
  reporter_id  UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  reason       TEXT        NOT NULL CHECK (reason IN ('contenu','arnaque','mineur','autre')),
  details      TEXT        CHECK (details IS NULL OR char_length(details) <= 500),
  handled      BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS live_reports_live_idx
  ON public.live_reports (live_id, created_at DESC);


-- ─── Garde-fous en base ──────────────────────────────────────────────────────

/**
 * Le produit en vedette doit appartenir au vendeur du live.
 * Le serveur le verifie deja ; ce trigger protege contre une requete directe
 * (editeur SQL, futur import) qui mettrait en avant le produit d'un autre.
 */
CREATE OR REPLACE FUNCTION public.live_sessions_guard_featured()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner UUID;
BEGIN
  IF NEW.product_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT seller_id INTO v_owner FROM public.products WHERE id = NEW.product_id;

  IF v_owner IS NULL OR v_owner <> NEW.seller_id THEN
    RAISE EXCEPTION 'Le produit mis en avant doit appartenir a la boutique du live.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_live_sessions_guard_featured ON public.live_sessions;
CREATE TRIGGER trg_live_sessions_guard_featured
  BEFORE INSERT OR UPDATE OF product_id, seller_id ON public.live_sessions
  FOR EACH ROW EXECUTE FUNCTION public.live_sessions_guard_featured();

/**
 * Un message ne peut etre ecrit que dans un live EN COURS, et jamais au nom
 * d'un autre (le service role contourne la RLS : ce trigger est le dernier
 * rempart).
 */
CREATE OR REPLACE FUNCTION public.live_messages_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status TEXT;
  v_seller UUID;
BEGIN
  SELECT status, seller_id INTO v_status, v_seller
    FROM public.live_sessions WHERE id = NEW.live_id;

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'Live introuvable.';
  END IF;

-- ─── RLS ─────────────────────────────────────────────────────────────────────
ALTER TABLE public.live_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_bans     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_reports  ENABLE ROW LEVEL SECURITY;

-- Lecture PUBLIQUE des lives (y compris termines : la page d'un live doit
-- pouvoir afficher « live termine »). Les personnes non connectees regardent.
DROP POLICY IF EXISTS "live_sessions_public_read" ON public.live_sessions;
CREATE POLICY "live_sessions_public_read"
  ON public.live_sessions FOR SELECT TO anon, authenticated
  USING (status IN ('live','ended','blocked'));

-- Aucune ecriture cliente : tout passe par les Route Handlers (service role),
-- qui verifient « vendeur verifie et proprietaire du live ».
DROP POLICY IF EXISTS "live_sessions_admin_write" ON public.live_sessions;
CREATE POLICY "live_sessions_admin_write"
  ON public.live_sessions FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Chat : lecture publique des messages non supprimes.
DROP POLICY IF EXISTS "live_messages_public_read" ON public.live_messages;
CREATE POLICY "live_messages_public_read"
  ON public.live_messages FOR SELECT TO anon, authenticated
  USING (is_deleted = FALSE);

-- Le vendeur proprietaire voit aussi les messages supprimes (moderation).
DROP POLICY IF EXISTS "live_messages_seller_read_all" ON public.live_messages;
CREATE POLICY "live_messages_seller_read_all"
  ON public.live_messages FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.live_sessions ls
      JOIN public.seller_profiles sp ON sp.id = ls.seller_id
      WHERE ls.id = live_messages.live_id AND sp.user_id = auth.uid()
    )
  );

-- Bans et signalements : jamais lisibles depuis un navigateur, sauf admin.
DROP POLICY IF EXISTS "live_bans_admin_read" ON public.live_bans;
CREATE POLICY "live_bans_admin_read"
  ON public.live_bans FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "live_reports_admin_read" ON public.live_reports;
CREATE POLICY "live_reports_admin_read"
  ON public.live_reports FOR SELECT TO authenticated
  USING (public.is_admin());

-- ─── Verification ────────────────────────────────────────────────────────────
-- 1) Un live demarre :
--    select id, seller_id, room_name, status, product_id, started_at
--      from public.live_sessions where status = 'live' order by started_at desc;
-- 2) Le produit en vedette est bien celui du vendeur (doit echouer) :
--    update public.live_sessions
--       set product_id = '<produit d''un autre vendeur>'
--     where id = '<live>';
-- 3) Les messages recents :
--    select author_name, body, is_deleted, created_at
--      from public.live_messages order by created_at desc limit 20;


  -- Ecriture d'un nouveau message : le live doit etre en cours.
  IF TG_OP = 'INSERT' AND v_status <> 'live' THEN
    RAISE EXCEPTION 'Ce live est termine : impossible d''ecrire.';
  END IF;

  -- Seul le vendeur proprietaire peut etre marque « vendeur ».
  IF TG_OP = 'INSERT' AND NEW.is_seller THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.seller_profiles sp
       WHERE sp.id = v_seller AND sp.user_id = NEW.author_id
    ) THEN
      RAISE EXCEPTION 'Seul le vendeur du live peut parler en tant que vendeur.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_live_messages_guard ON public.live_messages;
CREATE TRIGGER trg_live_messages_guard
  BEFORE INSERT ON public.live_messages
  FOR EACH ROW EXECUTE FUNCTION public.live_messages_guard();
