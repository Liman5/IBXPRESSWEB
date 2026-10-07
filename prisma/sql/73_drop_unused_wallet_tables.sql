-- =============================================================================
-- 73 (OPTIONNEL) – SUPPRESSION DES TABLES DU REGISTRE NON UTILISEES
--
-- A quoi ca sert : ces tables ont ete creees avec le registre (migration 65) pour
-- un usage PREVU mais pas encore branche. Aucune ligne n'y est jamais ecrite,
-- aucune fonction ni route ne les lit. Si vous preferez une base sans table
-- inutilisee, executez CE fichier ; sinon ignorez-le, il ne gene rien.
--
--   * withdrawal_attempts      : journal des tentatives de retrait aupres d'un
--                                agregateur — l'agregateur n'est pas branche ;
--   * provider_accounts        : comptes chez les prestataires de paiement ;
--   * provider_balances        : releves de solde chez ces prestataires ;
--   * reconciliation_records   : rapprochement registre <-> releve du prestataire.
--
-- ATTENTION : ce sont les tables du RAPPROCHEMENT. Quand vous brancherez les
-- agregateurs, `prisma/sql/65_wallet_ledger.sql` les RECREE a l'identique
-- (CREATE TABLE IF NOT EXISTS) : relancer la 65 suffira, aucune autre migration
-- n'est a reprendre.
--
-- SECURITE : on verifie d'abord que les tables sont VIDES. Si l'une contient des
-- lignes, on ARRETE (aucune suppression de donnees a l'aveugle).
-- =============================================================================

DO $$
DECLARE
  v_count BIGINT;
  v_table TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'withdrawal_attempts',
    'provider_balances',
    'reconciliation_records',
    'provider_accounts'
  ]
  LOOP
    IF to_regclass('public.' || v_table) IS NULL THEN
      RAISE NOTICE '% : absente (rien a faire).', v_table;
      CONTINUE;
    END IF;

    EXECUTE format('SELECT COUNT(*) FROM public.%I', v_table) INTO v_count;

    IF v_count > 0 THEN
      RAISE EXCEPTION 'La table % contient % ligne(s) : suppression annulee (exportez-les d''abord).',
        v_table, v_count;
    END IF;
  END LOOP;
END $$;

-- Ordre impose par les cles etrangeres : les tables filles avant la table mere.
DROP TABLE IF EXISTS public.reconciliation_records;
DROP TABLE IF EXISTS public.provider_balances;
DROP TABLE IF EXISTS public.withdrawal_attempts;
DROP TABLE IF EXISTS public.provider_accounts;

-- =============================================================================
-- Controle (relecture seule) — doit ne rien renvoyer :
--   SELECT tablename FROM pg_tables
--    WHERE schemaname = 'public'
--      AND tablename IN ('withdrawal_attempts','provider_accounts',
--                        'provider_balances','reconciliation_records');
-- =====================================================================
#optionnel pas encore executer c'est moi qui le dite ('ibrahim') 
