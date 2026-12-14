-- Après 87, 142, 145, 148, 150. Aucune modification de tarif des campagnes payées.
begin;
create table if not exists public.ads_rotation_state(id integer primary key check(id=1),last_success timestamptz not null);
alter table public.ads_rotation_state enable row level security;
revoke all on public.ads_rotation_state from public,anon,authenticated;
grant select on public.ads_rotation_state to service_role;
alter table public.banner_settings add column if not exists studio_policy jsonb not null default '{}';
alter table public.banner_campaigns add column if not exists first_served_at timestamptz;
alter table public.banner_campaigns add column if not exists refund_tx uuid references public.ledger_transactions(id);
-- Ne pas déduire une absence de diffusion d'un historique incomplet.
alter table public.banner_campaigns add column if not exists booked_at timestamptz;
create index if not exists banner_window_idx on public.banner_campaigns(placement_code,starts_at,ends_at) where status in ('active','paid','scheduled','pending_review','paused');

create or replace function public.banner_window_free(code_in text,except_id uuid,a timestamptz,b timestamptz,cap integer)
returns boolean language sql stable set search_path=public as $ibx$
 with reserved as (
 select starts_at, ends_at from banner_campaigns where placement_code=code_in and id<>except_id
 and status in ('active','paid','scheduled','pending_review','paused') and starts_at<b and ends_at>a
 ), points as (select a as t union select starts_at from reserved where starts_at>a)
 select b>a and cap>0 and not exists(select from points p where (select count(*) from reserved r where r.starts_at<=p.t and r.ends_at>p.t)>=cap)
$ibx$;

create or replace function public.protect_banner_placement() returns trigger language plpgsql set search_path=public as $ibx$
begin
 if (new.width<>old.width or new.height<>old.height or new.capacity<old.capacity or not new.is_active or new.code<>old.code)
 and exists(select from banner_campaigns where placement_code=old.code and status in ('active','scheduled','paid','pending_review','paused') and (wallet_transaction_id is not null or price=0))
 then raise exception 'Des réservations protégées utilisent cet emplacement';end if;
 return new;
end $ibx$;
drop trigger if exists protect_banner_placement on public.banner_placements;
create trigger protect_banner_placement before update on public.banner_placements for each row execute function public.protect_banner_placement();

create or replace function public.cancel_banner_reservation(cid uuid,actor uuid) returns uuid language plpgsql set search_path=public as $ibx$
declare c banner_campaigns; reversal uuid;
begin
 select * into strict c from banner_campaigns where id=cid and payer_id=actor and kind='seller' for update;
 if c.refund_tx is not null then return c.refund_tx; end if;
 if c.booked_at is null or c.first_served_at is not null or c.status<>'scheduled' or c.wallet_transaction_id is null or c.price<=0 then raise exception 'Réservation non remboursable';end if;
 update banner_campaigns set status='cancelled',queue_position=null where id=cid;
 reversal:=refund_banner_payment(cid,actor);
 if reversal is null then raise exception 'Remboursement non confirmé'; end if;
 update banner_campaigns set refund_tx=reversal where id=cid;
 return reversal;
end $ibx$;
revoke all on function public.cancel_banner_reservation(uuid,uuid),public.banner_window_free(text,uuid,timestamptz,timestamptz,integer) from public,anon,authenticated;
grant execute on function public.cancel_banner_reservation(uuid,uuid),public.banner_window_free(text,uuid,timestamptz,timestamptz,integer) to service_role;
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
  policy public.banner_settings; slot_start timestamptz;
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
  SELECT * INTO STRICT policy FROM banner_settings WHERE id=1 FOR SHARE;
  IF campaign.wallet_transaction_id IS NULL AND campaign.status='pending_payment' THEN
    IF campaign.kind='seller' AND (
      coalesce(studio_decision,'') NOT IN ('approved','human_approved')
      OR (campaign.studio_review->>'formatWidth')::int IS DISTINCT FROM placement.width
      OR (campaign.studio_review->>'formatHeight')::int IS DISTINCT FROM placement.height
      OR campaign.price IS DISTINCT FROM round(coalesce(placement.price_24h,policy.base_price_24h)*campaign.days,2)
      OR campaign.days NOT BETWEEN coalesce((policy.studio_policy->>'minDays')::int,1) AND policy.max_days
      OR campaign.starts_at>now()+make_interval(days=>coalesce((policy.studio_policy->>'futureDays')::int,90))
      OR (campaign.starts_at>now() AND NOT (placement.allow_future_booking AND policy.allow_future_booking))
      OR NOT EXISTS(select from seller_profiles where id=campaign.seller_id and user_id=p_payer_id and application_status='approved' and not coalesce(is_banned,false))
      OR NOT ((campaign.objective='product' AND EXISTS(select from products where id=campaign.product_id and seller_id=campaign.seller_id and is_active and price=(campaign.studio_review->>'catalogPrice')::numeric))
       OR (campaign.objective='shop' AND campaign.shop_id IS NOT DISTINCT FROM campaign.seller_id))
    ) THEN raise exception 'Devis expiré. Actualisez le visuel et sa destination.'; END IF;
    slot_start:=greatest(now(),campaign.starts_at);
    IF NOT banner_window_free(placement.code,campaign.id,slot_start,slot_start+make_interval(days=>campaign.days),placement.capacity) THEN
      RAISE EXCEPTION 'Emplacement indisponible pour cette durée';
    END IF;
    UPDATE banner_campaigns SET booked_at=now(),starts_at=slot_start,ends_at=slot_start+make_interval(days=>campaign.days) WHERE id=campaign.id;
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

