-- ============================================================================
-- KogSync Scalability, RLS & Index Hardening (100s of Users)
-- 1. Probabilistic rate-limit bucket cleanup (eliminates per-request DELETE)
-- 2. Fast-path can_access_workspace_target() & split FOR ALL -> INSERT/UPDATE/DELETE
-- 3. Missing scalability, webhook, cleanup, FK, and pg_trgm search indexes
-- 4. Single-trip SQL overview metrics RPC (replaces 1,500-row JS aggregation)
-- ============================================================================

-- 1. Probabilistic cleanup in check_rate_limit_rpc (~2% of calls instead of 100%)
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

  -- Run bounded expired-bucket cleanup probabilistically (~2% of calls) to avoid
  -- continuous DELETE/vacuum pressure under high concurrency.
  IF random() < 0.02 THEN
    DELETE FROM public.rate_limit_buckets
    WHERE ctid IN (
      SELECT ctid FROM public.rate_limit_buckets
      WHERE expires_at < v_now
      LIMIT 100
    );
  END IF;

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

-- 2. Optimize can_access_workspace_target() to skip role joins when rule is open
CREATE OR REPLACE FUNCTION public.can_access_workspace_target(
  target_workspace_id UUID,
  t_type TEXT,
  t_key TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := (select auth.uid());
  v_rule RECORD;
  v_user_roles UUID[];
BEGIN
  IF v_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  IF public.is_workspace_owner(target_workspace_id) THEN
    RETURN TRUE;
  END IF;

  IF NOT public.is_workspace_member(target_workspace_id) THEN
    RETURN FALSE;
  END IF;

  SELECT mode, allowed_role_ids, denied_role_ids, allowed_user_ids, denied_user_ids
  INTO v_rule
  FROM public.workspace_visibility_rules
  WHERE workspace_id = target_workspace_id
    AND target_type = t_type
    AND target_key = t_key
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN TRUE;
  END IF;

  IF v_uid = ANY(v_rule.denied_user_ids) THEN
    RETURN FALSE;
  END IF;

  IF v_uid = ANY(v_rule.allowed_user_ids) THEN
    RETURN TRUE;
  END IF;

  -- Fast-path: open rule with no denied roles avoids role join query
  IF v_rule.mode = 'all_members' AND COALESCE(cardinality(v_rule.denied_role_ids), 0) = 0 THEN
    RETURN TRUE;
  END IF;

  SELECT COALESCE(array_agg(r.id), '{}'::uuid[])
  INTO v_user_roles
  FROM public.workspace_roles r
  LEFT JOIN public.workspace_member_roles mr
    ON mr.role_id = r.id
    AND mr.workspace_id = target_workspace_id
    AND mr.user_id = v_uid
  WHERE r.workspace_id = target_workspace_id
    AND (mr.user_id IS NOT NULL OR r.is_default = TRUE);

  IF v_user_roles && v_rule.denied_role_ids THEN
    RETURN FALSE;
  END IF;

  IF v_rule.mode = 'all_members' THEN
    RETURN TRUE;
  END IF;

  RETURN (v_user_roles && v_rule.allowed_role_ids);
END;
$$;

REVOKE ALL ON FUNCTION public.can_access_workspace_target(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_workspace_target(UUID, TEXT, TEXT) TO authenticated, service_role;

-- 3. Split FOR ALL policies into INSERT/UPDATE/DELETE to avoid duplicate SELECT evaluation
DROP POLICY IF EXISTS workspace_roles_manage_owner_or_perm ON public.workspace_roles;
CREATE POLICY workspace_roles_insert_perm ON public.workspace_roles FOR INSERT TO authenticated
  WITH CHECK (public.has_workspace_permission(workspace_id, 'manage:roles'));
CREATE POLICY workspace_roles_update_perm ON public.workspace_roles FOR UPDATE TO authenticated
  USING (public.has_workspace_permission(workspace_id, 'manage:roles'))
  WITH CHECK (public.has_workspace_permission(workspace_id, 'manage:roles'));
CREATE POLICY workspace_roles_delete_perm ON public.workspace_roles FOR DELETE TO authenticated
  USING (public.has_workspace_permission(workspace_id, 'manage:roles'));

DROP POLICY IF EXISTS workspace_member_roles_manage_owner_or_perm ON public.workspace_member_roles;
CREATE POLICY workspace_member_roles_insert_perm ON public.workspace_member_roles FOR INSERT TO authenticated
  WITH CHECK (public.has_workspace_permission(workspace_id, 'manage:roles'));
CREATE POLICY workspace_member_roles_update_perm ON public.workspace_member_roles FOR UPDATE TO authenticated
  USING (public.has_workspace_permission(workspace_id, 'manage:roles'))
  WITH CHECK (public.has_workspace_permission(workspace_id, 'manage:roles'));
CREATE POLICY workspace_member_roles_delete_perm ON public.workspace_member_roles FOR DELETE TO authenticated
  USING (public.has_workspace_permission(workspace_id, 'manage:roles'));

DROP POLICY IF EXISTS workspace_visibility_rules_manage_owner_or_perm ON public.workspace_visibility_rules;
CREATE POLICY workspace_visibility_rules_insert_perm ON public.workspace_visibility_rules FOR INSERT TO authenticated
  WITH CHECK (public.has_workspace_permission(workspace_id, 'manage:roles'));
CREATE POLICY workspace_visibility_rules_update_perm ON public.workspace_visibility_rules FOR UPDATE TO authenticated
  USING (public.has_workspace_permission(workspace_id, 'manage:roles'))
  WITH CHECK (public.has_workspace_permission(workspace_id, 'manage:roles'));
CREATE POLICY workspace_visibility_rules_delete_perm ON public.workspace_visibility_rules FOR DELETE TO authenticated
  USING (public.has_workspace_permission(workspace_id, 'manage:roles'));

DROP POLICY IF EXISTS workspace_finance_settings_manage_owner_or_perm ON public.workspace_finance_settings;
CREATE POLICY workspace_finance_settings_insert_perm ON public.workspace_finance_settings FOR INSERT TO authenticated
  WITH CHECK (public.is_workspace_owner(workspace_id) OR public.has_workspace_permission(workspace_id, 'manage:widgets'));
CREATE POLICY workspace_finance_settings_update_perm ON public.workspace_finance_settings FOR UPDATE TO authenticated
  USING (public.is_workspace_owner(workspace_id) OR public.has_workspace_permission(workspace_id, 'manage:widgets'))
  WITH CHECK (public.is_workspace_owner(workspace_id) OR public.has_workspace_permission(workspace_id, 'manage:widgets'));
CREATE POLICY workspace_finance_settings_delete_perm ON public.workspace_finance_settings FOR DELETE TO authenticated
  USING (public.is_workspace_owner(workspace_id) OR public.has_workspace_permission(workspace_id, 'manage:widgets'));

DROP POLICY IF EXISTS ws_finance_recon_manage_perm ON public.workspace_finance_reconciliations;
CREATE POLICY ws_finance_recon_insert_perm ON public.workspace_finance_reconciliations FOR INSERT TO authenticated
  WITH CHECK (
    (public.is_workspace_owner(workspace_id) OR public.has_workspace_permission(workspace_id, 'finance:sync') OR public.has_workspace_permission(workspace_id, 'manage:widgets'))
    AND EXISTS (SELECT 1 FROM public.workspace_integration_items i WHERE i.id = primary_item_id AND i.workspace_id = workspace_finance_reconciliations.workspace_id)
    AND EXISTS (SELECT 1 FROM public.workspace_integration_items i WHERE i.id = linked_item_id AND i.workspace_id = workspace_finance_reconciliations.workspace_id)
  );
CREATE POLICY ws_finance_recon_update_perm ON public.workspace_finance_reconciliations FOR UPDATE TO authenticated
  USING (public.is_workspace_owner(workspace_id) OR public.has_workspace_permission(workspace_id, 'finance:sync') OR public.has_workspace_permission(workspace_id, 'manage:widgets'))
  WITH CHECK (
    (public.is_workspace_owner(workspace_id) OR public.has_workspace_permission(workspace_id, 'finance:sync') OR public.has_workspace_permission(workspace_id, 'manage:widgets'))
    AND EXISTS (SELECT 1 FROM public.workspace_integration_items i WHERE i.id = primary_item_id AND i.workspace_id = workspace_finance_reconciliations.workspace_id)
    AND EXISTS (SELECT 1 FROM public.workspace_integration_items i WHERE i.id = linked_item_id AND i.workspace_id = workspace_finance_reconciliations.workspace_id)
  );
CREATE POLICY ws_finance_recon_delete_perm ON public.workspace_finance_reconciliations FOR DELETE TO authenticated
  USING (public.is_workspace_owner(workspace_id) OR public.has_workspace_permission(workspace_id, 'finance:sync') OR public.has_workspace_permission(workspace_id, 'manage:widgets'));

-- 4. Scalability, Webhook, Cleanup, FK & Trigram Search Indexes
CREATE INDEX IF NOT EXISTS idx_ws_integrations_webhook_lookup
  ON public.workspace_integrations (provider_id, external_account_id)
  WHERE status = 'connected' AND external_account_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ws_integration_items_ws_updated
  ON public.workspace_integration_items (workspace_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_credit_reservations_cleanup
  ON public.ai_credit_reservations (status, settled_at);

CREATE INDEX IF NOT EXISTS idx_ai_usage_executions_cleanup
  ON public.ai_usage_executions (status, created_at);

CREATE INDEX IF NOT EXISTS idx_email_drafts_approved_by ON public.email_drafts (approved_by);
CREATE INDEX IF NOT EXISTS idx_knowledge_pages_verified_by ON public.knowledge_pages (verified_by);
CREATE INDEX IF NOT EXISTS idx_page_approvals_requested_by ON public.page_approvals (requested_by);
CREATE INDEX IF NOT EXISTS idx_resource_share_links_created_by ON public.resource_share_links (created_by);
CREATE INDEX IF NOT EXISTS idx_ws_finance_recon_created_by ON public.workspace_finance_reconciliations (created_by);
CREATE INDEX IF NOT EXISTS idx_ws_finance_settings_updated_by ON public.workspace_finance_settings (updated_by);
CREATE INDEX IF NOT EXISTS idx_ws_member_roles_assigned_by ON public.workspace_member_roles (assigned_by);
CREATE INDEX IF NOT EXISTS idx_ws_visibility_rules_updated_by ON public.workspace_visibility_rules (updated_by);

DROP INDEX IF EXISTS public.idx_knowledge_folders_parent;
DROP INDEX IF EXISTS public.idx_knowledge_pages_folder;

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS idx_tasks_title_trgm ON public.tasks USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_ws_whiteboards_title_trgm ON public.workspace_whiteboards USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_ws_integration_items_title_trgm ON public.workspace_integration_items USING gin (title gin_trgm_ops);

-- 5. Single-trip SQL Overview Metrics RPC (replaces 1,500-row JS aggregation)
CREATE OR REPLACE FUNCTION public.get_workspace_overview_metrics(
  p_workspace_id UUID,
  p_days INT DEFAULT 14
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_days INT := LEAST(GREATEST(1, COALESCE(p_days, 14)), 90);
  v_since TIMESTAMPTZ := date_trunc('day', now()) - make_interval(days => v_days - 1);
  v_pages_count INT := 0;
  v_tasks_total INT := 0;
  v_tasks_open INT := 0;
  v_tasks_done INT := 0;
  v_whiteboards_count INT := 0;
  v_threads_count INT := 0;
  v_items_count INT := 0;
  v_trend JSONB := '[]'::jsonb;
BEGIN
  IF NOT public.is_workspace_member(p_workspace_id) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  SELECT count(*)::int INTO v_pages_count FROM public.knowledge_pages WHERE workspace_id = p_workspace_id;
  SELECT
    count(*)::int,
    count(*) FILTER (WHERE status <> 'done')::int,
    count(*) FILTER (WHERE status = 'done')::int
  INTO v_tasks_total, v_tasks_open, v_tasks_done
  FROM public.tasks
  WHERE workspace_id = p_workspace_id;

  SELECT count(*)::int INTO v_whiteboards_count FROM public.workspace_whiteboards WHERE workspace_id = p_workspace_id;
  SELECT count(*)::int INTO v_threads_count FROM public.ai_threads WHERE workspace_id = p_workspace_id;
  SELECT count(*)::int INTO v_items_count FROM public.workspace_integration_items WHERE workspace_id = p_workspace_id;

  WITH days AS (
    SELECT generate_series(date_trunc('day', v_since), date_trunc('day', now()), interval '1 day')::date AS day
  ),
  ev AS (
    SELECT date_trunc('day', updated_at)::date AS day, 'pages' AS kind FROM public.knowledge_pages WHERE workspace_id = p_workspace_id AND updated_at >= v_since
    UNION ALL
    SELECT date_trunc('day', updated_at)::date AS day, 'tasks' AS kind FROM public.tasks WHERE workspace_id = p_workspace_id AND updated_at >= v_since
    UNION ALL
    SELECT date_trunc('day', created_at)::date AS day, 'ai' AS kind FROM public.ai_threads WHERE workspace_id = p_workspace_id AND created_at >= v_since
    UNION ALL
    SELECT date_trunc('day', updated_at)::date AS day, 'integrations' AS kind FROM public.workspace_integration_items WHERE workspace_id = p_workspace_id AND updated_at >= v_since
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'date', to_char(d.day, 'YYYY-MM-DD'),
    'pages', count(ev.kind) FILTER (WHERE ev.kind = 'pages'),
    'tasks', count(ev.kind) FILTER (WHERE ev.kind = 'tasks'),
    'ai', count(ev.kind) FILTER (WHERE ev.kind = 'ai'),
    'integrations', count(ev.kind) FILTER (WHERE ev.kind = 'integrations')
  ) ORDER BY d.day), '[]'::jsonb)
  INTO v_trend
  FROM days d
  LEFT JOIN ev ON ev.day = d.day
  GROUP BY d.day;

  RETURN jsonb_build_object(
    'counts', jsonb_build_object(
      'pages', v_pages_count,
      'tasksTotal', v_tasks_total,
      'tasksOpen', v_tasks_open,
      'tasksDone', v_tasks_done,
      'whiteboards', v_whiteboards_count,
      'threads', v_threads_count,
      'integrationItems', v_items_count
    ),
    'activityTrend', v_trend
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_workspace_overview_metrics(UUID, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_workspace_overview_metrics(UUID, INT) TO authenticated, service_role;
