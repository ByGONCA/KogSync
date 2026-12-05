-- Beta early-access waitlist table and isolated RPC for public landing page signups.

CREATE TABLE IF NOT EXISTS public.beta_waitlist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  email_normalized TEXT GENERATED ALWAYS AS (lower(trim(email))) STORED,
  name TEXT,
  source TEXT NOT NULL DEFAULT 'landing',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS beta_waitlist_email_normalized_uidx
  ON public.beta_waitlist (email_normalized);

CREATE INDEX IF NOT EXISTS beta_waitlist_created_at_idx
  ON public.beta_waitlist (created_at DESC);

ALTER TABLE public.beta_waitlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.beta_waitlist FORCE ROW LEVEL SECURITY;

-- No direct public SELECT/INSERT/UPDATE/DELETE policies; writes go through SECURITY DEFINER RPC.
CREATE OR REPLACE FUNCTION public.join_beta_waitlist(
  p_email TEXT,
  p_name TEXT DEFAULT NULL,
  p_source TEXT DEFAULT 'landing'
)
RETURNS TABLE(status TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_email TEXT := lower(trim(COALESCE(p_email, '')));
  v_clean_name TEXT := NULLIF(trim(COALESCE(p_name, '')), '');
  v_clean_source TEXT := COALESCE(NULLIF(trim(COALESCE(p_source, '')), ''), 'landing');
  v_inserted UUID;
BEGIN
  IF v_clean_email = '' OR length(v_clean_email) > 254 THEN
    RAISE EXCEPTION 'Invalid email address';
  END IF;

  INSERT INTO public.beta_waitlist (email, name, source)
  VALUES (v_clean_email, left(v_clean_name, 100), left(v_clean_source, 40))
  ON CONFLICT (email_normalized) DO NOTHING
  RETURNING id INTO v_inserted;

  IF v_inserted IS NOT NULL THEN
    RETURN QUERY SELECT 'created'::TEXT;
  ELSE
    RETURN QUERY SELECT 'already_registered'::TEXT;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.join_beta_waitlist(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.join_beta_waitlist(TEXT, TEXT, TEXT) TO anon, authenticated, service_role;
