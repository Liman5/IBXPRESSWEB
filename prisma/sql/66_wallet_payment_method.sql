-- =============================================================================
-- 66 – Moyen de paiement « portefeuille » (§4, §5)
-- A executer apres 65_wallet_ledger.sql
--
-- Le client peut regler une commande avec le SOLDE de son portefeuille IBX. Le
-- paiement n'est jamais ecrit a la main : il passe par `wallet_charge_order()`,
-- qui debite le client, credite le vendeur EN ATTENTE et constate la commission.
--
-- ⚠️ La valeur est ajoutee SEULE dans ce fichier : `ALTER TYPE ... ADD VALUE` ne
-- doit pas etre suivi, dans la meme transaction, d'une instruction qui l'utilise.
-- =============================================================================

ALTER TYPE public.payment_method_enum ADD VALUE IF NOT EXISTS 'wallet';

-- =============================================================================
-- 66b – Verification (facultatif)
-- =============================================================================
--   SELECT unnest(enum_range(NULL::public.payment_method_enum));
-- =============================================================================
