-- =============================================================================
-- 43 – CORRECTIF BLOQUANT : récursion infinie des politiques RLS
--      public.orders ⇄ public.order_items
-- A executer apres 42_marketplace_banners.sql
--
-- SYMPTÔME OBSERVÉ (production) :
--   Le vendeur ne voit AUCUNE commande dans son espace, et le tableau de bord
--   affiche « Commandes indisponibles : infinite recursion detected in policy
--   for relation "orders" ».
--
-- CAUSE EXACTE (vérifiée en base, code PostgreSQL 42P17) :
--   * `orders_seller_read` (sur orders) interroge `order_items` ;
--   * `order_items_read` (sur order_items) interroge `orders` ;
--   PostgreSQL refuse d'évaluer deux politiques qui se référencent l'une
--   l'autre : TOUTE lecture de `orders` ou `order_items` par un client
--   authentifié échoue en erreur 500 (donc 0 ligne affichée, sans exception).
--
-- CORRECTIF : les politiques ne se référencent plus entre elles. Elles
-- appellent des fonctions SECURITY DEFINER (comme `public.is_admin()`, déjà
-- utilisée ailleurs dans le projet) : ces fonctions s'exécutent avec les droits
-- de leur propriétaire et ne déclenchent donc AUCUNE politique RLS, ce qui
-- coupe la récursion.
--
-- La migration est IDEMPOTENTE (CREATE OR REPLACE + DROP POLICY IF EXISTS).
-- =============================================================================

-- ─── 43a – Fonctions d'autorisation, sans récursion ──────────────────────────
-- La commande appartient-elle à l'utilisateur connecté ? (rôle ACHETEUR)
CREATE OR REPLACE FUNCTION public.order_belongs_to_user(p_order_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.orders o
     WHERE o.id = p_order_id AND o.user_id = auth.uid()
  );
$$;

-- La commande contient-elle un article du vendeur connecté ? (rôle VENDEUR)
CREATE OR REPLACE FUNCTION public.order_has_seller_line(p_order_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.order_items oi
      JOIN public.seller_profiles sp ON sp.id = oi.seller_id
     WHERE oi.order_id = p_order_id AND sp.user_id = auth.uid()
  );
$$;

-- Aucune exécution publique : seul un utilisateur connecté peut appeler ces
-- contrôles (ils renvoient vrai/faux, jamais de données).
REVOKE ALL ON FUNCTION public.order_belongs_to_user(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.order_has_seller_line(UUID) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.order_belongs_to_user(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.order_has_seller_line(UUID) TO authenticated, service_role;

-- ─── 43b – Politiques réécrites (plus aucune référence croisée) ──────────────

-- L'acheteur voit ses commandes ; le vendeur voit celles qui contiennent ses
-- articles ; l'administration voit tout. Aucune de ces conditions ne relit
-- `order_items` directement, donc plus de récursion.
DROP POLICY IF EXISTS "orders_seller_read" ON public.orders;
CREATE POLICY "orders_seller_read"
  ON public.orders FOR SELECT TO authenticated
  USING (public.order_has_seller_line(id));

DROP POLICY IF EXISTS "orders_own_read" ON public.orders;
CREATE POLICY "orders_own_read"
  ON public.orders FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "orders_admin_read" ON public.orders;
CREATE POLICY "orders_admin_read"
  ON public.orders FOR SELECT TO authenticated
  USING (public.is_admin());

-- Lignes de commande : acheteur propriétaire, vendeur propriétaire des lignes,
-- administration. `seller_profiles` n'a pas de politique qui relit
-- `order_items` : la sous-requête ci-dessous ne peut donc pas récurser.
DROP POLICY IF EXISTS "order_items_read" ON public.order_items;
CREATE POLICY "order_items_read"
  ON public.order_items FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR public.order_belongs_to_user(order_id)
    OR seller_id IN (SELECT id FROM public.seller_profiles WHERE user_id = auth.uid())
  );

-- ─── 43c – Vérification manuelle (à exécuter après la migration) ─────────────
-- Doit renvoyer `false` (plus aucune politique récursive) puis les commandes :
--
--   SELECT relname, pg_get_expr(polqual, polrelid) AS condition
--     FROM pg_policy
--     JOIN pg_class ON pg_class.oid = pg_policy.polrelid
--    WHERE relname IN ('orders','order_items');
--
--   -- Connecté en tant que vendeur, cette requête doit renvoyer ses commandes :
--   SELECT id, status FROM public.orders;
-- =============================================================================
