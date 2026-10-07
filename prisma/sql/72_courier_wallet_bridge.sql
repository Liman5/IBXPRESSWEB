-- =============================================================================
-- 72 – PONT entre les gains de livraison et le PORTEFEUILLE LIVREUR
-- A executer apres 71_wallet_transfer.sql
--
-- LA REGLE (une seule sortie d'argent, un seul solde)
--   * `delivery_payouts` (migration 20) reste le registre OPERATIONNEL de la
--     remuneration : eligible, en attente du delai de securite, disponible,
--     retenue, versee ;
--   * le PORTEFEUILLE LIVREUR (`wallets.wallet_type = 'courier'`) devient la
--     source du SOLDE : c'est lui qui dit ce que le livreur peut RETIRER ;
--   * les deux sont reliees par des DECLENCHEURS : la base ecrit le registre
--     elle-meme, aucune application ne peut oublier l'etape ni la doubler.
--
--   livraison effective   →  courier.pending   (delivery_payouts: pending)
--   delai ecoule (release) →  courier.available (delivery_payouts: available)
--   retenue administrative →  courier.hold      (delivery_payouts: withheld)
--   retrait paye           →  sortie du disponible + payouts marques 'paid'
--
-- L'argent vient du portefeuille « platform » (les fonds encaisses) : le registre
-- reste equilibre a chaque etape (debit + credit de meme montant).
-- =============================================================================

-- ─── 1. Quel COMPTE se cache derriere un profil livreur ──────────────────────
-- `delivery_payouts.driver_id` est un PROFIL LIVREUR (`delivery_drivers.id`),
-- alors que `wallets.owner_id` est un COMPTE (`profiles.id`) : on traduit.
CREATE OR REPLACE FUNCTION public.courier_wallet_owner(p_driver_id UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT d.user_id FROM public.delivery_drivers d WHERE d.id = p_driver_id;
$$;

COMMENT ON FUNCTION public.courier_wallet_owner(UUID) IS
  'Compte (profiles.id) proprietaire du portefeuille livreur d''un profil livreur.';

-- ─── 2. La remuneration d'une course entre dans le portefeuille ──────────────
/**
 * Ecrase-t-on un gain deja compte ? Non : l'idempotence est portee par
 * `COUR-<delivery_id>`, donc un declencheur rejoue ne credite jamais deux fois.
 */
CREATE OR REPLACE FUNCTION public.wallet_credit_courier_earning(
  p_driver_id   UUID,
  p_delivery_id UUID,
  p_amount      NUMERIC,
  p_currency    TEXT DEFAULT 'XOF'
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user       UUID;
  v_wallet     public.wallets;
  v_pending    UUID;
  v_platform   public.wallets;
  v_platform_a UUID;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Montant de remuneration invalide.';
  END IF;

  v_user := public.courier_wallet_owner(p_driver_id);
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Livreur inconnu : aucune remuneration ne peut etre creditee.';
  END IF;

  v_wallet     := public.wallet_for_user(v_user, 'courier', p_currency);
  v_pending    := public.wallet_account(v_wallet.id, 'pending', p_currency);
  v_platform   := public.wallet_for_user(NULL, 'platform', p_currency);
  v_platform_a := public.wallet_account(v_platform.id, 'available', p_currency);

  /**
   * Les fonds quittent le portefeuille plateforme (l'argent encaisse de la
   * commande) et entrent EN ATTENTE chez le livreur : il n'est pas encore
   * retirable, c'est le delai de securite (litiges) qui le liberera.
   */
  RETURN public.ledger_post(
    p_idempotency_key => 'COUR-' || p_delivery_id::TEXT,
    p_tx_type         => 'courier_earning',
    p_amount          => p_amount,
    p_currency        => p_currency,
    p_memo            => 'Remuneration de livraison (en attente du delai de securite)',
    p_entries         => jsonb_build_array(
                           jsonb_build_object('account_id', v_platform_a, 'direction', 'debit',  'amount', p_amount),
                           jsonb_build_object('account_id', v_pending,    'direction', 'credit', 'amount', p_amount)
                         ),
    p_delivery_id     => p_delivery_id,
    p_created_by      => v_user
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.wallet_credit_courier_earning(UUID, UUID, NUMERIC, TEXT) TO service_role;

-- ─── 3. Le delai de securite ecoule : le gain devient retirable ──────────────
CREATE OR REPLACE FUNCTION public.wallet_release_courier_earning(
  p_driver_id   UUID,
  p_delivery_id UUID,
  p_currency    TEXT DEFAULT 'XOF'
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user    UUID;
  v_wallet  public.wallets;
  v_pending UUID;
  v_avail   UUID;
  v_amount  NUMERIC;
BEGIN
  v_user := public.courier_wallet_owner(p_driver_id);
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Livreur inconnu : aucune remuneration ne peut etre liberee.';
  END IF;

  v_wallet  := public.wallet_for_user(v_user, 'courier', p_currency);
  v_pending := public.wallet_account(v_wallet.id, 'pending', p_currency);
  v_avail   := public.wallet_account(v_wallet.id, 'available', p_currency);

  -- Montant a liberer = ce qui a ete credite pour CETTE course.
  SELECT t.amount INTO v_amount
    FROM public.ledger_transactions t
   WHERE t.idempotency_key = 'COUR-' || p_delivery_id::TEXT;

  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'Aucune remuneration enregistree pour cette course.';
  END IF;

  RETURN public.ledger_post(
    p_idempotency_key => 'COURR-' || p_delivery_id::TEXT,
    p_tx_type         => 'courier_earning',
    p_amount          => v_amount,
    p_currency        => p_currency,
    p_memo            => 'Remuneration de livraison disponible (retirable)',
    p_entries         => jsonb_build_array(
                           jsonb_build_object('account_id', v_pending, 'direction', 'debit',  'amount', v_amount),
                           jsonb_build_object('account_id', v_avail,   'direction', 'credit', 'amount', v_amount)
                         ),
    p_delivery_id     => p_delivery_id,
    p_created_by      => v_user
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.wallet_release_courier_earning(UUID, UUID, TEXT) TO service_role;

-- ─── 4. Retenue administrative : le gain est gele, jamais confisque ──────────
CREATE OR REPLACE FUNCTION public.wallet_hold_courier_earning(
  p_driver_id   UUID,
  p_delivery_id UUID,
  p_currency    TEXT DEFAULT 'XOF'
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user    UUID;
  v_wallet  public.wallets;
  v_from    UUID;
  v_avail   UUID;
  v_pending UUID;
  v_hold    UUID;
  v_amount  NUMERIC;
  v_entries JSONB;
BEGIN
  v_user := public.courier_wallet_owner(p_driver_id);
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Livreur inconnu : aucune remuneration ne peut etre gelee.';
  END IF;

  v_wallet  := public.wallet_for_user(v_user, 'courier', p_currency);
  v_avail   := public.wallet_account(v_wallet.id, 'available', p_currency);
  v_pending := public.wallet_account(v_wallet.id, 'pending', p_currency);
  v_hold    := public.wallet_account(v_wallet.id, 'hold', p_currency);

  SELECT t.amount INTO v_amount
    FROM public.ledger_transactions t
   WHERE t.idempotency_key = 'COUR-' || p_delivery_id::TEXT;

  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'Aucune remuneration enregistree pour cette course.';
  END IF;

  /**
   * Le gain est deja libere dans la plupart des cas de retenue : on le deplace
   * depuis le compte ou il se trouve REELLEMENT, jamais depuis un compte vide
   * (sinon le solde deviendrait negatif).
   */
  v_from := CASE
              WHEN public.wallet_account_balance(v_avail) >= v_amount THEN v_avail
              ELSE v_pending
            END;

  v_entries := jsonb_build_array(
                 jsonb_build_object('account_id', v_from, 'direction', 'debit',  'amount', v_amount),
                 jsonb_build_object('account_id', v_hold, 'direction', 'credit', 'amount', v_amount)
               );

  RETURN public.ledger_post(
    p_idempotency_key => 'COURH-' || p_delivery_id::TEXT,
    p_tx_type         => 'courier_earning',
    p_amount          => v_amount,
    p_currency        => p_currency,
    p_memo            => 'Remuneration de livraison gelee (retenue administrative)',
    p_entries         => v_entries,
    p_delivery_id     => p_delivery_id,
    p_created_by      => v_user
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.wallet_hold_courier_earning(UUID, UUID, TEXT) TO service_role;

-- ─── 5. Les DECLENCHEURS : la base tient le portefeuille a jour toute seule ──
/**
 * `delivery_payouts` est ecrit par le circuit de livraison (migration 20) ; ce
 * declencheur reporte chaque changement d'etat dans le portefeuille livreur.
 *
 * ROBUSTESSE : si le registre n'est pas encore installe (migrations 65/71 non
 * executees), on N'EMPECHE PAS la livraison : on emet un avertissement et l'etat
 * `delivery_payouts` reste juste. Un portefeuille absent ne doit jamais bloquer
 * une course.
 */
CREATE OR REPLACE FUNCTION public.delivery_payout_bridge_to_wallet()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    IF NEW.amount IS NULL OR NEW.amount <= 0 THEN
      RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
      PERFORM public.wallet_credit_courier_earning(NEW.driver_id, NEW.delivery_id, NEW.amount, NEW.currency);
    ELSE
      -- Le gain peut devenir retirable, ou etre gele par une retenue motivee.
      IF NEW.status = 'available' AND OLD.status IS DISTINCT FROM 'available' THEN
        PERFORM public.wallet_credit_courier_earning(NEW.driver_id, NEW.delivery_id, NEW.amount, NEW.currency);
        PERFORM public.wallet_release_courier_earning(NEW.driver_id, NEW.delivery_id, NEW.currency);
      ELSIF NEW.status = 'withheld' AND OLD.status IS DISTINCT FROM 'withheld' THEN
        PERFORM public.wallet_credit_courier_earning(NEW.driver_id, NEW.delivery_id, NEW.amount, NEW.currency);
        PERFORM public.wallet_hold_courier_earning(NEW.driver_id, NEW.delivery_id, NEW.currency);
      END IF;
    END IF;
  EXCEPTION
    WHEN undefined_function OR undefined_table OR undefined_column THEN
      RAISE WARNING 'Portefeuille livreur indisponible (migration 65/72 non executee) : remuneration non reportee pour la course %.', NEW.delivery_id;
  END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payout_bridge_insert ON public.delivery_payouts;
CREATE TRIGGER trg_payout_bridge_insert
  AFTER INSERT ON public.delivery_payouts
  FOR EACH ROW EXECUTE FUNCTION public.delivery_payout_bridge_to_wallet();

DROP TRIGGER IF EXISTS trg_payout_bridge_update ON public.delivery_payouts;
CREATE TRIGGER trg_payout_bridge_update
  AFTER UPDATE ON public.delivery_payouts
  FOR EACH ROW EXECUTE FUNCTION public.delivery_payout_bridge_to_wallet();

-- ─── 6. Un retrait paye CLOT les remunerations correspondantes ───────────────
/**
 * UNE SEULE PORTE DE SORTIE : l'argent du livreur sort par son portefeuille, pas
 * par un versement manuel parallele. Quand un retrait est paye, on marque les
 * remunerations disponibles comme versees (reference du retrait) : l'historique
 * des courses reste lisible, et AUCUN versement ne peut etre fait deux fois.
 */
CREATE OR REPLACE FUNCTION public.wallet_mark_courier_payouts_paid(
  p_wallet_id UUID,
  p_amount    NUMERIC,
  p_reference TEXT
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wallet   public.wallets;
  v_driver   UUID;
  v_remaining NUMERIC := COALESCE(p_amount, 0);
  v_row      RECORD;
  v_take     NUMERIC;
  v_count    INTEGER := 0;
BEGIN
  SELECT * INTO v_wallet FROM public.wallets WHERE id = p_wallet_id;
  IF v_wallet.id IS NULL OR v_wallet.wallet_type <> 'courier' THEN
    RETURN 0;
  END IF;

  SELECT d.id INTO v_driver FROM public.delivery_drivers d WHERE d.user_id = v_wallet.owner_id;
  IF v_driver IS NULL THEN
    RETURN 0;
  END IF;

  FOR v_row IN
    SELECT id, amount
      FROM public.delivery_payouts
     WHERE driver_id = v_driver
       AND status = 'available'
     ORDER BY COALESCE(available_at, created_at) ASC, created_at ASC
  LOOP
    EXIT WHEN v_remaining <= 0;

    v_take := LEAST(v_remaining, v_row.amount);

    -- On ne solde une ligne que si le retrait couvre INTEGRALEMENT la course :
    -- sinon on laisserait une remuneration a moitie versee, impossible a relire.
    CONTINUE WHEN v_take < v_row.amount;

    UPDATE public.delivery_payouts
       SET status            = 'paid',
           paid_at          = NOW(),
           payment_provider = 'wallet',
           payment_reference = p_reference,
           notes            = COALESCE(notes || ' | ', '') || 'Regle par retrait du portefeuille livreur'
     WHERE id = v_row.id;

    v_remaining := v_remaining - v_take;
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.wallet_mark_courier_payouts_paid(UUID, NUMERIC, TEXT) TO service_role;

-- =============================================================================
-- Controle (relecture seule) :
--   SELECT proname FROM pg_proc
--    WHERE proname IN ('courier_wallet_owner','wallet_credit_courier_earning',
--                      'wallet_release_courier_earning','wallet_hold_courier_earning',
--                      'wallet_mark_courier_payouts_paid');
--   SELECT tgname, tgrelid::regclass FROM pg_trigger
--    WHERE tgname LIKE 'trg_payout_bridge%';
-- =============================================================================
