-- ============================================================================
-- KogSync: Discord-Style Workspace Roles, Visibility Rules & Finance Settings
-- Multi-tenant PostgreSQL 17 + FORCE ROW LEVEL SECURITY
-- ============================================================================

-- 1. Workspace Roles (Discord-like ordered roles with color & permissions)
CREATE TABLE IF NOT EXISTS public.workspace_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 48),
  color TEXT NOT NULL DEFAULT '#71717a' CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  position INT NOT NULL DEFAULT 0,
  permissions JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(permissions) = 'array' AND octet_length(permissions::text) <= 4096),
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, name),
  UNIQUE (id, workspace_id)
);

CREATE INDEX IF NOT EXISTS idx_workspace_roles_ws_pos
  ON public.workspace_roles (workspace_id, position ASC);

ALTER TABLE public.workspace_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_roles FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workspace_roles FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workspace_roles TO authenticated;
GRANT ALL ON TABLE public.workspace_roles TO service_role;

-- 2. Member Role Assignments (many-to-many per workspace)
CREATE TABLE IF NOT EXISTS public.workspace_member_roles (
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role_id UUID NOT NULL,
  assigned_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id, role_id),
  CONSTRAINT workspace_member_roles_role_ws_fkey
    FOREIGN KEY (role_id, workspace_id)
    REFERENCES public.workspace_roles(id, workspace_id)
    ON DELETE CASCADE,
  CONSTRAINT workspace_member_roles_member_ws_fkey
    FOREIGN KEY (workspace_id, user_id)
    REFERENCES public.workspace_memberships(workspace_id, user_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_workspace_member_roles_user
  ON public.workspace_member_roles (user_id, workspace_id);

CREATE INDEX IF NOT EXISTS idx_workspace_member_roles_role
  ON public.workspace_member_roles (role_id);

ALTER TABLE public.workspace_member_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_member_roles FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workspace_member_roles FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workspace_member_roles TO authenticated;
GRANT ALL ON TABLE public.workspace_member_roles TO service_role;

-- 3. Discord-style Channel/Module/Integration/Widget Visibility Overrides
CREATE TABLE IF NOT EXISTS public.workspace_visibility_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('module', 'integration', 'finance_tab', 'widget')),
  target_key TEXT NOT NULL CHECK (char_length(target_key) BETWEEN 1 AND 64),
  mode TEXT NOT NULL DEFAULT 'all_members' CHECK (mode IN ('all_members', 'restricted')),
  allowed_role_ids UUID[] NOT NULL DEFAULT '{}' CHECK (cardinality(allowed_role_ids) <= 50),
  denied_role_ids UUID[] NOT NULL DEFAULT '{}' CHECK (cardinality(denied_role_ids) <= 50),
  allowed_user_ids UUID[] NOT NULL DEFAULT '{}' CHECK (cardinality(allowed_user_ids) <= 100),
  denied_user_ids UUID[] NOT NULL DEFAULT '{}' CHECK (cardinality(denied_user_ids) <= 100),
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, target_type, target_key)
);

CREATE INDEX IF NOT EXISTS idx_workspace_visibility_rules_ws_target
  ON public.workspace_visibility_rules (workspace_id, target_type, target_key);

ALTER TABLE public.workspace_visibility_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_visibility_rules FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workspace_visibility_rules FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workspace_visibility_rules TO authenticated;
GRANT ALL ON TABLE public.workspace_visibility_rules TO service_role;

