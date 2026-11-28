-- ============================================================================
-- KogSync Security & Performance Audit Hardening Migration
-- Replaces N+1 widget reorder HTTP round-trips with a single-trip RLS-checked RPC.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.reorder_dashboard_widgets(
  p_workspace_id UUID,
  p_ordered_ids UUID[]
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.is_workspace_member(p_workspace_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_ordered_ids IS NULL OR array_length(p_ordered_ids, 1) IS NULL THEN
    RETURN;
  END IF;

  UPDATE public.dashboard_widgets AS dw
  SET
    position = ord.idx - 1,
    updated_at = now()
  FROM unnest(p_ordered_ids) WITH ORDINALITY AS ord(id, idx)
  WHERE dw.id = ord.id
    AND dw.workspace_id = p_workspace_id;
END;
$$;

REVOKE ALL ON FUNCTION public.reorder_dashboard_widgets(UUID, UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reorder_dashboard_widgets(UUID, UUID[]) TO authenticated, service_role;
