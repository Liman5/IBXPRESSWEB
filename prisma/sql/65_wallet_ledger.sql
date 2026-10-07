-- =============================================================================
-- 65 – IBX Wallet & Ledger : cœur financier (architecture, §1 à §20)
-- A executer apres 64_currency_rates.sql
--
-- CE FICHIER POSE LA REGLE LA PLUS IMPORTANTE DU PROJET
--   * AUCUN SOLDE N'EST MODIFIABLE. Il n'existe d'ailleurs AUCUNE colonne
--     « balance » dans cette base : le solde est toujours CALCULE a partir du
--     registre (ledger). Personne — pas meme un administrateur — ne peut ecrire
--     « balance = 5000000 » : la chose est rendue impossible par le schema.
--   * Le registre est DOUBLE-ENTREE : toute transaction est un ensemble
--     d'ecritures dont la somme est NULLE. Un mouvement desequilibre est rejete
--     par la base, pas par le code applicatif.
--   * Le registre est APPEND-ONLY : une transaction postee ne se modifie ni ne se
--     supprime. Une erreur se corrige par une transaction de CORRECTION.
--   * Toute operation financiere porte une cle d'IDEMPOTENCE : rejouer la meme
--     requete (webhook renvoye, reponse perdue) ne credite qu'une seule fois.
--
-- DEVISE : tout est en FCFA (XOF), devise de reference de la plateforme
-- (migration 63). Les taux de la migration 64 ne servent qu'a l'affichage : ils
-- n'entrent JAMAIS dans un calcul de solde.
--
-- ⚠️ CE QUE CE MODULE NE FAIT PAS
--   Il n'encaisse et ne debloque aucun argent reel : les connecteurs PSP
--   (Paystack, Flutterwave…) restent inactifs tant qu'un compte marchand et un
--   cadre juridique UEMOA/BCEAO ne sont pas en place. Les depots et retraits sont
--   donc enregistres, traces et verifiables, mais non executes aupres d'un
--   partenaire.
-- =============================================================================

