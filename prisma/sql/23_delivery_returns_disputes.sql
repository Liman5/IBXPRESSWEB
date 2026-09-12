-- =============================================================================
-- 23 – Livraison : retours, incidents et litiges (§23 à §26)
-- A executer apres 22_delivery_providers.sql
--
-- PRINCIPES :
--  - aucun responsable n'est déterminé automatiquement : `responsible_party`
--    vaut 'unknown' tant qu'une décision HUMAINE motivée n'a pas été prise ;
--  - les notes de litige sont APPEND-ONLY : on n'efface pas une déclaration ;
--  - les retours suivent le workflow §25, sans saut d'étape.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.delivery_returns (
  id             UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  delivery_id    UUID          NOT NULL REFERENCES public.delivery_orders (id) ON DELETE CASCADE,
  reason         TEXT          NOT NULL CHECK (reason IN (
                                 'buyer_absent','buyer_refused','wrong_address','not_as_described',
                                 'damaged','seller_unavailable','payment_issue','transport_incident','other')),
  status         TEXT          NOT NULL DEFAULT 'return_required'
                               CHECK (status IN ('return_required','return_assigned','return_pickup',
                                                 'return_in_transit','returned_to_seller','cancelled')),
  -- Retour confié soit à un livreur IBXpress, soit à un livreur du vendeur.
  driver_id         UUID        REFERENCES public.delivery_drivers (id) ON DELETE SET NULL,
  seller_driver_id  UUID        REFERENCES public.seller_delivery_drivers (id) ON DELETE SET NULL,
  fee_amount     NUMERIC(14,2) CHECK (fee_amount IS NULL OR fee_amount >= 0),
  currency       TEXT          NOT NULL DEFAULT 'XOF',
  notes          TEXT,
  created_by     UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  opened_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  closed_at      TIMESTAMPTZ,
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_returns_delivery ON public.delivery_returns (delivery_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_delivery_returns_status   ON public.delivery_returns (status);

DROP TRIGGER IF EXISTS trg_delivery_returns_updated_at ON public.delivery_returns;
CREATE TRIGGER trg_delivery_returns_updated_at
  BEFORE UPDATE ON public.delivery_returns
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.delivery_returns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "delivery_returns_read" ON public.delivery_returns;
CREATE POLICY "delivery_returns_read"
  ON public.delivery_returns FOR SELECT TO authenticated
  USING (public.can_read_delivery(delivery_id));

DROP POLICY IF EXISTS "delivery_returns_admin_read" ON public.delivery_returns;
CREATE POLICY "delivery_returns_admin_read"
  ON public.delivery_returns FOR SELECT TO authenticated
  USING (public.is_admin());


-- ─── Litiges (§26) ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.delivery_disputes (
  id                UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  delivery_id       UUID          NOT NULL REFERENCES public.delivery_orders (id) ON DELETE CASCADE,
  opened_by         UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  opener_role       TEXT          NOT NULL DEFAULT 'buyer'
                                  CHECK (opener_role IN ('buyer','seller','driver','admin','system')),
  category          TEXT          NOT NULL DEFAULT 'other'
                                  CHECK (category IN ('not_delivered','not_as_described','damaged',
                                                      'late','wrong_amount','driver_conduct','other')),
  subject           TEXT          NOT NULL,
  status            TEXT          NOT NULL DEFAULT 'open'
                                  CHECK (status IN ('open','investigating','awaiting_info','resolved','rejected','closed')),
  -- JAMAIS décidé automatiquement (§23, §24).
  responsible_party TEXT          NOT NULL DEFAULT 'unknown'
                                  CHECK (responsible_party IN ('buyer','seller','driver','platform','unknown')),
  financial_impact  NUMERIC(14,2) CHECK (financial_impact IS NULL OR financial_impact >= 0),
  resolution        TEXT,
  resolved_by       UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  resolved_at       TIMESTAMPTZ,
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_disputes_delivery ON public.delivery_disputes (delivery_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_delivery_disputes_status   ON public.delivery_disputes (status);

DROP TRIGGER IF EXISTS trg_delivery_disputes_updated_at ON public.delivery_disputes;
CREATE TRIGGER trg_delivery_disputes_updated_at
  BEFORE UPDATE ON public.delivery_disputes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.delivery_disputes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "delivery_disputes_read" ON public.delivery_disputes;
CREATE POLICY "delivery_disputes_read"
  ON public.delivery_disputes FOR SELECT TO authenticated
  USING (public.can_read_delivery(delivery_id));

DROP POLICY IF EXISTS "delivery_disputes_admin_read" ON public.delivery_disputes;
CREATE POLICY "delivery_disputes_admin_read"
  ON public.delivery_disputes FOR SELECT TO authenticated
  USING (public.is_admin());

-- ─── Échanges d'un litige (append-only, §26, §27) ───────────────────────────
CREATE TABLE IF NOT EXISTS public.delivery_dispute_notes (
  id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  dispute_id  UUID        NOT NULL REFERENCES public.delivery_disputes (id) ON DELETE CASCADE,
  author_id   UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  author_role TEXT        NOT NULL DEFAULT 'buyer'
                          CHECK (author_role IN ('buyer','seller','driver','admin','system')),
  body        TEXT        NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dispute_notes_dispute ON public.delivery_dispute_notes (dispute_id, created_at);

CREATE OR REPLACE FUNCTION public.delivery_dispute_notes_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Les echanges d''un litige sont immuables : ajoutez un nouveau message.';
END;
$$;

DROP TRIGGER IF EXISTS trg_dispute_notes_immutable ON public.delivery_dispute_notes;
CREATE TRIGGER trg_dispute_notes_immutable
  BEFORE UPDATE OR DELETE ON public.delivery_dispute_notes
  FOR EACH ROW EXECUTE FUNCTION public.delivery_dispute_notes_immutable();

ALTER TABLE public.delivery_dispute_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "dispute_notes_read" ON public.delivery_dispute_notes;
CREATE POLICY "dispute_notes_read"
  ON public.delivery_dispute_notes FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.delivery_disputes d
       WHERE d.id = dispute_id AND (public.can_read_delivery(d.delivery_id) OR public.is_admin())
    )
  );
