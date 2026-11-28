-- Persist actual AI execution metadata per generated message in public.ai_messages
-- Keeps public.ai_threads unchanged while enabling historical accuracy & usage analytics.

ALTER TABLE public.ai_messages
  ADD COLUMN IF NOT EXISTS provider_id TEXT
    CHECK (provider_id IS NULL OR provider_id IN ('openai', 'anthropic', 'google-gemini', 'mistral', 'vercel-ai')),
  ADD COLUMN IF NOT EXISTS model_id TEXT
    CHECK (model_id IS NULL OR char_length(model_id) BETWEEN 1 AND 160),
  ADD COLUMN IF NOT EXISTS usage JSONB
    CHECK (usage IS NULL OR octet_length(usage::text) <= 4096);

CREATE INDEX IF NOT EXISTS idx_ai_messages_workspace_provider
  ON public.ai_messages(workspace_id, provider_id)
  WHERE provider_id IS NOT NULL;
