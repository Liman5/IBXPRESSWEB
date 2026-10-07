-- =============================================================================
-- 68 – Chat : montant ANNONCÉ par le client (facture libellée en FCFA, payée
--      dans la devise qu'il a choisie)
-- A executer apres 67_wallet_sandbox.sql
--
-- POURQUOI
--   Le vendeur émet ses factures en FCFA : c'est la devise de référence, celle
--   où les montants sont ENREGISTRÉS (`chat_invoices.currency`). Mais l'acheteur
--   qui a choisi le dollar LIT la facture convertie : il voit « 3,21 $ » pour
--   2 000 FCFA, et c'est ce montant qu'il paie.
--
--   Le serveur doit pouvoir RECONNAÎTRE que 3,21 $ est bien l'équivalent de
--   2 000 FCFA (à la tolérance d'arrondi de conversion près, cf.
--   `amountsMatch` dans app/lib/currency.js). Ces trois colonnes conservent la
--   trace de ce que le client a annoncé, sans jamais réécrire la facture :
--
--     declared_amount    : montant annoncé par le client (3.21)
--     declared_currency  : devise de ce montant (USD)
--     declared_matches   : le serveur a-t-il reconnu l'équivalence ? (TRUE/FALSE)
--
--   `total_amount` et `currency` restent INTOUCHÉS : la facture et la commande
--   continuent d'être tenues en FCFA. Aucun montant n'est recalculé ici.
--
-- Re-executable sans risque (ADD COLUMN IF NOT EXISTS).
-- =============================================================================

ALTER TABLE public.chat_invoices
  ADD COLUMN IF NOT EXISTS declared_amount   NUMERIC(14,2)
  CHECK (declared_amount IS NULL OR declared_amount >= 0);

ALTER TABLE public.chat_invoices
  ADD COLUMN IF NOT EXISTS declared_currency TEXT
  CHECK (declared_currency IS NULL OR char_length(declared_currency) = 3);

ALTER TABLE public.chat_invoices
  ADD COLUMN IF NOT EXISTS declared_matches  BOOLEAN;

COMMENT ON COLUMN public.chat_invoices.declared_amount IS
  'Montant annonce par le client, dans SA devise d''affichage (la facture reste en FCFA).';
COMMENT ON COLUMN public.chat_invoices.declared_currency IS
  'Devise du montant annonce (ex. USD). `currency` reste la devise de la FACTURE (FCFA).';
COMMENT ON COLUMN public.chat_invoices.declared_matches IS
  'TRUE quand le montant annonce, converti en devise de la facture, correspond au total (tolerance d''arrondi).';

-- Contrôle (lecture seule) : les factures déjà annoncées avant cette migration
-- restent valides, `declared_matches` vaut NULL (aucun montant annoncé connu).
--   SELECT id, currency, total_amount, declared_amount, declared_currency, declared_matches
--     FROM public.chat_invoices
--    WHERE status IN ('declared','paid');