CREATE OR REPLACE FUNCTION public.banner_campaigns_tick()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expired   INTEGER := 0;
  v_activated INTEGER := 0;
  v_placement RECORD;
  v_campaign  RECORD;
  v_active    INTEGER;
  v_room      INTEGER;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('banner-tick',0));
  -- (1) Expiration automatique.
  UPDATE public.banner_campaigns
     SET status = 'expired', queue_position = NULL
   WHERE status = 'active' AND ends_at <= NOW();
  GET DIAGNOSTICS v_expired = ROW_COUNT;

  -- (2) Rangs de file d'attente (1 = prochaine servie) par emplacement.
  WITH ranked AS (
    SELECT id,
           ROW_NUMBER() OVER (
             PARTITION BY placement_code
             ORDER BY starts_at ASC, created_at ASC
           ) AS rn
      FROM public.banner_campaigns
     WHERE status = 'scheduled'
  )
  UPDATE public.banner_campaigns c
     SET queue_position = r.rn
    FROM ranked r
   WHERE c.id = r.id;

  -- (3) Activation dans la limite de la capacite de chaque emplacement.
  FOR v_placement IN
    SELECT code, capacity FROM public.banner_placements WHERE is_active ORDER BY code FOR UPDATE
  LOOP
    SELECT COUNT(*) INTO v_active
      FROM public.banner_campaigns
     WHERE placement_code = v_placement.code AND status = 'active';

    v_room := GREATEST(COALESCE(v_placement.capacity, 0) - v_active, 0);

    IF v_room > 0 THEN
      FOR v_campaign IN
        SELECT * FROM public.banner_campaigns
         WHERE placement_code = v_placement.code
           AND status = 'scheduled'
           AND starts_at <= NOW()
         ORDER BY starts_at ASC, created_at ASC
         FOR UPDATE SKIP LOCKED
      LOOP
        EXIT WHEN v_room<=0;
        IF v_campaign.refund_tx is not null then continue; end if;
        IF v_campaign.price>0 AND v_campaign.kind='seller' AND NOT EXISTS(
          SELECT FROM ledger_transactions t WHERE t.id=v_campaign.wallet_transaction_id AND t.tx_type='banner_campaign' AND t.created_by=v_campaign.payer_id AND t.currency=v_campaign.currency AND t.status='posted' AND t.amount=v_campaign.price AND t.banner_campaign_id=v_campaign.id
          AND NOT EXISTS(SELECT FROM ledger_transactions r WHERE r.reverses_transaction_id=t.id AND r.status='posted')
        ) THEN CONTINUE; END IF;
        IF v_campaign.booked_at is not null AND v_campaign.first_served_at IS NULL AND v_campaign.starts_at < now()-interval '1 minute' THEN
          IF NOT banner_window_free(v_placement.code,v_campaign.id,now(),now()+make_interval(days=>v_campaign.days),v_placement.capacity) THEN CONTINUE; END IF;
          UPDATE banner_campaigns SET starts_at=now(), ends_at=now()+make_interval(days=>days) WHERE id=v_campaign.id;
        END IF;
        UPDATE public.banner_campaigns SET status='active',first_served_at=coalesce(first_served_at,now()),queue_position=NULL
        WHERE id=v_campaign.id AND status='scheduled' AND refund_tx IS NULL;
        IF FOUND THEN v_room:=v_room-1; v_activated:=v_activated+1; END IF;
      END LOOP;
    END IF;
  END LOOP;

  -- (4) Diffusion : on retire du marketplace tout ce qui n'est plus actif.
  UPDATE public.marketplace_banners b
     SET is_active = FALSE
   WHERE b.banner_campaign_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.banner_campaigns c
        WHERE c.id = b.banner_campaign_id
          AND c.status = 'active'
          AND c.starts_at <= NOW()
          AND c.ends_at > NOW()
     );

  -- (5) On (re)publie les campagnes actives. L'emplacement de PAGE est celui de
  --     l'emplacement publicitaire (`section_placement`), avec repli sur l'ancien
  --     comportement pour les installations non encore mises a jour.
  INSERT INTO public.marketplace_banners (
    placement, kind, title, subtitle, image_url, link_url, seller_id,
    banner_campaign_id, placement_code, width, height, cta_label, badge, priority,
    is_active, starts_at, ends_at, created_by, position
  )
  SELECT
    COALESCE(
      pl.section_placement,
      CASE c.placement_code
        WHEN 'HOME_HERO'      THEN 'top'
        WHEN 'HOME_SECONDARY' THEN 'mid'
        WHEN 'PRODUCT_BANNER' THEN 'sponsored'
        WHEN 'SHOP_BANNER'    THEN 'top'
        ELSE 'bottom'
      END
    ),
    CASE WHEN c.kind = 'admin' THEN 'admin_ad' ELSE 'seller_campaign' END,
    c.title, c.subtitle, c.image_url, c.target_url, c.seller_id,
    c.id, c.placement_code, pl.width, pl.height,
    c.cta_type, c.badge, pl.priority,
    TRUE, c.starts_at, c.ends_at, c.created_by, 0
  FROM public.banner_campaigns c
  JOIN public.banner_placements pl ON pl.code = c.placement_code
  WHERE c.status = 'active'
    AND c.starts_at <= NOW()
    AND c.ends_at > NOW()
  ON CONFLICT (banner_campaign_id) DO UPDATE SET
    placement      = EXCLUDED.placement,
    kind           = EXCLUDED.kind,
    title          = EXCLUDED.title,
    subtitle       = EXCLUDED.subtitle,
    image_url      = EXCLUDED.image_url,
    link_url       = EXCLUDED.link_url,
    placement_code = EXCLUDED.placement_code,
    width          = EXCLUDED.width,
    height         = EXCLUDED.height,
    cta_label      = EXCLUDED.cta_label,
    badge          = EXCLUDED.badge,
    priority       = EXCLUDED.priority,
    is_active      = TRUE,
    starts_at      = EXCLUDED.starts_at,
    ends_at        = EXCLUDED.ends_at,
    updated_at     = NOW();

  insert into public.ads_rotation_state values(1,clock_timestamp()) on conflict(id) do update set last_success=excluded.last_success;
  RETURN jsonb_build_object('expired', v_expired, 'activated', v_activated);
