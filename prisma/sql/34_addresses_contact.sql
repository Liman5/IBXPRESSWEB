-- =============================================================================
-- 34 – Adresses : contact du destinataire
-- A executer apres 33_addresses_position.sql
--
-- Le formulaire d'adresse du site demande le NOM et le TÉLÉPHONE de la personne
-- à livrer, mais la table `public.addresses` n'avait aucune colonne pour les
-- conserver (ils restaient dans le navigateur). Sans ce contact, un livreur ne
-- peut pas appeler l'acheteur à l'arrivée.
-- =============================================================================

ALTER TABLE public.addresses
  ADD COLUMN IF NOT EXISTS contact_name  TEXT,
  ADD COLUMN IF NOT EXISTS contact_phone TEXT;

-- Vérification :
--   select label, contact_name, contact_phone, city, lat, lng
--     from public.addresses order by created_at desc limit 5;
