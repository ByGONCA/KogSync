-- Add 'deepseek' and 'grok' to supported BYOK AI provider CHECK constraints

ALTER TABLE public.workspace_ai_credentials
  DROP CONSTRAINT IF EXISTS workspace_ai_credentials_provider_id_check,
  ADD CONSTRAINT workspace_ai_credentials_provider_id_check
    CHECK (provider_id IN ('openai', 'anthropic', 'google-gemini', 'mistral', 'vercel-ai', 'deepseek', 'grok'));

ALTER TABLE public.ai_messages
  DROP CONSTRAINT IF EXISTS ai_messages_provider_id_check,
  ADD CONSTRAINT ai_messages_provider_id_check
    CHECK (provider_id IS NULL OR provider_id IN ('openai', 'anthropic', 'google-gemini', 'mistral', 'vercel-ai', 'deepseek', 'grok'));