END;
$$;


revoke all on function public.wallet_charge_banner_campaign(uuid,uuid,text,text),public.finalize_banner_wallet_payment(uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.wallet_charge_banner_campaign(uuid,uuid,text,text),public.finalize_banner_wallet_payment(uuid,uuid,text,boolean) to service_role;
revoke all on function public.banner_campaigns_tick() from public,anon,authenticated;
grant execute on function public.banner_campaigns_tick() to service_role;
-- Le tick reste aussi appelé par les routes de diffusion.
do $ibx$
begin
 if exists(select from pg_extension where extname='pg_cron') then
   perform cron.schedule('ibx-ads-rotation','* * * * *','select public.banner_campaigns_tick()');
 end if;
end $ibx$;
create or replace function public.discard_banner_draft(cid uuid,actor uuid) returns boolean language plpgsql set search_path=public as $ibx$
declare c banner_campaigns;
begin
 select * into strict c from banner_campaigns where id=cid and payer_id=actor and kind='seller' for update;
 if c.status not in ('draft','pending_payment','rejected') or c.wallet_transaction_id is not null or c.booked_at is not null or exists(select from ledger_transactions where banner_campaign_id=cid or idempotency_key=c.idempotency_key) then return false; end if;
 delete from banner_campaigns where id=cid; return found;
end $ibx$;
revoke all on function public.discard_banner_draft(uuid,uuid) from public,anon,authenticated;
grant execute on function public.discard_banner_draft(uuid,uuid) to service_role;
commit;
