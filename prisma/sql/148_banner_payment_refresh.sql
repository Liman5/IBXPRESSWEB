BEGIN;

CREATE OR REPLACE FUNCTION public.finalize_banner_wallet_payment(
  p_campaign_id uuid, p_payer_id uuid, p_wallet_type text, p_auto_approve boolean
)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  campaign public.banner_campaigns;
  transaction_row public.ledger_transactions;
  placement public.banner_placements;
  capacity_rule text;
  studio_decision text;
  newly_charged boolean := false;
BEGIN
  SELECT * INTO campaign FROM public.banner_campaigns WHERE id = p_campaign_id FOR UPDATE;
  IF campaign.id IS NULL OR campaign.payer_id IS DISTINCT FROM p_payer_id THEN
    RAISE EXCEPTION 'Campagne introuvable';
  END IF;
  studio_decision := campaign.studio_review->>'decision';
  IF campaign.status NOT IN ('draft', 'paid', 'pending_payment')
     AND NOT (campaign.status = 'pending_review' AND campaign.wallet_transaction_id IS NOT NULL
       AND coalesce(studio_decision, '') IN ('approved', 'human_approved')) THEN
    RETURN false;
  END IF;
  IF (campaign.studio_review IS NOT NULL OR campaign.status = 'draft')
     AND coalesce(studio_decision, '') NOT IN ('approved', 'human_approved') THEN
    RAISE EXCEPTION 'La validation du visuel est requise';
  END IF;
  SELECT * INTO placement FROM public.banner_placements WHERE code = campaign.placement_code FOR UPDATE;
  IF placement.code IS NULL OR NOT placement.is_active THEN
    RAISE EXCEPTION 'Emplacement indisponible';
  END IF;
  SELECT coalesce(placement.capacity_mode, settings.capacity_mode, 'queue') INTO capacity_rule
    FROM public.banner_settings settings LIMIT 1;
  IF campaign.wallet_transaction_id IS NULL AND campaign.status = 'pending_payment'
     AND (capacity_rule = 'refuse' OR NOT placement.allow_future_booking)
     AND (SELECT count(*) FROM public.banner_campaigns other
       WHERE other.placement_code = placement.code AND other.id <> campaign.id
       AND other.status IN ('active', 'scheduled') AND other.ends_at > now()) >= placement.capacity THEN
    RAISE EXCEPTION 'Emplacement indisponible';
  END IF;

  IF campaign.wallet_transaction_id IS NOT NULL THEN
    SELECT * INTO transaction_row FROM public.ledger_transactions WHERE id = campaign.wallet_transaction_id FOR UPDATE;
  ELSIF campaign.status = 'pending_payment' THEN
    IF p_wallet_type = 'publish_only' THEN
      RAISE EXCEPTION 'Paiement à vérifier';
    END IF;
    -- Un débit orphelin doit être rapproché manuellement, jamais suivi d'un second.
    IF EXISTS(SELECT 1 FROM ledger_transactions WHERE banner_campaign_id=campaign.id
      OR idempotency_key=coalesce(nullif(campaign.idempotency_key,''),'BANNER-'||campaign.id::text)) THEN
      RAISE EXCEPTION 'Paiement à vérifier';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('chat-invoice-wallet:' || p_payer_id::text,0));
    -- Reprend la même clé que les anciens clients et conserve le même ledger.
    SELECT * INTO transaction_row FROM public.wallet_charge_banner_campaign(
      campaign.id, p_payer_id, coalesce(nullif(campaign.idempotency_key, ''), 'BANNER-' || campaign.id::text),
      p_wallet_type
    );
    -- La fonction 83 renvoie le composite antérieur au rattachement de la campagne.
    SELECT * INTO transaction_row FROM public.ledger_transactions t
      WHERE t.id = transaction_row.id FOR UPDATE;
    newly_charged := transaction_row.id IS NOT NULL;
    IF newly_charged THEN
      UPDATE public.banner_campaigns SET wallet_transaction_id=transaction_row.id
        WHERE id=campaign.id AND wallet_transaction_id IS NULL;
    END IF;
  ELSIF campaign.price <> 0 OR campaign.status <> 'paid' THEN
    RAISE EXCEPTION 'Le paiement de cette campagne nécessite une vérification';
  END IF;

  IF campaign.price > 0 AND (
      transaction_row.id IS NULL OR transaction_row.status <> 'posted'
      OR transaction_row.tx_type <> 'banner_campaign'
      OR transaction_row.banner_campaign_id IS DISTINCT FROM campaign.id
      OR transaction_row.created_by IS DISTINCT FROM campaign.payer_id
      OR transaction_row.amount IS DISTINCT FROM campaign.price
      OR transaction_row.currency IS DISTINCT FROM campaign.currency
      OR EXISTS (SELECT 1 FROM public.ledger_transactions t
        WHERE t.reverses_transaction_id = transaction_row.id AND t.status = 'posted')
  ) THEN
    RAISE EXCEPTION 'Le règlement ne correspond pas à cette campagne';
  END IF;

  IF campaign.starts_at < now() THEN
    UPDATE public.banner_campaigns SET starts_at=now(),ends_at=now()+make_interval(days=>campaign.days) WHERE id=campaign.id;
  END IF;
  IF studio_decision IN ('approved', 'human_approved') OR coalesce(p_auto_approve, false) THEN
    UPDATE public.banner_campaigns SET status = 'scheduled' WHERE id = campaign.id;
  ELSE
    UPDATE public.banner_campaigns SET status = 'pending_review' WHERE id = campaign.id;
  END IF;
  RETURN newly_charged;
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_banner_wallet_payment(uuid,uuid,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_banner_wallet_payment(uuid,uuid,text,boolean) TO service_role;

-- Appel réservé au service après décision administrative explicite.
CREATE OR REPLACE FUNCTION public.refund_banner_payment(p_campaign uuid,p_actor uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path=public AS $$
DECLARE
 c banner_campaigns;
 tx ledger_transactions;
 reversal ledger_transactions;
 lines jsonb;
BEGIN
 SELECT * INTO STRICT c FROM banner_campaigns WHERE id=p_campaign FOR UPDATE;
 SELECT * INTO STRICT tx FROM ledger_transactions WHERE id=c.wallet_transaction_id FOR UPDATE;
 IF p_actor IS NULL OR tx.banner_campaign_id IS DISTINCT FROM c.id OR tx.created_by IS DISTINCT FROM c.payer_id
   OR tx.tx_type <> 'banner_campaign' OR tx.currency<>c.currency OR tx.amount<>c.price THEN
   RAISE EXCEPTION 'Paiement non vérifié';
 END IF;
 SELECT * INTO reversal FROM ledger_transactions WHERE reverses_transaction_id=tx.id AND status='posted';
 IF FOUND THEN RETURN reversal.id; END IF;
 IF tx.status<>'posted' OR c.status NOT IN ('rejected','cancelled') THEN RAISE EXCEPTION 'Remboursement non autorisé'; END IF;
 SELECT jsonb_agg(jsonb_build_object('account_id',account_id,'amount',amount,
 'direction',case when direction='credit' then 'debit' else 'credit' end)) INTO lines
 FROM ledger_entries WHERE transaction_id=tx.id;
 reversal:=ledger_post('BANNER-REFUND-'||tx.id,'refund',tx.amount,tx.currency,'Remboursement campagne '||c.id,lines,p_reverses=>tx.id,p_created_by=>p_actor);
 IF reversal.reverses_transaction_id IS DISTINCT FROM tx.id THEN RAISE EXCEPTION 'Référence invalide'; END IF;
 UPDATE ledger_transactions SET status='reversed' WHERE id=tx.id;
 UPDATE marketplace_banners SET is_active=false WHERE banner_campaign_id=c.id;
 RETURN reversal.id;
END;
$$;
REVOKE ALL ON FUNCTION public.refund_banner_payment(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.refund_banner_payment(uuid,uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.wallet_charge_banner_campaign(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wallet_charge_banner_campaign(uuid,uuid,text,text) TO service_role;
COMMIT;
