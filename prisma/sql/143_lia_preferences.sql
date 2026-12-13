
-- Optional, explicit Lia preferences. No conversation messages, secrets or payment data.
CREATE TABLE IF NOT EXISTS public.ibx_ai_preferences (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  language TEXT NOT NULL DEFAULT 'auto' CHECK (language IN ('auto','fr','en','ar','pt','es')),
  writing_style TEXT NOT NULL DEFAULT 'default' CHECK (writing_style IN ('default','concise','detailed')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.ibx_ai_preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ibx_ai_preferences FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ibx_ai_preferences TO service_role;

ALTER TABLE public.ibx_ai_conversations ADD COLUMN IF NOT EXISTS product_references JSONB;
