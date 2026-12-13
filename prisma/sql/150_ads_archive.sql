-- Conservation des campagnes et des pièces comptables.
ALTER TABLE public.banner_campaigns ADD COLUMN IF NOT EXISTS archived_at timestamptz;

-- Refuser une confirmation fondée sur une ancienne version du devis.
CREATE OR REPLACE FUNCTION public.confirm_banner_quote(p_campaign_id uuid,p_payer_id uuid,p_wallet_type text,p_auto_approve boolean,p_revision timestamptz)
RETURNS boolean LANGUAGE plpgsql SET search_path=public AS $$
DECLARE c banner_campaigns;
BEGIN
 SELECT * INTO STRICT c FROM banner_campaigns WHERE id=p_campaign_id AND payer_id=p_payer_id FOR UPDATE;
 IF c.updated_at IS DISTINCT FROM p_revision OR c.status <> 'pending_payment' OR c.wallet_transaction_id IS NOT NULL THEN
   RAISE EXCEPTION 'Devis expiré';
 END IF;
 RETURN public.finalize_banner_wallet_payment(c.id,p_payer_id,p_wallet_type,p_auto_approve);
END;
$$;
REVOKE ALL ON FUNCTION public.confirm_banner_quote(uuid,uuid,text,boolean,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_banner_quote(uuid,uuid,text,boolean,timestamptz) TO service_role;
