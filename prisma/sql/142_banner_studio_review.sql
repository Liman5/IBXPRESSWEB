ALTER TABLE public.banner_settings ADD COLUMN IF NOT EXISTS studio_templates JSONB NOT NULL DEFAULT '{}'::jsonb;


-- Apply after the sponsored-banner schema. Existing campaigns retain their flow.
ALTER TABLE public.banner_campaigns
  ADD COLUMN IF NOT EXISTS studio_review JSONB;
CREATE INDEX IF NOT EXISTS banner_studio_review_payer_idx
  ON public.banner_campaigns (payer_id, created_at DESC) WHERE studio_review IS NOT NULL;
CREATE INDEX IF NOT EXISTS banner_studio_review_fingerprint_idx
  ON public.banner_campaigns (payer_id, ((studio_review->>'fingerprint')))
  WHERE studio_review IS NOT NULL;

-- Protect the ledger even when a legacy client calls the payment endpoint.
CREATE OR REPLACE FUNCTION public.require_banner_studio_clearance() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.studio_review IS NOT NULL
     AND NEW.wallet_transaction_id IS DISTINCT FROM OLD.wallet_transaction_id
     AND NEW.wallet_transaction_id IS NOT NULL
     AND COALESCE(OLD.studio_review->>'decision','') <> ALL(ARRAY['approved','human_approved']) THEN
    RAISE EXCEPTION 'La validation du studio est requise avant paiement';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS banner_studio_clearance ON public.banner_campaigns;
CREATE TRIGGER banner_studio_clearance BEFORE UPDATE OF wallet_transaction_id ON public.banner_campaigns
FOR EACH ROW EXECUTE FUNCTION public.require_banner_studio_clearance();

-- The first activation owns the delivery window. A resume keeps that window.
CREATE OR REPLACE FUNCTION public.start_banner_studio_window() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.studio_review IS NOT NULL AND OLD.status <> 'active' AND NEW.status = 'active'
     AND NOT (NEW.studio_review ? 'firstActivation') THEN
    NEW.starts_at := clock_timestamp();
    NEW.ends_at := NEW.starts_at + make_interval(days => NEW.days);
    NEW.studio_review := NEW.studio_review || jsonb_build_object('firstActivation', NEW.starts_at);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS banner_studio_first_activation ON public.banner_campaigns;
CREATE TRIGGER banner_studio_first_activation BEFORE UPDATE OF status ON public.banner_campaigns
FOR EACH ROW EXECUTE FUNCTION public.start_banner_studio_window();
