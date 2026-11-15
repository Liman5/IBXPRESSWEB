-- ═══════════════════════════════════════════════════════════════════════════════
-- IBXpress – BLOG (migration 105)
--
-- POURQUOI : la page `/blog` affichait des articles CODÉS EN DUR (`MOCK_POSTS`)
-- et `/blog/{slug}` renvoyait toujours un faux contenu. Les articles vivent
-- désormais en base, publiés depuis l'administration, avec leur visuel stocké
-- dans R2 (dossier `blog/` du bucket PUBLIC).
--
-- CONTENU DE CETTE MIGRATION
--   1. table `blog_posts` (article, statut, catégorie, tags, visuel, vues) ;
--   2. index (slug unique, liste publiée, catégorie) ;
--   3. RLS : lecture PUBLIQUE des seuls articles publiés ; écriture réservée au
--      service role (l'API vérifie `requireAdmin`) ;
--   4. reprise des 6 articles de démonstration (idempotent, `ON CONFLICT`).
--
-- AUCUNE AUTRE TABLE N'EST TOUCHÉE.
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.blog_posts (
  id                UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  slug              TEXT          NOT NULL,
  title             TEXT          NOT NULL,
  excerpt           TEXT,
  content           TEXT          NOT NULL,
  category          TEXT,
  tags              TEXT[]        NOT NULL DEFAULT '{}',
  cover_image_url   TEXT,
  -- Clé d'objet R2 (bucket public, dossier `blog/`) : permet de retrouver le
  -- fichier même si le domaine public change. `NULL` = visuel externe/absent.
  cover_object_key  TEXT,
  author_name       TEXT          NOT NULL DEFAULT 'IBXpress',
  status            TEXT          NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft', 'published')),
  views             INTEGER       NOT NULL DEFAULT 0 CHECK (views >= 0),
  published_at      TIMESTAMPTZ,
  created_by        UUID          REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS blog_posts_slug_key ON public.blog_posts (slug);

-- Liste publique : uniquement les publiés, du plus récent au plus ancien.
CREATE INDEX IF NOT EXISTS idx_blog_posts_published
  ON public.blog_posts (published_at DESC)
  WHERE status = 'published';

CREATE INDEX IF NOT EXISTS idx_blog_posts_category ON public.blog_posts (category);

-- ─── RLS ──────────────────────────────────────────────────────────────────────
ALTER TABLE public.blog_posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS blog_posts_public_read ON public.blog_posts;
CREATE POLICY blog_posts_public_read
  ON public.blog_posts FOR SELECT
  TO anon, authenticated
  USING (status = 'published');

-- Écriture : service role uniquement (PostgREST l'ignore car il bypasse RLS).
-- Aucune policy INSERT/UPDATE/DELETE n'est créée : aucune clé anonyme ne peut
-- publier, modifier ou supprimer un article.

-- ─── `updated_at` automatique ────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.touch_blog_post_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_touch_blog_post ON public.blog_posts;
CREATE TRIGGER trg_touch_blog_post
  BEFORE UPDATE ON public.blog_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_blog_post_updated_at();

-- ═══════════════════════════════════════════════════════════════════════════════
-- REPRISE DES 6 ARTICLES DE DÉMONSTRATION (auparavant codés en dur)
--
-- Les textes, catégories, dates et visuels sont ceux qui étaient affichés dans
-- `app/blog/page.jsx`. Les compteurs de vues sont les valeurs de démonstration :
-- pour repartir de zéro sur des statistiques honnêtes :
--     UPDATE public.blog_posts SET views = 0;
-- Idempotent : `ON CONFLICT (slug) DO NOTHING` — réexécuter ne modifie rien.
-- ═══════════════════════════════════════════════════════════════════════════════

INSERT INTO public.blog_posts
  (slug, title, excerpt, content, category, tags, cover_image_url,
   author_name, status, views, published_at)
VALUES
  (
    '10-strategies-pour-booster-vos-ventes-en-ligne',
    $t$10 stratégies pour booster vos ventes en ligne$t$,
    $t$Découvrez les meilleures pratiques pour augmenter vos conversions et fidéliser vos clients dans le commerce en ligne.$t$,
    $t$Vendre en ligne ne se résume pas à publier un produit. Les boutiques qui progressent travaillent trois leviers : la clarté de l'offre, la confiance et la relance.

Premier levier : une fiche produit honnête. Des photos réelles, un prix affiché avec sa devise, des délais de livraison annoncés simplement. Un acheteur qui comprend ce qu'il achète et quand il le reçoit achète deux fois plus vite.

Deuxième levier : la confiance. Répondez vite dans la messagerie, honorez les délais, et laissez les avis s'accumuler. Sur IBXpress, une boutique vérifiée avec des avis récents convertit nettement mieux qu'une boutique sans historique.

Troisième levier : la relance mesurée. Un message de suivi après livraison, une offre limitée sur un produit consulté plusieurs fois — sans harceler. Une notification utile vaut dix promotions.$t$,
    'Stratégie',
    ARRAY['e-commerce', 'ventes', 'stratégie'],
    $t$https://images.pexels.com/photos/3183153/pexels-photo-3183153.jpeg?auto=compress&w=800&q=80$t$,
    'IBXpress', 'published', 1240, '2025-03-15T09:00:00Z'
  ),
  (
    'guide-complet-du-marketing-d-affiliation-en-afrique',
    $t$Guide complet du marketing d'affiliation en Afrique$t$,
    $t$L'affiliation est l'un des modèles les plus rentables pour monétiser votre audience. Voici tout ce qu'il faut savoir.$t$,
    $t$L'affiliation consiste à recommander un produit et à percevoir une commission sur les ventes générées. En Afrique de l'Ouest, le modèle progresse vite parce qu'il s'appuie sur la confiance de proximité.

Commencez par choisir des produits que vous utilisez réellement. Une recommandation crédible convertit ; une recommandation opportuniste abîme la relation.

Suivez ensuite vos chiffres : clics, commandes, taux de conversion. Sans mesure, l'affiliation devient un envoi de liens au hasard. Trois produits bien suivis valent mieux que trente liens dispersés.

Enfin, soyez transparent : indiquez clairement que vous percevez une commission. La confiance est le seul actif durable du métier.$t$,
    'Marketing',
    ARRAY['affiliation', 'marketing', 'afrique'],
    $t$https://images.pexels.com/photos/7821685/pexels-photo-7821685.jpeg?auto=compress&w=800&q=80$t$,
    'IBXpress', 'published', 890, '2025-02-28T09:00:00Z'
  ),
  (
    'livraison-et-logistique-les-cles-du-succes',
    $t$Livraison et logistique : les clés du succès$t$,
    $t$Une bonne gestion de la chaîne logistique est essentielle pour la satisfaction client. Apprenez les bonnes pratiques.$t$,
    $t$La logistique est souvent le point faible des jeunes boutiques : c'est pourtant le moment où l'acheteur juge la qualité du service.

Définissez d'abord vos zones de livraison avec des tarifs clairs. Un acheteur qui voit un prix de livraison ferme avant de payer n'a pas de mauvaise surprise, et vous évitez les négociations après commande.

Préparez ensuite les colis à l'avance : emballage fermé, adresse vérifiée, contact joignable. Sur IBXpress, le livreur confirme la collecte avec un code — un colis prêt à l'heure part à l'heure.

Enfin, suivez les incidents. Un retard traité en une heure laisse un client satisfait ; un retard ignoré devient un litige.$t$,
    'Logistique',
    ARRAY['logistique', 'livraison'],
    $t$https://images.pexels.com/photos/4391470/pexels-photo-4391470.jpeg?auto=compress&w=800&q=80$t$,
    'IBXpress', 'published', 670, '2025-02-10T09:00:00Z'
  ),
  (
    'tendances-tech-e-commerce-2025',
    $t$Tendances tech e-commerce 2025$t$,
    $t$L'IA, la réalité augmentée et le social commerce transforment le e-commerce. Restez à la pointe avec notre analyse.$t$,
    $t$Trois technologies changent déjà l'expérience d'achat : l'assistance par IA, la visualisation produit et le commerce social.

L'IA sert d'abord à répondre vite. Un acheteur qui obtient une réponse claire sur la disponibilité, la taille ou le délai n'abandonne pas son panier. Elle sert aussi à traduire : un vendeur peut comprendre un message dans une autre langue sans intermédiaire.

La visualisation produit — photos multiples, vidéos courtes, réalité augmentée — réduit les retours. Montrer le produit réellement reçu reste la meilleure prévention des litiges.

Le commerce social, enfin, déplace la découverte vers les réseaux. Le rôle d'une place de marché est de garder la transaction, la livraison et la preuve de paiement là où elles sont fiables.$t$,
    'Tech',
    ARRAY['tech', 'ia', 'innovation'],
    $t$https://images.pexels.com/photos/5632402/pexels-photo-5632402.jpeg?auto=compress&w=800&q=80$t$,
    'IBXpress', 'published', 1540, '2025-01-20T09:00:00Z'
  ),
  (
    'tiktok-shop-vendre-via-les-reseaux-sociaux',
    $t$TikTok Shop : vendre via les réseaux sociaux$t$,
    $t$Le social commerce explose. Apprenez comment tirer profit de TikTok Shop et Instagram Shopping pour booster vos ventes.$t$,
    $t$Les réseaux sociaux ont changé le point de départ de l'achat : on ne cherche plus un produit, on le découvre en regardant une vidéo.

Pour vendre, montrez l'usage avant le produit. Une vidéo de trente secondes qui montre le produit en situation convainc mieux qu'une fiche technique.

Gardez toujours une destination fiable pour la commande : prix en devise claire, livraison annoncée, paiement traçable. Un lien qui change de boutique à chaque vente casse la confiance et empêche tout suivi.

Enfin, mesurez ce qui vient des réseaux et ce qui vient de la boutique. Sans cette distinction, vous ne saurez pas quel contenu mérite d'être refait.$t$,
    'Réseaux sociaux',
    ARRAY['tiktok', 'instagram', 'social'],
    $t$https://images.pexels.com/photos/6963944/pexels-photo-6963944.jpeg?auto=compress&w=800&q=80$t$,
    'IBXpress', 'published', 2100, '2025-01-05T09:00:00Z'
  ),
  (
    'comment-fideliser-vos-clients-sur-votre-boutique',
    $t$Comment fidéliser vos clients sur votre boutique$t$,
    $t$La rétention est plus rentable que l'acquisition. Découvrez des techniques éprouvées pour fidéliser vos clients.$t$,
    $t$Un client qui revient coûte moins cher qu'un client acquis : il connaît déjà la boutique, il fait confiance, il recommande.

La première rétention est une livraison réussie. Emballage soigné, délai tenu, message de confirmation : trois gestes simples qui différencient une boutique.

La deuxième est la mémoire de la relation. Répondre dans le même fil de discussion, se souvenir d'une taille ou d'une préférence, éviter de renvoyer un client vers une procédure déjà expliquée.

La troisième est une raison de revenir : nouveauté réelle, avantage fidélité, contenu utile. Une remise permanente n'est plus une raison — c'est un prix.$t$,
    'Marketing',
    ARRAY['fidélisation', 'crm', 'marketing'],
    $t$https://images.pexels.com/photos/3184292/pexels-photo-3184292.jpeg?auto=compress&w=800&q=80$t$,
    'IBXpress', 'published', 780, '2024-12-18T09:00:00Z'
  )
ON CONFLICT (slug) DO NOTHING;

-- ═══════════════════════════════════════════════════════════════════════════════
-- VÉRIFICATION (lecture seule) — à exécuter après la migration :
--   SELECT count(*) AS articles, count(*) FILTER (WHERE status = 'published') AS publies
--   FROM public.blog_posts;
--   SELECT slug, status, category, views FROM public.blog_posts ORDER BY published_at DESC;
--   SELECT polname FROM pg_policy WHERE polrelid = 'public.blog_posts'::regclass;
-- Attendu : articles ≥ 6, publies ≥ 6, une seule policy (blog_posts_public_read).
-- ═══════════════════════════════════════════════════════════════════════════════


