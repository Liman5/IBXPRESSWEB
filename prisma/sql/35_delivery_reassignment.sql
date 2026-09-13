-- =============================================================================
-- 35 – Statut « réattribution nécessaire »
-- A executer apres 34_addresses_contact.sql
--
-- §6 / §20.5 : lorsqu'un livreur affecté ne peut plus assurer la collecte, la
-- mission doit repartir dans le pool de recherche SANS effacer l'affectation
-- précédente. `waiting_for_driver` ne suffisait pas à distinguer les deux
-- situations dans l'historique et l'interface d'administration.
--
-- L'historique complet des tentatives reste dans `delivery_offers`
-- (offered / accepted / declined / cancelled + motif) : cette valeur d'énumération
-- ne fait qu'ajouter un état explicite à la machine d'état.
--
-- NOTE TECHNIQUE : `ALTER TYPE … ADD VALUE` est une instruction qui doit rester
-- SEULE dans son fichier (comme le fichier 11) : la nouvelle valeur n'est pas
-- utilisable dans la même transaction PostgreSQL.
-- =============================================================================

ALTER TYPE delivery_status_enum ADD VALUE IF NOT EXISTS 'reassignment_required';

-- Vérification :
--   select enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid
--    where t.typname = 'delivery_status_enum' order by e.enumsortorder;
