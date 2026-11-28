-- ============================================================================
-- KogSync Integrations Security & Performance Hardening (Audit Remediation)
-- 1. Restrict check_rate_limit_rpc to service_role & clamp window_seconds
-- 2. Increase encrypted token upper bound to 16384 bytes for long JWTs
-- 3. Add covering composite index on workspace_integration_secrets FK
-- ============================================================================

CREATE OR REPLACE FUNCTION public.check_rate_limit_rpc(
  p_key TEXT,
  p_max_attempts INT,
  p_window_seconds INT
)
RETURNS TABLE(allowed BOOLEAN, retry_after_seconds INT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_now TIMESTAMPTZ := clock_timestamp();
  v_clamped_window INT := LEAST(GREATEST(1, COALESCE(p_window_seconds, 60)), 86400);
  v_clamped_max INT := LEAST(GREATEST(1, COALESCE(p_max_attempts, 10)), 10000);
  v_window INTERVAL := make_interval(secs => v_clamped_window);
  v_attempts INT;
  v_expires TIMESTAMPTZ;
  v_retry INT;
BEGIN
  IF p_key IS NULL OR char_length(p_key) = 0 OR char_length(p_key) > 256 THEN
    RAISE EXCEPTION 'Invalid rate limit key';
  END IF;

  -- Opportunistic bounded cleanup of expired buckets
  DELETE FROM public.rate_limit_buckets
  WHERE ctid IN (
    SELECT ctid FROM public.rate_limit_buckets
    WHERE expires_at < v_now
    LIMIT 50
  );

  INSERT INTO public.rate_limit_buckets (bucket_key, attempts, window_start, expires_at)
  VALUES (p_key, 1, v_now, v_now + v_window)
  ON CONFLICT (bucket_key) DO UPDATE SET
    attempts = CASE
      WHEN public.rate_limit_buckets.expires_at <= v_now THEN 1
      ELSE public.rate_limit_buckets.attempts + 1
    END,
    window_start = CASE
      WHEN public.rate_limit_buckets.expires_at <= v_now THEN v_now
      ELSE public.rate_limit_buckets.window_start
    END,
    expires_at = CASE
      WHEN public.rate_limit_buckets.expires_at <= v_now THEN v_now + v_window
      ELSE public.rate_limit_buckets.expires_at
    END
  RETURNING attempts, expires_at INTO v_attempts, v_expires;

  IF v_attempts > v_clamped_max THEN
    v_retry := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_expires - v_now)))::INT);
    RETURN QUERY SELECT FALSE, v_retry;
  ELSE
    RETURN QUERY SELECT TRUE, 0;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.check_rate_limit_rpc(TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_rate_limit_rpc(TEXT, INT, INT) TO service_role;

ALTER TABLE public.workspace_integration_secrets
  DROP CONSTRAINT IF EXISTS workspace_integration_secrets_encrypted_access_token_check,
  DROP CONSTRAINT IF EXISTS workspace_integration_secrets_encrypted_refresh_token_check;

ALTER TABLE public.workspace_integration_secrets
  ADD CONSTRAINT workspace_integration_secrets_encrypted_access_token_check
    CHECK (encrypted_access_token IS NULL OR octet_length(encrypted_access_token) BETWEEN 32 AND 16384),
  ADD CONSTRAINT workspace_integration_secrets_encrypted_refresh_token_check
    CHECK (encrypted_refresh_token IS NULL OR octet_length(encrypted_refresh_token) BETWEEN 32 AND 16384);

CREATE INDEX IF NOT EXISTS idx_workspace_integration_secrets_integration_ws
  ON public.workspace_integration_secrets (integration_id, workspace_id);
