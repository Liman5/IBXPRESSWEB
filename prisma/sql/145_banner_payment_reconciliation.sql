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
    SELECT * INTO transaction_row FROM public.ledger_transactions WHERE id = campaign.wallet_transaction_id;
  ELSIF campaign.status = 'pending_payment' THEN
    -- Reprend la même clé que les anciens clients et conserve le même ledger.
    SELECT * INTO transaction_row FROM public.wallet_charge_banner_campaign(
      campaign.id, p_payer_id, coalesce(nullif(campaign.idempotency_key, ''), 'BANNER-' || campaign.id::text),
      p_wallet_type
    );
    newly_charged := transaction_row.id IS NOT NULL;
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

COMMIT;
