-- =============================================================================
-- 59 – Mode « Contacter le vendeur pour le prix » (spec §3, §15)
-- A executer apres 58_delivery_architecture_gaps.sql
--
-- POURQUOI
--   Le vendeur doit pouvoir proposer explicitement : « contactez-moi pour le
--   prix de la livraison ». C'est un MODE à part entière — pas un tarif — que le
--   vendeur active comme les autres :
--
--     * aucun prix n'est affiché ni inventé ;
--     * le client discute avec le vendeur (le chat existant) ;
--     * le vendeur répond, puis envoie un devis/facture ;
--     * le client accepte et paie ;
--     * la livraison garde la méthode choisie, avec son prix convenu.
--
--   Aucune mission n'est créée par ce mode : c'est le vendeur qui organise sa
--   livraison (réseau IBXpress, son équipe, transporteur, ou remise en main
--   propre). Le mode exactement utilisé est ensuite figé sur la commande.
--
-- La valeur est ajoutée SEULE dans ce fichier : `ALTER TYPE ... ADD VALUE` ne
-- doit pas être suivi, dans la même transaction, d'une instruction qui l'utilise.
-- =============================================================================

ALTER TYPE public.delivery_mode_enum ADD VALUE IF NOT EXISTS 'contact_seller';

-- =============================================================================
-- 59b – Vérification manuelle (facultatif)
-- =============================================================================
--   SELECT unnest(enum_range(NULL::public.delivery_mode_enum));
-- =============================================================================
 