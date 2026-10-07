-- =============================================================================
-- 69 – Portefeuille : RÉGLAGES PILOTÉS PAR L'ADMINISTRATION
--      (mode simulation activable depuis /admin, commission IBXpress)
-- A executer apres 68_chat_invoice_declared_amount.sql
--
-- POURQUOI
--   Le mode simulation du portefeuille ne s'activait que par une variable
--   d'environnement (`IBX_WALLET_SANDBOX=1`) : impossible de le basculer depuis
--   l'interface d'administration, alors que c'est le SEUL moyen de tester
--   aujourd'hui (aucun agrégateur de paiement n'est encore branché).
--
--   Cette table donne la main à l'administration :
--     * `sandbox_enabled` : interrupteur du mode simulation (dépôts/retraits de
--       test, réglés par le MÊME registre que les vrais paiements) ;
--     * plafonds du mode simulation (par opération et par jour) : un interrupteur
--       oublié ne doit jamais devenir une fabrique à argent illimitée ;
--     * `platform_fee_percent` : commission IBXpress sur une vente (0 = aucune).
--
--   RÈGLE D'ARBITRAGE : si cette table existe (migration exécutée), C'EST ELLE qui
--   décide — la variable d'environnement ne sert plus que de repli. Désactiver la
--   simulation depuis l'admin la coupe donc réellement, même si la variable reste
--   positionnée sur le serveur.
--
-- Re-executable sans risque : la ligne de réglages n'est créée qu'une fois et
-- ses valeurs ne sont JAMAIS écrasées par ce script (ON CONFLICT DO NOTHING).
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.wallet_settings (
  -- Réglages UNIQUES de la plateforme : une seule ligne, identifiant figé à 1.
  id                        INTEGER     PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  sandbox_enabled           BOOLEAN     NOT NULL DEFAULT FALSE,
  sandbox_max_deposit       NUMERIC(14,2) NOT NULL DEFAULT 500000
    CHECK (sandbox_max_deposit > 0),
  sandbox_max_withdrawal    NUMERIC(14,2) NOT NULL DEFAULT 500000
    CHECK (sandbox_max_withdrawal > 0),
  sandbox_max_daily_total   NUMERIC(14,2) NOT NULL DEFAULT 1000000
    CHECK (sandbox_max_daily_total > 0),
  platform_fee_percent      NUMERIC(5,2) NOT NULL DEFAULT 0
    CHECK (platform_fee_percent >= 0 AND platform_fee_percent <= 50),
  updated_by                UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Ligne unique créée une seule fois : relancer le fichier ne remet pas les
-- réglages à zéro (aucune réinitialisation silencieuse).
INSERT INTO public.wallet_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

DROP TRIGGER IF EXISTS trg_wallet_settings_updated_at ON public.wallet_settings;
CREATE TRIGGER trg_wallet_settings_updated_at
  BEFORE UPDATE ON public.wallet_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMENT ON TABLE public.wallet_settings IS
  'Reglages du portefeuille pilotes par l''administration (mode simulation, commission). Ligne unique id=1.';
COMMENT ON COLUMN public.wallet_settings.sandbox_enabled IS
  'Mode simulation : depots/retraits de TEST (aucun argent reel). Si cette table existe, elle decide (la variable IBX_WALLET_SANDBOX ne sert que de repli).';
COMMENT ON COLUMN public.wallet_settings.sandbox_max_deposit IS
  'Montant maximum d''un depot simule (FCFA).';
COMMENT ON COLUMN public.wallet_settings.platform_fee_percent IS
  'Commission IBXpress sur une vente (0 = aucune, 50 = maximum).';

-- ─── RLS : réglages réservés à l'administration ──────────────────────────────
-- Aucune lecture publique : l'écran client reçoit l'état effectif par
-- `/api/wallet` (calculé côté serveur), jamais la table elle-même.
ALTER TABLE public.wallet_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "wallet_settings_admin" ON public.wallet_settings;
CREATE POLICY "wallet_settings_admin"
  ON public.wallet_settings FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Contrôle (lecture seule) :
--   SELECT sandbox_enabled, sandbox_max_deposit, platform_fee_percent, updated_at
--     FROM public.wallet_settings WHERE id = 1;