-- 4. Per-Workspace Finance Preferences
CREATE TABLE IF NOT EXISTS public.workspace_finance_settings (
  workspace_id UUID PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  primary_currency TEXT NOT NULL DEFAULT 'USD' CHECK (primary_currency ~ '^[A-Z]{3}$'),
  show_multi_currency BOOLEAN NOT NULL DEFAULT true,
  default_range TEXT NOT NULL DEFAULT '30D' CHECK (default_range IN ('7D', '30D', '90D', '1Y')),
  monthly_revenue_target NUMERIC(14, 2),
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.workspace_finance_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_finance_settings FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workspace_finance_settings FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workspace_finance_settings TO authenticated;
GRANT ALL ON TABLE public.workspace_finance_settings TO service_role;

-- 5. SECURITY DEFINER RBAC & Visibility Helpers
CREATE OR REPLACE FUNCTION public.has_workspace_permission(
  target_workspace_id UUID,
  perm TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := (select auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  -- Workspace owners always have full permissions
  IF public.is_workspace_owner(target_workspace_id) THEN
    RETURN TRUE;
  END IF;

  IF NOT public.is_workspace_member(target_workspace_id) THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.workspace_roles r
    LEFT JOIN public.workspace_member_roles mr
      ON mr.role_id = r.id
      AND mr.workspace_id = target_workspace_id
      AND mr.user_id = v_uid
    WHERE r.workspace_id = target_workspace_id
      AND (mr.user_id IS NOT NULL OR r.is_default = TRUE)
      AND r.permissions ? perm
  );
END;
$$;

REVOKE ALL ON FUNCTION public.has_workspace_permission(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_workspace_permission(UUID, TEXT) TO authenticated, service_role;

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

  -- No rule configured -> default open to workspace members
  IF NOT FOUND THEN
    RETURN TRUE;
  END IF;

  -- Explicit user deny wins
  IF v_uid = ANY(v_rule.denied_user_ids) THEN
    RETURN FALSE;
  END IF;

  -- Explicit user allow wins over role deny / restricted mode
  IF v_uid = ANY(v_rule.allowed_user_ids) THEN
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

  -- Role deny beats role allow
  IF v_user_roles && v_rule.denied_role_ids THEN
    RETURN FALSE;
  END IF;

  IF v_rule.mode = 'all_members' THEN
    RETURN TRUE;
  END IF;

  -- Restricted mode requires at least one allowed role
  RETURN (v_user_roles && v_rule.allowed_role_ids);
END;
$$;

REVOKE ALL ON FUNCTION public.can_access_workspace_target(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_workspace_target(UUID, TEXT, TEXT) TO authenticated, service_role;

-- 6. RLS Policies for new tables
CREATE POLICY workspace_roles_select_member
  ON public.workspace_roles FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id));

CREATE POLICY workspace_roles_manage_owner_or_perm
  ON public.workspace_roles FOR ALL TO authenticated
  USING (public.has_workspace_permission(workspace_id, 'manage:roles'))
  WITH CHECK (public.has_workspace_permission(workspace_id, 'manage:roles'));

CREATE POLICY workspace_member_roles_select_member
  ON public.workspace_member_roles FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id));

CREATE POLICY workspace_member_roles_manage_owner_or_perm
  ON public.workspace_member_roles FOR ALL TO authenticated
  USING (public.has_workspace_permission(workspace_id, 'manage:roles'))
  WITH CHECK (public.has_workspace_permission(workspace_id, 'manage:roles'));

CREATE POLICY workspace_visibility_rules_select_member
  ON public.workspace_visibility_rules FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id));

CREATE POLICY workspace_visibility_rules_manage_owner_or_perm
  ON public.workspace_visibility_rules FOR ALL TO authenticated
  USING (public.has_workspace_permission(workspace_id, 'manage:roles'))
  WITH CHECK (public.has_workspace_permission(workspace_id, 'manage:roles'));

CREATE POLICY workspace_finance_settings_select_member
  ON public.workspace_finance_settings FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id));

CREATE POLICY workspace_finance_settings_manage_owner_or_perm
  ON public.workspace_finance_settings FOR ALL TO authenticated
  USING (
    public.is_workspace_owner(workspace_id)
    OR public.has_workspace_permission(workspace_id, 'manage:widgets')
  )
  WITH CHECK (
    public.is_workspace_owner(workspace_id)
    OR public.has_workspace_permission(workspace_id, 'manage:widgets')
  );

-- 7. Enforce Discord-style integration visibility in workspace_integration_items SELECT RLS
DROP POLICY IF EXISTS workspace_integration_items_select_scoped
  ON public.workspace_integration_items;

CREATE POLICY workspace_integration_items_select_scoped
  ON public.workspace_integration_items
  FOR SELECT
  TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (
      owner_user_id = (select auth.uid())
      OR (
        visibility = 'workspace'
        AND public.can_access_workspace_target(workspace_id, 'integration', provider_id)
      )
    )
  );