-- ─── 1. Portefeuilles ────────────────────────────────────────────────────────
-- Un meme moteur pour tout le monde ; seul le TYPE change les regles (§2).
CREATE TABLE IF NOT EXISTS public.wallets (
  id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  owner_id    UUID        REFERENCES public.profiles (id) ON DELETE RESTRICT,
  owner_role  TEXT        NOT NULL DEFAULT 'buyer'
              CHECK (owner_role IN ('buyer','seller','delivery_driver','system')),
  wallet_type TEXT        NOT NULL
              CHECK (wallet_type IN ('customer','seller','courier','platform','fee')),
  label       TEXT,
  currency    TEXT        NOT NULL DEFAULT 'XOF' CHECK (char_length(currency) = 3),
  status      TEXT        NOT NULL DEFAULT 'active'
              CHECK (status IN ('active','frozen','closed')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Un portefeuille SYSTEME n'a pas de proprietaire ; les autres en ont un.
  CONSTRAINT wallets_owner_required CHECK (
    (wallet_type IN ('platform','fee') AND owner_id IS NULL)
    OR (wallet_type IN ('customer','seller','courier') AND owner_id IS NOT NULL)
  )
);

-- Un seul portefeuille par personne et par type.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_wallets_owner_type
  ON public.wallets (owner_id, wallet_type)
  WHERE owner_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_wallets_system_type
  ON public.wallets (wallet_type)
  WHERE owner_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_wallets_owner ON public.wallets (owner_id);

COMMENT ON TABLE public.wallets IS
  'Portefeuille logique. AUCUN solde ici : le solde est calcule depuis ledger_entries.';

-- ─── 2. Comptes du plan comptable interne ────────────────────────────────────
-- Chaque portefeuille possede plusieurs COMPTES : c'est eux qui portent les
-- ecritures, et c'est leur nature qui distingue un montant disponible d'un
-- montant en attente de livraison (§6, §18).
CREATE TABLE IF NOT EXISTS public.wallet_accounts (
  id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  wallet_id   UUID        NOT NULL REFERENCES public.wallets (id) ON DELETE RESTRICT,
  kind        TEXT        NOT NULL CHECK (kind IN (
                'available',   -- retirable
                'pending',     -- encaisse mais pas encore degage (livraison en cours)
                'hold',        -- reserve (retrait en cours)
                'dispute',     -- bloque par un litige
                'reserve',     -- reserve de remboursement de la plateforme
                'fee',         -- commissions IBXpress
                'external',    -- sortie/entree hors plateforme (PSP, mobile money)
                'correction'   -- ecritures de correction
              )),
  currency    TEXT        NOT NULL DEFAULT 'XOF' CHECK (char_length(currency) = 3),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (wallet_id, kind, currency)
);

CREATE INDEX IF NOT EXISTS idx_wallet_accounts_wallet ON public.wallet_accounts (wallet_id);
CREATE INDEX IF NOT EXISTS idx_wallet_accounts_kind   ON public.wallet_accounts (kind);

COMMENT ON TABLE public.wallet_accounts IS
  'Comptes du plan comptable : les ecritures (ledger_entries) designent ces comptes, jamais un solde.';

-- ─── 3. Registre : transactions et ecritures (double-entree) ─────────────────
-- `ledger_transactions` = l'OPERATION (ce qui s'est passe, vu par le metier).
-- `ledger_entries`      = les ECRITURES comptables (qui a ete debite/credite).
-- La somme des ecritures d'une transaction doit valoir ZERO (voir ledger_post).
CREATE TABLE IF NOT EXISTS public.ledger_transactions (
  id                       UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  reference                TEXT          NOT NULL UNIQUE,
  tx_type                  TEXT          NOT NULL CHECK (tx_type IN (
                             'deposit',            -- recharge du client (+)
                             'purchase',           -- achat : client → vendeur (en attente)
                             'sale_release',       -- livraison confirmee : en attente → disponible
                             'sale_pending',       -- ecriture symetrique d'un achat
                             'platform_fee',       -- commission IBXpress
                             'courier_earning',    -- part du livreur
                             'refund',             -- remboursement au client
                             'refund_reserve',     -- dotation/reprise de la reserve
                             'withdrawal',         -- sortie de fonds demandee
                             'withdrawal_return',  -- retrait echoue : retour au disponible
                             'dispute_hold',       -- mise sous litige
                             'dispute_release',    -- levee du litige
                             'adjustment',         -- ajustement valide par deux admins
                             'correction',         -- correction d'une transaction postee
                             'settlement_diff'     -- ecart de rapprochement constate
                           )),
  status                   TEXT          NOT NULL DEFAULT 'posted'
                           CHECK (status IN ('posted','reversed')),
  currency                 TEXT          NOT NULL DEFAULT 'XOF' CHECK (char_length(currency) = 3),
  /** Montant NET de l'operation (information, jamais un solde). */
  amount                   NUMERIC(16,2) NOT NULL CHECK (amount >= 0),
  memo                     TEXT,
  order_id                 UUID          REFERENCES public.orders (id) ON DELETE SET NULL,
  withdrawal_id            UUID,
  dispute_id               UUID,
  /** Une meme operation ne peut etre postee qu'une fois (§9). */
  idempotency_key          TEXT          NOT NULL UNIQUE,
  /** Renseigne quand cette transaction corrige une precedente (§16). */
  reverses_transaction_id  UUID          REFERENCES public.ledger_transactions (id) ON DELETE RESTRICT,
  created_by               UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at               TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_tx_created ON public.ledger_transactions (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_tx_order   ON public.ledger_transactions (order_id);
CREATE INDEX IF NOT EXISTS idx_ledger_tx_type    ON public.ledger_transactions (tx_type);

CREATE TABLE IF NOT EXISTS public.ledger_entries (
  id             BIGSERIAL     PRIMARY KEY,
  transaction_id UUID          NOT NULL REFERENCES public.ledger_transactions (id) ON DELETE RESTRICT,
  account_id     UUID          NOT NULL REFERENCES public.wallet_accounts (id) ON DELETE RESTRICT,
  /** 'debit' diminue le compte, 'credit' l'augmente. */
  direction      TEXT          NOT NULL CHECK (direction IN ('debit','credit')),
  amount         NUMERIC(16,2) NOT NULL CHECK (amount > 0),
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_tx      ON public.ledger_entries (transaction_id);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_account ON public.ledger_entries (account_id);

COMMENT ON TABLE public.ledger_entries IS
  'Ecritures comptables APPEND-ONLY. Le solde d''un compte = somme(credits) - somme(debits).';

-- La livraison concernee est conservee sur la transaction : c'est ce qui permet de
-- relier un mouvement d'argent a l'expedition qui l'a declenche.
ALTER TABLE public.ledger_transactions
  ADD COLUMN IF NOT EXISTS delivery_id UUID
  REFERENCES public.order_deliveries (id) ON DELETE SET NULL;

-- ─── 4. Append-only : on ne reecrit pas l'histoire (§3, §15, §16) ────────────
CREATE OR REPLACE FUNCTION public.ledger_entries_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Registre immuable : une ecriture comptable ne se modifie ni ne se supprime. Creez une transaction de correction.';
END;
$$;

DROP TRIGGER IF EXISTS trg_ledger_entries_immutable ON public.ledger_entries;
CREATE TRIGGER trg_ledger_entries_immutable
  BEFORE UPDATE OR DELETE ON public.ledger_entries
  FOR EACH ROW EXECUTE FUNCTION public.ledger_entries_immutable();

-- Une transaction postee ne peut pas etre supprimee ; montant, devise, type et
-- reference sont figes. Seul le passage a 'reversed' est tolere.
CREATE OR REPLACE FUNCTION public.ledger_transactions_protect()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Registre immuable : une transaction postee ne se supprime pas. Creez une correction.';
  END IF;

  IF NEW.amount IS DISTINCT FROM OLD.amount
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.tx_type IS DISTINCT FROM OLD.tx_type
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.reference IS DISTINCT FROM OLD.reference THEN
    RAISE EXCEPTION 'Registre immuable : montant, devise, type et reference ne peuvent plus etre modifies.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ledger_transactions_protect ON public.ledger_transactions;
CREATE TRIGGER trg_ledger_transactions_protect
  BEFORE UPDATE OR DELETE ON public.ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION public.ledger_transactions_protect();

DROP TRIGGER IF EXISTS trg_wallets_updated_at ON public.wallets;
CREATE TRIGGER trg_wallets_updated_at
  BEFORE UPDATE ON public.wallets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── 5. Reserves (holds) : argent bloque, jamais detruit (§7, §8) ────────────
CREATE TABLE IF NOT EXISTS public.wallet_holds (
  id          UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  wallet_id   UUID          NOT NULL REFERENCES public.wallets (id) ON DELETE RESTRICT,
  kind        TEXT          NOT NULL CHECK (kind IN ('withdrawal','dispute','reserve')),
  amount      NUMERIC(16,2) NOT NULL CHECK (amount > 0),
  currency    TEXT          NOT NULL DEFAULT 'XOF' CHECK (char_length(currency) = 3),
  reason      TEXT          NOT NULL,
  status      TEXT          NOT NULL DEFAULT 'active'
              CHECK (status IN ('active','released','captured','expired')),
  reference   TEXT,
  expires_at  TIMESTAMPTZ,
  released_at TIMESTAMPTZ,
  created_by  UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallet_holds_wallet ON public.wallet_holds (wallet_id, status);

-- ─── 6. Retraits : un systeme a part, jamais un simple debit (§8) ────────────
CREATE TABLE IF NOT EXISTS public.wallet_withdrawals (
  id                 UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  reference          TEXT          NOT NULL UNIQUE,
  wallet_id          UUID          NOT NULL REFERENCES public.wallets (id) ON DELETE RESTRICT,
  requested_by       UUID          NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  amount             NUMERIC(16,2) NOT NULL CHECK (amount > 0),
  currency           TEXT          NOT NULL DEFAULT 'XOF' CHECK (char_length(currency) = 3),
  method             TEXT          NOT NULL DEFAULT 'mobile_money'
                     CHECK (method IN ('mobile_money','bank_transfer','cash')),
  /** Destination masquee : seuls les 4 derniers caracteres sont conserves. */
  destination_hint   TEXT          NOT NULL,
  destination_id     UUID,
  status             TEXT          NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending','processing','paid','failed','cancelled')),
  risk_score         INTEGER       NOT NULL DEFAULT 0 CHECK (risk_score BETWEEN 0 AND 100),
  risk_level         TEXT          NOT NULL DEFAULT 'low' CHECK (risk_level IN ('low','medium','high')),
  /** Exige une re-authentification forte : tracee, jamais supposee. */
  reauthenticated_at TIMESTAMPTZ,
  approved_by        UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  approved_at        TIMESTAMPTZ,
  provider           TEXT,
  provider_reference TEXT,
  failure_reason     TEXT,
  hold_id            UUID          REFERENCES public.wallet_holds (id) ON DELETE SET NULL,
  transaction_id     UUID          REFERENCES public.ledger_transactions (id) ON DELETE SET NULL,
  idempotency_key    TEXT          NOT NULL UNIQUE,
  created_at         TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallet_withdrawals_wallet ON public.wallet_withdrawals (wallet_id, status);
CREATE INDEX IF NOT EXISTS idx_wallet_withdrawals_status ON public.wallet_withdrawals (status, created_at DESC);

DROP TRIGGER IF EXISTS trg_wallet_withdrawals_updated_at ON public.wallet_withdrawals;
CREATE TRIGGER trg_wallet_withdrawals_updated_at
  BEFORE UPDATE ON public.wallet_withdrawals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Chaque appel a un partenaire est conserve, y compris les echecs : c'est ce qui
-- permet de comprendre un retrait « perdu » sans jamais recrediter a l'aveugle.
CREATE TABLE IF NOT EXISTS public.withdrawal_attempts (
  id                 UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  withdrawal_id      UUID          NOT NULL REFERENCES public.wallet_withdrawals (id) ON DELETE RESTRICT,
  attempt_no         INTEGER       NOT NULL CHECK (attempt_no > 0),
  provider           TEXT          NOT NULL,
  provider_reference TEXT,
  status             TEXT          NOT NULL CHECK (status IN ('sent','succeeded','failed','timeout')),
  error_message      TEXT,
  created_at         TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  UNIQUE (withdrawal_id, attempt_no)
);

-- ─── 7. Paiements (PSP) : intention, tentative, webhook brut (§10) ───────────
CREATE TABLE IF NOT EXISTS public.payment_intents (
  id              UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  reference       TEXT          NOT NULL UNIQUE,
  user_id         UUID          NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  purpose         TEXT          NOT NULL CHECK (purpose IN ('wallet_topup','order_payment')),
  amount          NUMERIC(16,2) NOT NULL CHECK (amount > 0),
  currency        TEXT          NOT NULL DEFAULT 'XOF' CHECK (char_length(currency) = 3),
  provider        TEXT          NOT NULL,
  provider_ref    TEXT,
  status          TEXT          NOT NULL DEFAULT 'created'
                  CHECK (status IN ('created','pending','succeeded','failed','expired','cancelled')),
  order_id        UUID          REFERENCES public.orders (id) ON DELETE SET NULL,
  metadata        JSONB         NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key TEXT          NOT NULL UNIQUE,
  expires_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_intents_user   ON public.payment_intents (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_intents_status ON public.payment_intents (status);

DROP TRIGGER IF EXISTS trg_payment_intents_updated_at ON public.payment_intents;
CREATE TRIGGER trg_payment_intents_updated_at
  BEFORE UPDATE ON public.payment_intents
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Une reference fournisseur ne peut apparaitre qu'UNE fois : c'est la garantie
-- qu'un paiement encaisse une seule fois, meme si le webhook est renvoye.
CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id                 UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  intent_id          UUID          REFERENCES public.payment_intents (id) ON DELETE RESTRICT,
  provider           TEXT          NOT NULL,
  provider_reference TEXT          NOT NULL,
  amount             NUMERIC(16,2) NOT NULL CHECK (amount >= 0),
  currency           TEXT          NOT NULL DEFAULT 'XOF' CHECK (char_length(currency) = 3),
  status             TEXT          NOT NULL CHECK (status IN ('succeeded','failed','cancelled')),
  raw_payload        JSONB         NOT NULL DEFAULT '{}'::jsonb,
  created_at         TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  UNIQUE (provider, provider_reference)
);

-- Tout webhook recu est conserve, VALIDE OU NON : un webhook rejete est une
-- information de securite, pas une donnee a jeter.
CREATE TABLE IF NOT EXISTS public.payment_webhooks (
  id              UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  provider        TEXT          NOT NULL,
  event_id        TEXT,
  event_type      TEXT,
  signature_valid BOOLEAN       NOT NULL DEFAULT FALSE,
  processed       BOOLEAN       NOT NULL DEFAULT FALSE,
  process_result  TEXT,
  process_error   TEXT,
  payload         JSONB         NOT NULL DEFAULT '{}'::jsonb,
  headers         JSONB         NOT NULL DEFAULT '{}'::jsonb,
  received_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  processed_at    TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_payment_webhooks_provider ON public.payment_webhooks (provider, received_at DESC);
-- Le meme evenement ne se traite jamais deux fois (§9, §10).
CREATE UNIQUE INDEX IF NOT EXISTS uniq_payment_webhooks_event
  ON public.payment_webhooks (provider, event_id)
  WHERE event_id IS NOT NULL;

-- ─── 8. Litiges financiers : l'argent est gele, jamais detruit (§7) ──────────
CREATE TABLE IF NOT EXISTS public.wallet_disputes (
  id                UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  reference         TEXT          NOT NULL UNIQUE,
  kind              TEXT          NOT NULL DEFAULT 'order'
                    CHECK (kind IN ('order','delivery','payment')),
  order_id          UUID          REFERENCES public.orders (id) ON DELETE SET NULL,
  delivery_id       UUID          REFERENCES public.order_deliveries (id) ON DELETE SET NULL,
  /** Portefeuille dont les fonds sont geles (vendeur le plus souvent). */
  wallet_id         UUID          REFERENCES public.wallets (id) ON DELETE RESTRICT,
  customer_id       UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  amount            NUMERIC(16,2) NOT NULL CHECK (amount > 0),
  currency          TEXT          NOT NULL DEFAULT 'XOF' CHECK (char_length(currency) = 3),
  status            TEXT          NOT NULL DEFAULT 'open'
                    CHECK (status IN ('open','investigating','resolved_customer','resolved_seller','split','rejected')),
  /** Repartition decidee : ce qui revient au client et ce qui reste au vendeur. */
  customer_amount   NUMERIC(16,2) CHECK (customer_amount IS NULL OR customer_amount >= 0),
  seller_amount     NUMERIC(16,2) CHECK (seller_amount IS NULL OR seller_amount >= 0),
  reason            TEXT          NOT NULL,
  decision_note     TEXT,
  opened_by         UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  decided_by        UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  decided_at        TIMESTAMPTZ,
  hold_id           UUID          REFERENCES public.wallet_holds (id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallet_disputes_status ON public.wallet_disputes (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_disputes_wallet ON public.wallet_disputes (wallet_id);

DROP TRIGGER IF EXISTS trg_wallet_disputes_updated_at ON public.wallet_disputes;
CREATE TRIGGER trg_wallet_disputes_updated_at
  BEFORE UPDATE ON public.wallet_disputes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── 9. Ajustements : deux approbations, motif obligatoire (§11) ─────────────
-- Un administrateur ne touche pas un solde : il DEPOSE une demande. La demande
-- n'est appliquee qu'apres approbation par un SECOND administrateur, et l'ecriture
-- au registre garde la trace complete (qui, quand, pourquoi, depuis quelle IP).
CREATE TABLE IF NOT EXISTS public.wallet_adjustments (
  id                    UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  reference             TEXT          NOT NULL UNIQUE,
  wallet_id             UUID          NOT NULL REFERENCES public.wallets (id) ON DELETE RESTRICT,
  account_kind          TEXT          NOT NULL DEFAULT 'available' CHECK (account_kind IN (
                          'available','pending','hold','dispute','reserve','fee'
                        )),
  direction             TEXT          NOT NULL CHECK (direction IN ('debit','credit')),
  amount                NUMERIC(16,2) NOT NULL CHECK (amount > 0),
  currency              TEXT          NOT NULL DEFAULT 'XOF' CHECK (char_length(currency) = 3),
  reason                TEXT          NOT NULL CHECK (char_length(btrim(reason)) >= 5),
  justification         TEXT,
  status                TEXT          NOT NULL DEFAULT 'pending_approval'
                        CHECK (status IN ('pending_approval','approved','rejected','applied','cancelled')),
  requested_by          UUID          NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  requested_ip          TEXT,
  requested_device      TEXT,
  approved_by           UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  approved_at           TIMESTAMPTZ,
  rejected_by           UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  rejected_at           TIMESTAMPTZ,
  rejection_reason      TEXT,
  applied_transaction_id UUID         REFERENCES public.ledger_transactions (id) ON DELETE SET NULL,
  created_at            TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  -- Le demandeur ne peut pas etre son propre approbateur (verifie aussi par la RPC).
  CONSTRAINT wallet_adjustments_two_persons CHECK (
    approved_by IS NULL OR approved_by <> requested_by
  )
);

CREATE INDEX IF NOT EXISTS idx_wallet_adjustments_status ON public.wallet_adjustments (status, created_at DESC);

DROP TRIGGER IF EXISTS trg_wallet_adjustments_updated_at ON public.wallet_adjustments;
CREATE TRIGGER trg_wallet_adjustments_updated_at
  BEFORE UPDATE ON public.wallet_adjustments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── 10. Partenaires, soldes reels et rapprochement (§17) ────────────────────
-- Aucune cle secrete n'est stockee ici : `credentials_ref` designe un secret
-- range ailleurs (variables d'environnement / coffre), jamais la valeur elle-meme.
CREATE TABLE IF NOT EXISTS public.provider_accounts (
  id              UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  provider        TEXT        NOT NULL,
  label           TEXT        NOT NULL,
  currency        TEXT        NOT NULL DEFAULT 'XOF' CHECK (char_length(currency) = 3),
  credentials_ref TEXT,
  is_active       BOOLEAN     NOT NULL DEFAULT FALSE,
  notes           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, label)
);

DROP TRIGGER IF EXISTS trg_provider_accounts_updated_at ON public.provider_accounts;
CREATE TRIGGER trg_provider_accounts_updated_at
  BEFORE UPDATE ON public.provider_accounts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

/** Ce que le partenaire dit detenir — jamais confondu avec notre registre. */
CREATE TABLE IF NOT EXISTS public.provider_balances (
  id                  UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  provider_account_id UUID          NOT NULL REFERENCES public.provider_accounts (id) ON DELETE RESTRICT,
  currency            TEXT          NOT NULL DEFAULT 'XOF' CHECK (char_length(currency) = 3),
  available_amount    NUMERIC(16,2) NOT NULL,
  source              TEXT          NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','api','statement')),
  checked_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  created_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_provider_balances_account
  ON public.provider_balances (provider_account_id, checked_at DESC);

/**
 * Rapprochement : notre registre face au partenaire.
 * Une difference n'est JAMAIS silencieuse : elle est enregistree, et une
 * transaction `settlement_diff` peut la porter au registre (§17).
 */
CREATE TABLE IF NOT EXISTS public.reconciliation_records (
  id                  UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  provider_account_id UUID          NOT NULL REFERENCES public.provider_accounts (id) ON DELETE RESTRICT,
  currency            TEXT          NOT NULL DEFAULT 'XOF' CHECK (char_length(currency) = 3),
  period_start        TIMESTAMPTZ   NOT NULL,
  period_end          TIMESTAMPTZ   NOT NULL,
  /** Total attendu d'apres NOTRE registre (sorties/entrees externes). */
  expected_amount     NUMERIC(16,2) NOT NULL,
  /** Total declare par le partenaire. */
  reported_amount     NUMERIC(16,2) NOT NULL,
  /** reported - expected : 0 = equilibre, sinon ecart a expliquer. */
  difference          NUMERIC(16,2) NOT NULL,
  status              TEXT          NOT NULL DEFAULT 'balanced'
                      CHECK (status IN ('balanced','mismatch','investigating','resolved')),
  notes               TEXT,
  investigated_by     UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  resolved_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  CHECK (period_end >= period_start)
);

CREATE INDEX IF NOT EXISTS idx_reconciliation_account
  ON public.reconciliation_records (provider_account_id, created_at DESC);

-- ─── 11. Risque et journal du portefeuille (§13, §20) ────────────────────────
CREATE TABLE IF NOT EXISTS public.risk_events (
  id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id     UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  wallet_id   UUID        REFERENCES public.wallets (id) ON DELETE SET NULL,
  kind        TEXT        NOT NULL CHECK (kind IN (
                'withdrawal_new_destination',
                'withdrawal_large',
                'withdrawal_velocity',
                'login_new_device',
                'payout_detail_change',
                'manual_review'
              )),
  severity    TEXT        NOT NULL DEFAULT 'low' CHECK (severity IN ('low','medium','high')),
  score       INTEGER     NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 100),
  details     JSONB       NOT NULL DEFAULT '{}'::jsonb,
  resolved_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_risk_events_user ON public.risk_events (user_id, created_at DESC);

/** Journal du moteur : append-only, comme le registre. */
CREATE TABLE IF NOT EXISTS public.wallet_audit_log (
  id          BIGSERIAL   PRIMARY KEY,
  actor_id    UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  action      TEXT        NOT NULL,
  wallet_id   UUID        REFERENCES public.wallets (id) ON DELETE SET NULL,
  entity_type TEXT,
  entity_id   TEXT,
  details     JSONB       NOT NULL DEFAULT '{}'::jsonb,
  ip          TEXT,
  device      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallet_audit_created ON public.wallet_audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_audit_actor   ON public.wallet_audit_log (actor_id);

CREATE OR REPLACE FUNCTION public.wallet_audit_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Journal immuable : ajoutez une nouvelle entree au lieu de modifier celle-ci.';
END;
$$;

DROP TRIGGER IF EXISTS trg_wallet_audit_immutable ON public.wallet_audit_log;
CREATE TRIGGER trg_wallet_audit_immutable
  BEFORE UPDATE OR DELETE ON public.wallet_audit_log
  FOR EACH ROW EXECUTE FUNCTION public.wallet_audit_immutable();

-- =============================================================================
-- 12. MOTEUR : ouverture de portefeuille, comptes, soldes
-- =============================================================================

/** Ouvre (ou retrouve) le portefeuille d'un utilisateur. Idempotent par nature. */
CREATE OR REPLACE FUNCTION public.wallet_for_user(
  p_owner_id UUID,
  p_wallet_type TEXT,
  p_currency TEXT DEFAULT 'XOF'
)
RETURNS public.wallets
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wallet public.wallets;
  v_role   TEXT;
BEGIN
  IF p_wallet_type NOT IN ('customer','seller','courier','platform','fee') THEN
    RAISE EXCEPTION 'Type de portefeuille inconnu : %', p_wallet_type;
  END IF;

  IF p_wallet_type IN ('platform','fee') THEN
    SELECT * INTO v_wallet FROM public.wallets
     WHERE wallet_type = p_wallet_type AND owner_id IS NULL;
    IF FOUND THEN RETURN v_wallet; END IF;

    INSERT INTO public.wallets (owner_id, owner_role, wallet_type, label, currency)
    VALUES (NULL, 'system', p_wallet_type,
            CASE p_wallet_type WHEN 'platform' THEN 'Commissions IBXpress'
                               ELSE 'Frais et reserve IBXpress' END, p_currency)
    RETURNING * INTO v_wallet;
  ELSE
    IF p_owner_id IS NULL THEN
      RAISE EXCEPTION 'Un portefeuille % doit avoir un proprietaire.', p_wallet_type;
    END IF;

    SELECT * INTO v_wallet FROM public.wallets
     WHERE owner_id = p_owner_id AND wallet_type = p_wallet_type;
    IF FOUND THEN RETURN v_wallet; END IF;

    v_role := CASE p_wallet_type WHEN 'seller' THEN 'seller'
                                 WHEN 'courier' THEN 'delivery_driver'
                                 ELSE 'buyer' END;

    INSERT INTO public.wallets (owner_id, owner_role, wallet_type, currency)
    VALUES (p_owner_id, v_role, p_wallet_type, p_currency)
    RETURNING * INTO v_wallet;
  END IF;

  RETURN v_wallet;
END;
$$;

/** Compte (available, pending, hold…) d'un portefeuille, cree a la demande. */
CREATE OR REPLACE FUNCTION public.wallet_account(
  p_wallet_id UUID,
  p_kind TEXT,
  p_currency TEXT DEFAULT 'XOF'
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  SELECT id INTO v_id FROM public.wallet_accounts
   WHERE wallet_id = p_wallet_id AND kind = p_kind AND currency = p_currency;

  IF v_id IS NOT NULL THEN RETURN v_id; END IF;

  INSERT INTO public.wallet_accounts (wallet_id, kind, currency)
  VALUES (p_wallet_id, p_kind, p_currency)
  ON CONFLICT (wallet_id, kind, currency) DO UPDATE SET kind = EXCLUDED.kind
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

/**
 * Soldes d'un portefeuille, CALCULES depuis le registre (§3, §6).
 * Aucun de ces montants n'est stocke : ils sont la somme des ecritures.
 */
CREATE OR REPLACE FUNCTION public.wallet_balances(p_wallet_id UUID)
RETURNS TABLE (
  kind TEXT,
  amount NUMERIC,
  currency TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT a.kind,
         COALESCE(SUM(CASE WHEN e.direction = 'credit' THEN e.amount ELSE -e.amount END), 0)::NUMERIC AS amount,
         a.currency
    FROM public.wallet_accounts a
    LEFT JOIN public.ledger_entries e ON e.account_id = a.id
   WHERE a.wallet_id = p_wallet_id
   GROUP BY a.kind, a.currency;
$$;

/**
 * Raccourci lisible : solde total, disponible, en attente, bloque.
 *   total     = disponible + en attente + litige + reserve (les comptes du client)
 *   available = retirable immediatement
 */
CREATE OR REPLACE FUNCTION public.wallet_summary(p_wallet_id UUID)
RETURNS TABLE (
  currency TEXT,
  available NUMERIC,
  pending NUMERIC,
  on_hold NUMERIC,
  in_dispute NUMERIC,
  reserved NUMERIC,
  total NUMERIC
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH b AS (SELECT * FROM public.wallet_balances(p_wallet_id))
  SELECT COALESCE((SELECT currency FROM b LIMIT 1), 'XOF'),
         COALESCE((SELECT amount FROM b WHERE kind = 'available'), 0),
         COALESCE((SELECT amount FROM b WHERE kind = 'pending'), 0),
         COALESCE((SELECT amount FROM b WHERE kind = 'hold'), 0),
         COALESCE((SELECT amount FROM b WHERE kind = 'dispute'), 0),
         COALESCE((SELECT amount FROM b WHERE kind = 'reserve'), 0),
         COALESCE((SELECT amount FROM b WHERE kind IN ('available','pending','hold','dispute','reserve')), 0);
$$;

-- =============================================================================
-- 13. MOTEUR : la seule porte d'entree de l'argent — ledger_post
-- =============================================================================
-- Toute variation d'argent passe par ici. La fonction :
--   1. refuse une operation deja postee (meme cle d'idempotence) en renvoyant la
--      transaction EXISTANTE au lieu d'en creer une seconde ;
--   2. refuse un ensemble d'ecritures DESEQUILIBRE ;
--   3. refuse une ecriture sur un compte d'une autre devise ;
--   4. ecrit la transaction, ses ecritures et un evenement d'audit en une seule
--      transaction Postgres (tout ou rien).
-- La fonction est SECURITY DEFINER : elle est la SEULE a pouvoir ecrire dans le
-- registre, et elle le fait apres avoir verifie ces quatre regles. Les clients
-- (authenticated) n'obtiennent aucun droit d'INSERT sur les tables ledger.

CREATE SEQUENCE IF NOT EXISTS public.wallet_ref_seq;

CREATE OR REPLACE FUNCTION public.wallet_next_reference(p_prefix TEXT)
RETURNS TEXT
LANGUAGE sql
VOLATILE
AS $$
  SELECT p_prefix || '-' || to_char(NOW(), 'YYYYMMDD') || '-'
         || lpad(nextval('public.wallet_ref_seq')::TEXT, 6, '0');
$$;

CREATE OR REPLACE FUNCTION public.ledger_post(
  p_idempotency_key TEXT,
  p_tx_type         TEXT,
  p_amount          NUMERIC,
  p_currency        TEXT,
  p_memo            TEXT,
  p_entries         JSONB,
  p_order_id        UUID DEFAULT NULL,
  p_delivery_id     UUID DEFAULT NULL,
  p_withdrawal_id   UUID DEFAULT NULL,
  p_dispute_id      UUID DEFAULT NULL,
  p_reverses        UUID DEFAULT NULL,
  p_created_by      UUID DEFAULT NULL
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing  public.ledger_transactions;
  v_tx        public.ledger_transactions;
  v_entry     JSONB;
  v_ok        INTEGER;
  v_direction TEXT;
  v_amount    NUMERIC;
  v_debits    NUMERIC := 0;
  v_credits   NUMERIC := 0;
  v_count     INTEGER := 0;
BEGIN
  IF p_idempotency_key IS NULL OR btrim(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'Cle d''idempotence obligatoire.';
  END IF;

  -- (1) Idempotence : une operation financiere ne s'execute qu'une fois.
  SELECT * INTO v_existing FROM public.ledger_transactions
   WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  IF p_tx_type IS NULL OR btrim(p_tx_type) = '' THEN
    RAISE EXCEPTION 'Type de transaction obligatoire.';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Le montant de l''operation doit etre strictement positif.';
  END IF;
  IF p_currency IS NULL OR char_length(upper(p_currency)) <> 3 THEN
    RAISE EXCEPTION 'Devise invalide : 3 lettres attendues (ex. XOF).';
  END IF;
  IF p_entries IS NULL OR jsonb_typeof(p_entries) <> 'array' OR jsonb_array_length(p_entries) < 2 THEN
    RAISE EXCEPTION 'Une transaction double-entree exige au moins DEUX ecritures.';
  END IF;

  -- (2) et (3) : chaque ecriture est verifiee, puis l'ensemble doit etre equilibre.
  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_entries) LOOP
    v_direction := lower(COALESCE(v_entry->>'direction', ''));
    v_amount := NULLIF(v_entry->>'amount', '')::NUMERIC;

    IF NULLIF(v_entry->>'account_id', '') IS NULL THEN
      RAISE EXCEPTION 'Ecriture sans compte : l''identifiant de compte est obligatoire.';
    END IF;
    IF v_direction NOT IN ('debit','credit') THEN
      RAISE EXCEPTION 'Sens d''ecriture invalide : % (attendu debit ou credit).', v_direction;
    END IF;
    IF v_amount IS NULL OR v_amount <= 0 THEN
      RAISE EXCEPTION 'Chaque ecriture doit porter un montant strictement positif.';
    END IF;

    SELECT COUNT(*) INTO v_ok
      FROM public.wallet_accounts a
     WHERE a.id = (v_entry->>'account_id')::UUID
       AND a.currency = upper(p_currency);
    IF v_ok = 0 THEN
      RAISE EXCEPTION 'Compte de portefeuille introuvable ou en devise differente (attendu %).', upper(p_currency);
    END IF;

    IF v_direction = 'debit' THEN v_debits := v_debits + v_amount;
    ELSE v_credits := v_credits + v_amount; END IF;

    v_count := v_count + 1;
  END LOOP;

  IF ROUND(v_debits, 2) <> ROUND(v_credits, 2) THEN
    RAISE EXCEPTION 'Transaction desequilibree : debits % <> credits %. Le registre est en double-entree.',
      ROUND(v_debits, 2), ROUND(v_credits, 2);
  END IF;

  -- (4) Ecriture de la transaction et de ses ecritures.
  INSERT INTO public.ledger_transactions (
    reference, tx_type, status, currency, amount, memo,
    order_id, delivery_id, withdrawal_id, dispute_id,
    idempotency_key, reverses_transaction_id, created_by
  )
  VALUES (
    public.wallet_next_reference('TX'), p_tx_type, 'posted', upper(p_currency), p_amount,
    NULLIF(btrim(COALESCE(p_memo, '')), ''),
    p_order_id, p_delivery_id, p_withdrawal_id, p_dispute_id,
    p_idempotency_key, p_reverses, p_created_by
  )
  RETURNING * INTO v_tx;
  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_entries) LOOP
    INSERT INTO public.ledger_entries (transaction_id, account_id, direction, amount)
    VALUES (
      v_tx.id,
      (v_entry->>'account_id')::UUID,
      lower(v_entry->>'direction'),
      (v_entry->>'amount')::NUMERIC
    );
  END LOOP;

  INSERT INTO public.wallet_audit_log (actor_id, action, entity_type, entity_id, details)
  VALUES (p_created_by, 'ledger.post', 'ledger_transaction', v_tx.id::TEXT,
          jsonb_build_object(
            'reference', v_tx.reference,
            'txType', p_tx_type,
            'amount', p_amount,
            'currency', upper(p_currency),
            'entries', v_count
          ));

  RETURN v_tx;
END;
$$;

/** Solde d'UN compte (somme des ecritures) : brique de tous les controles. */
CREATE OR REPLACE FUNCTION public.wallet_account_balance(p_account_id UUID)
RETURNS NUMERIC
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount ELSE -amount END), 0)::NUMERIC
    FROM public.ledger_entries
   WHERE account_id = p_account_id;
$$;

-- =============================================================================
-- 14. OPERATIONS METIER (§4, §5, §6, §7)
-- =============================================================================

/**
 * Recharge du client : l'argent entre par le compte `external` (le partenaire
 * nous l'a verse) et devient disponible chez le client.
 * N'est appelee QU'APRES verification du paiement (§10).
 */
CREATE OR REPLACE FUNCTION public.wallet_deposit_topup(
  p_user_id        UUID,
  p_amount         NUMERIC,
  p_idempotency_key TEXT,
  p_provider        TEXT,
  p_provider_ref    TEXT,
  p_currency        TEXT DEFAULT 'XOF'
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_customer public.wallets;
  v_platform public.wallets;
  v_acc_cust UUID;
  v_acc_ext  UUID;
BEGIN
  v_customer := public.wallet_for_user(p_user_id, 'customer', p_currency);
  v_platform := public.wallet_for_user(NULL, 'platform', p_currency);

  v_acc_cust := public.wallet_account(v_customer.id, 'available', p_currency);
  v_acc_ext  := public.wallet_account(v_platform.id, 'external', p_currency);

  RETURN public.ledger_post(
    p_idempotency_key => p_idempotency_key,
    p_tx_type         => 'deposit',
    p_amount          => p_amount,
    p_currency        => p_currency,
    p_memo            => 'Recharge du portefeuille via ' || COALESCE(p_provider, 'PSP'),
    p_entries         => jsonb_build_array(
                           jsonb_build_object('account_id', v_acc_ext,  'direction', 'debit',  'amount', p_amount),
                           jsonb_build_object('account_id', v_acc_cust, 'direction', 'credit', 'amount', p_amount)
                         ),
    p_created_by      => p_user_id
  );
END;
$$;

/**
 * Achat : le client paie, le vendeur est credite EN ATTENTE (§6), et la
 * commission IBXpress est constatee. Le vendeur ne peut pas encore retirer :
 * c'est la livraison confirmee qui debloque (voir wallet_release_sale).
 *
 *   CLIENT available   -montant
 *   VENDEUR pending    +montant - commission
 *   PLATFORM fee       +commission
 */
CREATE OR REPLACE FUNCTION public.wallet_charge_order(
  p_order_id        UUID,
  p_buyer_id        UUID,
  p_seller_id       UUID,
  p_amount          NUMERIC,
  p_platform_fee    NUMERIC,
  p_idempotency_key TEXT,
  p_currency        TEXT DEFAULT 'XOF'
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_customer   public.wallets;
  v_seller     public.wallets;
  v_platform   public.wallets;
  v_acc_cust   UUID;
  v_acc_seller UUID;
  v_acc_fee    UUID;
  v_seller_net NUMERIC;
  v_available  NUMERIC;
  v_entries    JSONB;
BEGIN
  IF p_platform_fee < 0 THEN
    RAISE EXCEPTION 'La commission ne peut pas etre negative.';
  END IF;
  IF p_platform_fee >= p_amount THEN
    RAISE EXCEPTION 'La commission doit rester inferieure au montant paye.';
  END IF;

  v_seller_net := ROUND(p_amount - p_platform_fee, 2);

  v_customer := public.wallet_for_user(p_buyer_id, 'customer', p_currency);
  v_seller   := public.wallet_for_user(p_seller_id, 'seller', p_currency);
  v_platform := public.wallet_for_user(NULL, 'platform', p_currency);

  v_acc_cust   := public.wallet_account(v_customer.id, 'available', p_currency);
  v_acc_seller := public.wallet_account(v_seller.id, 'pending', p_currency);
  v_acc_fee    := public.wallet_account(v_platform.id, 'fee', p_currency);

  -- Idempotence d'abord : si l'achat est deja passe, on renvoie la transaction.
  IF EXISTS (SELECT 1 FROM public.ledger_transactions WHERE idempotency_key = p_idempotency_key) THEN
    RETURN (SELECT t FROM public.ledger_transactions t WHERE t.idempotency_key = p_idempotency_key);
  END IF;

  -- Aucun solde negatif : on refuse d'encaisser sans provision.
  v_available := public.wallet_account_balance(v_acc_cust);
  IF v_available < p_amount THEN
    RAISE EXCEPTION 'Solde insuffisant : disponible %, demande %.', v_available, p_amount;
  END IF;

  -- Ecritures : le client est debite du montant total, le vendeur credite de son
  -- net en ATTENTE. La ligne de commission n'existe QUE si elle est non nulle :
  -- une ecriture de montant nul serait refusee (et n'a aucun sens comptable).
  v_entries := jsonb_build_array(
                 jsonb_build_object('account_id', v_acc_cust,   'direction', 'debit',  'amount', p_amount),
                 jsonb_build_object('account_id', v_acc_seller, 'direction', 'credit', 'amount', v_seller_net)
               );

  IF p_platform_fee > 0 THEN
    v_entries := v_entries || jsonb_build_array(
      jsonb_build_object('account_id', v_acc_fee, 'direction', 'credit', 'amount', p_platform_fee)
    );
  END IF;

  RETURN public.ledger_post(
    p_idempotency_key => p_idempotency_key,
    p_tx_type         => 'purchase',
    p_amount          => p_amount,
    p_currency        => p_currency,
    p_memo            => 'Achat paye par le portefeuille du client',
    p_entries         => v_entries,
    p_order_id        => p_order_id,
    p_created_by      => p_buyer_id
  );
END;
$$;

/**
 * Livraison confirmee : l'argent du vendeur passe de « en attente » a
 * « disponible » (§6). C'est ICI que le vendeur gagne le droit de retirer.
 *
 *   VENDEUR pending    -net
 *   VENDEUR available  +net
 */
CREATE OR REPLACE FUNCTION public.wallet_release_sale(
  p_seller_id       UUID,
  p_amount          NUMERIC,
  p_idempotency_key TEXT,
  p_order_id        UUID DEFAULT NULL,
  p_delivery_id     UUID DEFAULT NULL,
  p_currency        TEXT DEFAULT 'XOF'
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seller     public.wallets;
  v_acc_pend   UUID;
  v_acc_avail  UUID;
  v_pending    NUMERIC;
BEGIN
  v_seller := public.wallet_for_user(p_seller_id, 'seller', p_currency);
  v_acc_pend  := public.wallet_account(v_seller.id, 'pending', p_currency);
  v_acc_avail := public.wallet_account(v_seller.id, 'available', p_currency);

  IF EXISTS (SELECT 1 FROM public.ledger_transactions WHERE idempotency_key = p_idempotency_key) THEN
    RETURN (SELECT t FROM public.ledger_transactions t WHERE t.idempotency_key = p_idempotency_key);
  END IF;

  v_pending := public.wallet_account_balance(v_acc_pend);
  IF v_pending < p_amount THEN
    RAISE EXCEPTION 'Montant en attente insuffisant : % disponible, % demande.', v_pending, p_amount;
  END IF;

  RETURN public.ledger_post(
    p_idempotency_key => p_idempotency_key,
    p_tx_type         => 'sale_release',
    p_amount          => p_amount,
    p_currency        => p_currency,
    p_memo            => 'Livraison confirmee : fonds degages pour le vendeur',
    p_entries         => jsonb_build_array(
                           jsonb_build_object('account_id', v_acc_pend,  'direction', 'debit',  'amount', p_amount),
                           jsonb_build_object('account_id', v_acc_avail, 'direction', 'credit', 'amount', p_amount)
                         ),
    p_order_id        => p_order_id,
    p_delivery_id     => p_delivery_id
  );
END;
$$;

-- =============================================================================
-- 15. RETRAITS : reserve, execution, retour en cas d'echec (§8, §9)
-- =============================================================================

/**
 * Demande de retrait. Ne DEBITE pas : elle RESERVE (§8).
 *
 *   VENDEUR available  -montant
 *   VENDEUR hold       +montant
 *
 * Le montant quitte le « disponible » mais reste au vendeur : tant que le
 * partenaire n'a pas paye, l'argent n'est pas sorti de la plateforme.
 */
CREATE OR REPLACE FUNCTION public.wallet_withdrawal_reserve(
  p_wallet_id       UUID,
  p_amount          NUMERIC,
  p_idempotency_key TEXT,
  p_reason          TEXT DEFAULT 'Demande de retrait',
  p_currency        TEXT DEFAULT 'XOF'
)
RETURNS TABLE (transaction_id UUID, hold_id UUID)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_acc_avail UUID;
  v_acc_hold  UUID;
  v_available NUMERIC;
  v_tx        public.ledger_transactions;
  v_hold_id   UUID;
BEGIN
  v_acc_avail := public.wallet_account(p_wallet_id, 'available', p_currency);
  v_acc_hold  := public.wallet_account(p_wallet_id, 'hold', p_currency);

  v_available := public.wallet_account_balance(v_acc_avail);

  -- Regle absolue : on ne reserve jamais plus que le disponible calcule.
  IF v_available < p_amount THEN
    RAISE EXCEPTION 'Solde disponible insuffisant : % disponible, % demande.', v_available, p_amount;
  END IF;

  v_tx := public.ledger_post(
    p_idempotency_key => p_idempotency_key,
    p_tx_type         => 'withdrawal',
    p_amount          => p_amount,
    p_currency        => p_currency,
    p_memo            => COALESCE(p_reason, 'Demande de retrait'),
    p_entries         => jsonb_build_array(
                           jsonb_build_object('account_id', v_acc_avail, 'direction', 'debit',  'amount', p_amount),
                           jsonb_build_object('account_id', v_acc_hold,  'direction', 'credit', 'amount', p_amount)
                         )
  );

  -- La reserve est materialisee par un hold : elle apparait dans le solde
  -- « bloque » et pourra etre liberee si le retrait echoue.
  SELECT h.id INTO v_hold_id
    FROM public.wallet_holds h
   WHERE h.wallet_id = p_wallet_id
     AND h.kind = 'withdrawal'
     AND h.reference = p_idempotency_key
     AND h.status = 'active';

  IF v_hold_id IS NULL THEN
    INSERT INTO public.wallet_holds (wallet_id, kind, amount, currency, reason, reference)
    VALUES (p_wallet_id, 'withdrawal', p_amount, p_currency,
            COALESCE(p_reason, 'Demande de retrait'), p_idempotency_key)
    RETURNING id INTO v_hold_id;
  END IF;

  RETURN QUERY SELECT v_tx.id, v_hold_id;
END;
$$;

/**
 * Resultat d'un retrait.
 *   'paid'   : l'argent est sorti (hold → external), le hold est consomme.
 *   'failed' : retour au disponible (hold → available), le hold est libere.
 * Idempotent : rejouer la meme reponse ne deplace jamais l'argent deux fois.
 */
CREATE OR REPLACE FUNCTION public.wallet_withdrawal_settle(
  p_wallet_id       UUID,
  p_hold_id         UUID,
  p_amount          NUMERIC,
  p_succeeded       BOOLEAN,
  p_idempotency_key TEXT,
  p_provider        TEXT DEFAULT NULL,
  p_provider_ref    TEXT DEFAULT NULL,
  p_currency        TEXT DEFAULT 'XOF'
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_platform  public.wallets;
  v_acc_hold  UUID;
  v_acc_avail UUID;
  v_acc_ext   UUID;
  v_hold      public.wallet_holds;
BEGIN
  -- Idempotence : si cette etape est deja passee, on renvoie la transaction.
  IF EXISTS (SELECT 1 FROM public.ledger_transactions WHERE idempotency_key = p_idempotency_key) THEN
    RETURN (SELECT t FROM public.ledger_transactions t WHERE t.idempotency_key = p_idempotency_key);
  END IF;

  SELECT * INTO v_hold FROM public.wallet_holds WHERE id = p_hold_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reserve de retrait introuvable.';
  END IF;
  IF v_hold.wallet_id <> p_wallet_id THEN
    RAISE EXCEPTION 'Cette reserve appartient a un autre portefeuille.';
  END IF;
  IF v_hold.status <> 'active' THEN
    RAISE EXCEPTION 'Cette reserve de retrait n''est plus active (etat : %).', v_hold.status;
  END IF;

  v_acc_hold  := public.wallet_account(p_wallet_id, 'hold', p_currency);
  v_acc_avail := public.wallet_account(p_wallet_id, 'available', p_currency);

  IF p_succeeded THEN
    v_platform := public.wallet_for_user(NULL, 'platform', p_currency);
    v_acc_ext  := public.wallet_account(v_platform.id, 'external', p_currency);

    UPDATE public.wallet_holds SET status = 'captured', released_at = NOW() WHERE id = p_hold_id;

    RETURN public.ledger_post(
      p_idempotency_key => p_idempotency_key,
      p_tx_type         => 'withdrawal',
      p_amount          => p_amount,
      p_currency        => p_currency,
      p_memo            => 'Retrait paye a l''utilisateur' || COALESCE(' via ' || p_provider, ''),
      p_entries         => jsonb_build_array(
                             jsonb_build_object('account_id', v_acc_hold, 'direction', 'debit',  'amount', p_amount),
                             jsonb_build_object('account_id', v_acc_ext,  'direction', 'credit', 'amount', p_amount)
                           )
    );
  END IF;

  -- Echec : les fonds retournent au disponible, sans rien perdre.
  UPDATE public.wallet_holds SET status = 'released', released_at = NOW() WHERE id = p_hold_id;

  RETURN public.ledger_post(
    p_idempotency_key => p_idempotency_key,
    p_tx_type         => 'withdrawal_return',
    p_amount          => p_amount,
    p_currency        => p_currency,
    p_memo            => 'Retrait echoue : fonds rendus au disponible'
                         || COALESCE(' (' || p_provider_ref || ')', ''),
    p_entries         => jsonb_build_array(
                           jsonb_build_object('account_id', v_acc_hold,  'direction', 'debit',  'amount', p_amount),
                           jsonb_build_object('account_id', v_acc_avail, 'direction', 'credit', 'amount', p_amount)
                         )
  );
END;
$$;

-- =============================================================================
-- 16. LITIGES : gele, puis repartit (§7) — l'argent n'est jamais detruit
-- =============================================================================

/**
 * Ouverture d'un litige : les fonds du vendeur passent de « en attente » ou
 * « disponible » vers le compte « dispute ». Ils restent sur son portefeuille
 * mais ne sont plus retirables tant que la decision n'est pas rendue.
 */
CREATE OR REPLACE FUNCTION public.wallet_dispute_open(
  p_wallet_id       UUID,
  p_amount          NUMERIC,
  p_reason          TEXT,
  p_idempotency_key TEXT,
  p_order_id        UUID DEFAULT NULL,
  p_delivery_id     UUID DEFAULT NULL,
  p_customer_id     UUID DEFAULT NULL,
  p_currency        TEXT DEFAULT 'XOF'
)
RETURNS TABLE (dispute_id UUID, transaction_id UUID, hold_id UUID)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_acc_pend   UUID;
  v_acc_avail  UUID;
  v_acc_disp   UUID;
  v_pending    NUMERIC;
  v_available  NUMERIC;
  v_from       UUID;
  v_tx         public.ledger_transactions;
  v_dispute_id UUID;
  v_hold_id    UUID;
BEGIN
  IF p_reason IS NULL OR char_length(btrim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'Un litige exige un motif (5 caracteres minimum).';
  END IF;

  v_acc_pend  := public.wallet_account(p_wallet_id, 'pending', p_currency);
  v_acc_avail := public.wallet_account(p_wallet_id, 'available', p_currency);
  v_acc_disp  := public.wallet_account(p_wallet_id, 'dispute', p_currency);

  -- Priorite aux fonds encore en attente (vente non encore degagee) : c'est le
  -- cas normal d'un litige pendant la livraison.
  v_pending   := public.wallet_account_balance(v_acc_pend);
  v_available := public.wallet_account_balance(v_acc_avail);

  IF v_pending >= p_amount THEN
    v_from := v_acc_pend;
  ELSIF v_available >= p_amount THEN
    v_from := v_acc_avail;
  ELSE
    RAISE EXCEPTION 'Fonds insuffisants pour geler % : en attente %, disponible %.',
      p_amount, v_pending, v_available;
  END IF;

  v_tx := public.ledger_post(
    p_idempotency_key => p_idempotency_key || ':hold',
    p_tx_type         => 'dispute_hold',
    p_amount          => p_amount,
    p_currency        => p_currency,
    p_memo            => 'Litige : fonds geles — ' || btrim(p_reason),
    p_entries         => jsonb_build_array(
                           jsonb_build_object('account_id', v_from,    'direction', 'debit',  'amount', p_amount),
                           jsonb_build_object('account_id', v_acc_disp, 'direction', 'credit', 'amount', p_amount)
                         ),
    p_order_id        => p_order_id,
    p_delivery_id     => p_delivery_id
  );

  INSERT INTO public.wallet_holds (wallet_id, kind, amount, currency, reason, reference)
  VALUES (p_wallet_id, 'dispute', p_amount, p_currency, btrim(p_reason), p_idempotency_key || ':hold')
  RETURNING id INTO v_hold_id;

  INSERT INTO public.wallet_disputes (
    reference, kind, order_id, delivery_id, wallet_id, customer_id,
    amount, currency, status, reason, hold_id
  )
  VALUES (
    public.wallet_next_reference('DSP'), 'order', p_order_id, p_delivery_id, p_wallet_id, p_customer_id,
    p_amount, p_currency, 'open', btrim(p_reason), v_hold_id
  )
  RETURNING id INTO v_dispute_id;

  UPDATE public.ledger_transactions SET dispute_id = v_dispute_id WHERE id = v_tx.id;

  RETURN QUERY SELECT v_dispute_id, v_tx.id, v_hold_id;
END;
$$;

/**
 * Decision de litige : repartition exacte entre le client et le vendeur.
 *   - tout au client   : customer_amount = montant, seller_amount = 0
 *   - tout au vendeur  : customer_amount = 0, seller_amount = montant
 *   - decision partagee : les deux.
 * La somme des deux parts doit etre EGALE au montant gele : aucun franc ne
 * s'evapore, aucun franc ne se cree.
 */
CREATE OR REPLACE FUNCTION public.wallet_dispute_resolve(
  p_dispute_id      UUID,
  p_customer_amount NUMERIC,
  p_seller_amount   NUMERIC,
  p_decision_note   TEXT,
  p_idempotency_key TEXT,
  p_decided_by      UUID DEFAULT NULL
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_dispute    public.wallet_disputes;
  v_acc_disp   UUID;
  v_acc_seller UUID;
  v_acc_cust   UUID;
  v_customer   public.wallets;
  v_entries    JSONB;
BEGIN
  SELECT * INTO v_dispute FROM public.wallet_disputes WHERE id = p_dispute_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Litige introuvable.';
  END IF;
  IF v_dispute.status NOT IN ('open','investigating') THEN
    RAISE EXCEPTION 'Ce litige est deja tranche (etat : %).', v_dispute.status;
  END IF;
  IF p_customer_amount < 0 OR p_seller_amount < 0 THEN
    RAISE EXCEPTION 'Les parts ne peuvent pas etre negatives.';
  END IF;
  IF ROUND(p_customer_amount + p_seller_amount, 2) <> ROUND(v_dispute.amount, 2) THEN
    RAISE EXCEPTION 'La repartition doit totaliser exactement % (recu : % + %).',
      v_dispute.amount, p_customer_amount, p_seller_amount;
  END IF;

  v_acc_disp   := public.wallet_account(v_dispute.wallet_id, 'dispute', v_dispute.currency);
  v_acc_seller := public.wallet_account(v_dispute.wallet_id, 'available', v_dispute.currency);
  v_customer   := public.wallet_for_user(v_dispute.customer_id, 'customer', v_dispute.currency);
  v_acc_cust   := public.wallet_account(v_customer.id, 'available', v_dispute.currency);

  -- Le compte en litige est toujours debite du montant total gele.
  v_entries := jsonb_build_array(
    jsonb_build_object('account_id', v_acc_disp, 'direction', 'debit', 'amount', v_dispute.amount)
  );

  IF p_seller_amount > 0 THEN
    v_entries := v_entries || jsonb_build_array(
      jsonb_build_object('account_id', v_acc_seller, 'direction', 'credit', 'amount', p_seller_amount)
    );
  END IF;

  IF p_customer_amount > 0 THEN
    v_entries := v_entries || jsonb_build_array(
      jsonb_build_object('account_id', v_acc_cust, 'direction', 'credit', 'amount', p_customer_amount)
    );
  END IF;

  UPDATE public.wallet_disputes
     SET status = CASE
                    WHEN p_customer_amount > 0 AND p_seller_amount > 0 THEN 'split'
                    WHEN p_customer_amount > 0 THEN 'resolved_customer'
                    WHEN p_seller_amount > 0 THEN 'resolved_seller'
                    ELSE 'rejected'
                  END,
         customer_amount = p_customer_amount,
         seller_amount   = p_seller_amount,
         decision_note   = NULLIF(btrim(COALESCE(p_decision_note, '')), ''),
         decided_by      = p_decided_by,
         decided_at      = NOW()
   WHERE id = v_dispute.id;

  UPDATE public.wallet_holds
     SET status = 'released', released_at = NOW()
   WHERE id = v_dispute.hold_id AND status = 'active';

  RETURN public.ledger_post(
    p_idempotency_key => p_idempotency_key,
    p_tx_type         => 'dispute_release',
    p_amount          => v_dispute.amount,
    p_currency        => v_dispute.currency,
    p_memo            => 'Litige tranche : ' || COALESCE(NULLIF(btrim(COALESCE(p_decision_note, '')), ''), 'decision enregistree'),
    p_entries         => v_entries,
    p_order_id        => v_dispute.order_id,
    p_delivery_id     => v_dispute.delivery_id,
    p_dispute_id      => v_dispute.id,
    p_created_by      => p_decided_by
  );
END;
$$;

-- =============================================================================
-- 17. CORRECTION (§16) : on n'efface rien, on ajoute l'inverse
-- =============================================================================

/**
 * Corrige une transaction postee en creant son EXACTE OPPOSEE : chaque ecriture
 * d'origine est rejouee dans l'autre sens. L'historique reste complet — c'est ce
 * qui permet d'expliquer un solde des mois plus tard.
 *
 * Une transaction ne peut etre corrigee qu'UNE fois, et seule une transaction
 * postee peut l'etre.
 */
CREATE OR REPLACE FUNCTION public.wallet_correction(
  p_transaction_id  UUID,
  p_reason          TEXT,
  p_idempotency_key TEXT,
  p_created_by      UUID DEFAULT NULL
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_original public.ledger_transactions;
  v_entries  JSONB;
BEGIN
  IF p_reason IS NULL OR char_length(btrim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'Une correction exige un motif (5 caracteres minimum).';
  END IF;

  SELECT * INTO v_original FROM public.ledger_transactions WHERE id = p_transaction_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction a corriger introuvable.';
  END IF;
  IF v_original.status <> 'posted' THEN
    RAISE EXCEPTION 'Seule une transaction postee peut etre corrigee (etat : %).', v_original.status;
  END IF;

  IF EXISTS (SELECT 1 FROM public.ledger_transactions WHERE idempotency_key = p_idempotency_key) THEN
    RETURN (SELECT t FROM public.ledger_transactions t WHERE t.idempotency_key = p_idempotency_key);
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.ledger_transactions
     WHERE reverses_transaction_id = v_original.id AND tx_type = 'correction'
  ) THEN
    RAISE EXCEPTION 'Cette transaction a deja ete corrigee.';
  END IF;

  -- Ecritures inversees : debit devient credit, et inversement.
  SELECT jsonb_agg(
           jsonb_build_object(
             'account_id', e.account_id,
             'direction', CASE WHEN e.direction = 'debit' THEN 'credit' ELSE 'debit' END,
             'amount', e.amount
           )
         )
    INTO v_entries
    FROM public.ledger_entries e
   WHERE e.transaction_id = v_original.id;

  IF v_entries IS NULL OR jsonb_array_length(v_entries) < 2 THEN
    RAISE EXCEPTION 'Transaction d''origine illisible : correction impossible.';
  END IF;

  RETURN public.ledger_post(
    p_idempotency_key => p_idempotency_key,
    p_tx_type         => 'correction',
    p_amount          => v_original.amount,
    p_currency        => v_original.currency,
    p_memo            => 'Correction de ' || v_original.reference || ' — ' || btrim(p_reason),
    p_entries         => v_entries,
    p_order_id        => v_original.order_id,
    p_delivery_id     => v_original.delivery_id,
    p_withdrawal_id   => v_original.withdrawal_id,
    p_dispute_id      => v_original.dispute_id,
    p_reverses        => v_original.id,
    p_created_by      => p_created_by
  );
END;
$$;

-- =============================================================================
-- 18. AJUSTEMENT ADMIN (§11) : demande, SECOND approbateur, puis ecriture
-- =============================================================================

/**
 * Applique un ajustement DEJA approuve. Trois garanties :
 *   1. le motif est obligatoire (contrainte de table) ;
 *   2. l'approbateur ne peut pas etre le demandeur (contrainte + controle ici) ;
 *   3. l'ecriture au registre porte l'auteur REEL et la reference de la demande,
 *      de sorte qu'on peut toujours repondre a « qui a credite ce vendeur ? ».
 *
 * La contrepartie comptable est le compte `correction` du portefeuille plateforme :
 * un ajustement ne sort donc jamais de nulle part.
 */
CREATE OR REPLACE FUNCTION public.wallet_adjustment_apply(
  p_adjustment_id   UUID,
  p_approver_id     UUID,
  p_idempotency_key TEXT
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_adj      public.wallet_adjustments;
  v_platform public.wallets;
  v_acc_side UUID;
  v_acc_corr UUID;
  v_entries  JSONB;
BEGIN
  SELECT * INTO v_adj FROM public.wallet_adjustments WHERE id = p_adjustment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Demande d''ajustement introuvable.';
  END IF;
  IF v_adj.status = 'applied' THEN
    RETURN (SELECT t FROM public.ledger_transactions t WHERE t.id = v_adj.applied_transaction_id);
  END IF;
  IF v_adj.status <> 'pending_approval' AND v_adj.status <> 'approved' THEN
    RAISE EXCEPTION 'Cette demande n''est pas en etat d''etre appliquee (etat : %).', v_adj.status;
  END IF;
  IF p_approver_id IS NULL THEN
    RAISE EXCEPTION 'L''approbateur est obligatoire.';
  END IF;
  -- Regle des deux personnes : celui qui demande n'approuve jamais.
  IF p_approver_id = v_adj.requested_by THEN
    RAISE EXCEPTION 'Un ajustement doit etre approuve par une AUTRE personne que celle qui l''a demande.';
  END IF;

  v_platform := public.wallet_for_user(NULL, 'platform', v_adj.currency);
  v_acc_corr := public.wallet_account(v_platform.id, 'correction', v_adj.currency);
  v_acc_side := public.wallet_account(v_adj.wallet_id, v_adj.account_kind, v_adj.currency);

  IF v_adj.direction = 'credit' THEN
    v_entries := jsonb_build_array(
      jsonb_build_object('account_id', v_acc_corr, 'direction', 'debit',  'amount', v_adj.amount),
      jsonb_build_object('account_id', v_acc_side, 'direction', 'credit', 'amount', v_adj.amount)
    );
  ELSE
    v_entries := jsonb_build_array(
      jsonb_build_object('account_id', v_acc_side, 'direction', 'debit',  'amount', v_adj.amount),
      jsonb_build_object('account_id', v_acc_corr, 'direction', 'credit', 'amount', v_adj.amount)
    );
  END IF;

  UPDATE public.wallet_adjustments
     SET status = 'approved', approved_by = p_approver_id, approved_at = NOW()
   WHERE id = v_adj.id;

  RETURN public.ledger_post(
    p_idempotency_key => p_idempotency_key,
    p_tx_type         => 'adjustment',
    p_amount          => v_adj.amount,
    p_currency        => v_adj.currency,
    p_memo            => 'Ajustement ' || v_adj.reference || ' — ' || v_adj.reason,
    p_entries         => v_entries,
    p_created_by      => p_approver_id
  );
END;
$$;

-- =============================================================================
-- 19. SECURITE : on ne voit que SON portefeuille, on n'ecrit JAMAIS directement
-- =============================================================================
-- Regle d'autorisation par OBJET (§14) : connaitre un identifiant ne donne aucun
-- droit. Chaque lecture est filtree par la propriete REELLE du portefeuille.
-- Aucune policy d'INSERT/UPDATE/DELETE n'est creee pour les utilisateurs : tout
-- mouvement passe par les RPC SECURITY DEFINER ci-dessus. Un `INSERT` direct dans
-- `ledger_entries` depuis un navigateur echoue donc, meme avec un jeton admin.

/** Le portefeuille appartient-il a l'utilisateur connecte ? (contourne la RLS) */
CREATE OR REPLACE FUNCTION public.owns_wallet(p_wallet_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.wallets w
     WHERE w.id = p_wallet_id
       AND w.owner_id = auth.uid()
  );
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'wallets','wallet_accounts','ledger_transactions','ledger_entries',
    'wallet_holds','wallet_withdrawals','withdrawal_attempts',
    'payment_intents','payment_transactions','payment_webhooks',
    'wallet_disputes','wallet_adjustments',
    'provider_accounts','provider_balances','reconciliation_records',
    'risk_events','wallet_audit_log'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END;
$$;

-- Mon portefeuille (ou vue d'administration, en LECTURE seule).
DROP POLICY IF EXISTS "wallets_own_read" ON public.wallets;
CREATE POLICY "wallets_own_read" ON public.wallets
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "wallet_accounts_own_read" ON public.wallet_accounts;
CREATE POLICY "wallet_accounts_own_read" ON public.wallet_accounts
  FOR SELECT TO authenticated
  USING (public.owns_wallet(wallet_id) OR public.is_admin());

-- Le registre : je vois les transactions qui touchent MON portefeuille.
DROP POLICY IF EXISTS "ledger_transactions_own_read" ON public.ledger_transactions;
CREATE POLICY "ledger_transactions_own_read" ON public.ledger_transactions
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
        FROM public.ledger_entries e
        JOIN public.wallet_accounts a ON a.id = e.account_id
       WHERE e.transaction_id = ledger_transactions.id
         AND public.owns_wallet(a.wallet_id)
    )
  );

DROP POLICY IF EXISTS "ledger_entries_own_read" ON public.ledger_entries;
CREATE POLICY "ledger_entries_own_read" ON public.ledger_entries
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.wallet_accounts a
       WHERE a.id = ledger_entries.account_id
         AND public.owns_wallet(a.wallet_id)
    )
  );

DROP POLICY IF EXISTS "wallet_holds_own_read" ON public.wallet_holds;
CREATE POLICY "wallet_holds_own_read" ON public.wallet_holds
  FOR SELECT TO authenticated
  USING (public.owns_wallet(wallet_id) OR public.is_admin());

DROP POLICY IF EXISTS "wallet_withdrawals_own_read" ON public.wallet_withdrawals;
CREATE POLICY "wallet_withdrawals_own_read" ON public.wallet_withdrawals
  FOR SELECT TO authenticated
  USING (requested_by = auth.uid() OR public.owns_wallet(wallet_id) OR public.is_admin());

DROP POLICY IF EXISTS "withdrawal_attempts_read" ON public.withdrawal_attempts;
CREATE POLICY "withdrawal_attempts_read" ON public.withdrawal_attempts
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.wallet_withdrawals w
       WHERE w.id = withdrawal_attempts.withdrawal_id
         AND (w.requested_by = auth.uid() OR public.owns_wallet(w.wallet_id))
    )
  );

DROP POLICY IF EXISTS "payment_intents_own_read" ON public.payment_intents;
CREATE POLICY "payment_intents_own_read" ON public.payment_intents
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

-- Les donnees de partenaire restent INTERNES : aucun acheteur n'en a besoin.
DROP POLICY IF EXISTS "payment_transactions_admin_read" ON public.payment_transactions;
CREATE POLICY "payment_transactions_admin_read" ON public.payment_transactions
  FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "payment_webhooks_admin_read" ON public.payment_webhooks;
CREATE POLICY "payment_webhooks_admin_read" ON public.payment_webhooks
  FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "wallet_disputes_read" ON public.wallet_disputes;
CREATE POLICY "wallet_disputes_read" ON public.wallet_disputes
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR customer_id = auth.uid()
    OR (wallet_id IS NOT NULL AND public.owns_wallet(wallet_id))
  );

DROP POLICY IF EXISTS "wallet_adjustments_admin_read" ON public.wallet_adjustments;
CREATE POLICY "wallet_adjustments_admin_read" ON public.wallet_adjustments
  FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "provider_accounts_admin_read" ON public.provider_accounts;
CREATE POLICY "provider_accounts_admin_read" ON public.provider_accounts
  FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "provider_balances_admin_read" ON public.provider_balances;
CREATE POLICY "provider_balances_admin_read" ON public.provider_balances
  FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "reconciliation_admin_read" ON public.reconciliation_records;
CREATE POLICY "reconciliation_admin_read" ON public.reconciliation_records
  FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "risk_events_admin_read" ON public.risk_events;
CREATE POLICY "risk_events_admin_read" ON public.risk_events
  FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "wallet_audit_admin_read" ON public.wallet_audit_log;
CREATE POLICY "wallet_audit_admin_read" ON public.wallet_audit_log
  FOR SELECT TO authenticated USING (public.is_admin());

-- ─── 20. Droits d'execution ─────────────────────────────────────────────────
-- LECTURE : ouverte aux comptes connectes (la RLS filtre ligne par ligne).
GRANT SELECT ON public.wallets, public.wallet_accounts, public.ledger_transactions,
                public.ledger_entries, public.wallet_holds, public.wallet_withdrawals,
                public.withdrawal_attempts, public.payment_intents, public.wallet_disputes,
                public.payment_transactions, public.payment_webhooks, public.wallet_adjustments,
                public.provider_accounts, public.provider_balances, public.reconciliation_records,
                public.risk_events, public.wallet_audit_log
  TO authenticated;

-- SOLDES : l'utilisateur peut les lire (la fonction est filtree par la RLS du
-- code appelant pour les tables, mais elle ne divulgue qu'un resultat de somme).
GRANT EXECUTE ON FUNCTION public.wallet_balances(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.wallet_summary(UUID)  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.wallet_for_user(UUID, TEXT, TEXT) TO service_role;

-- MOUVEMENTS D'ARGENT : SERVEUR UNIQUEMENT. Un navigateur ne doit jamais pouvoir
-- poster une ecriture, MEME avec un jeton d'administrateur : ces fonctions ne sont
-- joignables qu'avec la cle de service (routes /api/wallet/*).
GRANT EXECUTE ON FUNCTION public.ledger_post(TEXT, TEXT, NUMERIC, TEXT, TEXT, JSONB, UUID, UUID, UUID, UUID, UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_account_balance(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_deposit_topup(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_charge_order(UUID, UUID, UUID, NUMERIC, NUMERIC, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_release_sale(UUID, NUMERIC, TEXT, UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_withdrawal_reserve(UUID, NUMERIC, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_withdrawal_settle(UUID, UUID, NUMERIC, BOOLEAN, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_dispute_open(UUID, NUMERIC, TEXT, TEXT, UUID, UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_dispute_resolve(UUID, NUMERIC, NUMERIC, TEXT, TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_correction(UUID, TEXT, TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_adjustment_apply(UUID, UUID, TEXT) TO service_role;

-- ─── 21. Controles (relecture seule) ───────────────────────────────────────
-- (a) Le registre est-il equilibre ? DOIT toujours renvoyer ZERO ligne.
--   SELECT COUNT(*) FROM (
--     SELECT t.id
--       FROM public.ledger_transactions t
--       JOIN public.ledger_entries e ON e.transaction_id = t.id
--      GROUP BY t.id
--     HAVING SUM(CASE WHEN e.direction = 'credit' THEN e.amount ELSE -e.amount END) <> 0
--   ) x;
--
-- (b) Portefeuilles non vides :
--   SELECT w.id, w.wallet_type, s.available, s.pending, s.on_hold, s.in_dispute, s.total
--     FROM public.wallets w, public.wallet_summary(w.id) s WHERE s.total <> 0;
--
-- (c) D'ou vient le solde d'un vendeur ? (toute la vie du compte)
--   SELECT t.reference, t.tx_type, t.amount, t.created_at, t.memo
--     FROM public.ledger_transactions t
--     JOIN public.ledger_entries e  ON e.transaction_id = t.id
--     JOIN public.wallet_accounts a ON a.id = e.account_id
--     JOIN public.wallets w         ON w.id = a.wallet_id
--    WHERE w.owner_id = '<uuid du vendeur>'
--    ORDER BY t.created_at;
--
-- (d) Qui a credite ce vendeur ? (toujours repondable, §11)
--   SELECT a.reference, a.amount, a.reason, a.requested_by, a.approved_by, a.approved_at
--     FROM public.wallet_adjustments a WHERE a.status = 'applied';
