-- ============================================================================
-- KogSync Stage 4: Emails (2-5) & Calendar (4)
-- 1. workspace_availability_blocks (Team PTO/OOO & Room Bookings)
-- 2. email_drafts (Shared Drafts & Approval Gates)
-- 3. email_followups (Snooze, Follow-Up Reminders & Send-Later)
-- Multi-tenant PostgreSQL 17 + FORCE ROW LEVEL SECURITY
-- ============================================================================

-- 1. Workspace Availability Blocks (PTO / OOO / Room Bookings / Focus)
CREATE TABLE IF NOT EXISTS public.workspace_availability_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  block_type TEXT NOT NULL CHECK (block_type IN ('pto', 'ooo', 'room_booking', 'focus')),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 180),
  room_name TEXT CHECK (room_name IS NULL OR char_length(room_name) <= 120),
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  all_day BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT workspace_availability_end_after_start CHECK (end_at >= start_at)
);

CREATE INDEX IF NOT EXISTS idx_ws_availability_ws_window
  ON public.workspace_availability_blocks (workspace_id, start_at, end_at);
CREATE INDEX IF NOT EXISTS idx_ws_availability_user
  ON public.workspace_availability_blocks (user_id);

ALTER TABLE public.workspace_availability_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_availability_blocks FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workspace_availability_blocks FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workspace_availability_blocks TO authenticated;
GRANT ALL ON TABLE public.workspace_availability_blocks TO service_role;

CREATE POLICY ws_availability_select_member
  ON public.workspace_availability_blocks FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id));

CREATE POLICY ws_availability_insert_member
  ON public.workspace_availability_blocks FOR INSERT TO authenticated
  WITH CHECK (public.is_workspace_member(workspace_id) AND user_id = (select auth.uid()));

CREATE POLICY ws_availability_update_scoped
  ON public.workspace_availability_blocks FOR UPDATE TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (user_id = (select auth.uid()) OR public.is_workspace_owner(workspace_id))
  )
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND (user_id = (select auth.uid()) OR public.is_workspace_owner(workspace_id))
  );

CREATE POLICY ws_availability_delete_scoped
  ON public.workspace_availability_blocks FOR DELETE TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (user_id = (select auth.uid()) OR public.is_workspace_owner(workspace_id))
  );

-- 2. Shared Email Drafts & Approval Gates
CREATE TABLE IF NOT EXISTS public.email_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  reviewer_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  provider TEXT NOT NULL CHECK (provider IN ('gmail', 'outlook')),
  thread_id TEXT CHECK (thread_id IS NULL OR char_length(thread_id) <= 256),
  to_addresses TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(to_addresses) <= 25),
  cc_addresses TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(cc_addresses) <= 25),
  subject TEXT NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 300),
  body_text TEXT NOT NULL DEFAULT '' CHECK (char_length(body_text) <= 20000),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'approved', 'changes_requested', 'sent', 'cancelled')),
  approval_note TEXT NOT NULL DEFAULT '' CHECK (char_length(approval_note) <= 2000),
  approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  visibility TEXT NOT NULL DEFAULT 'workspace' CHECK (visibility IN ('owner_only', 'workspace')),
  ai_indexable BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_email_drafts_ws_updated
  ON public.email_drafts (workspace_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_drafts_ws_status
  ON public.email_drafts (workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_email_drafts_created_by
  ON public.email_drafts (created_by);
CREATE INDEX IF NOT EXISTS idx_email_drafts_reviewer_id
  ON public.email_drafts (reviewer_id) WHERE reviewer_id IS NOT NULL;

ALTER TABLE public.email_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_drafts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.email_drafts FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.email_drafts TO authenticated;
GRANT ALL ON TABLE public.email_drafts TO service_role;

CREATE POLICY email_drafts_select_scoped
  ON public.email_drafts FOR SELECT TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (
      visibility = 'workspace'
      OR created_by = (select auth.uid())
      OR reviewer_id = (select auth.uid())
      OR public.is_workspace_owner(workspace_id)
    )
  );

CREATE POLICY email_drafts_insert_member
  ON public.email_drafts FOR INSERT TO authenticated
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND created_by = (select auth.uid())
    AND status IN ('draft', 'pending_approval')
    AND approved_by IS NULL
    AND approved_at IS NULL
    AND sent_at IS NULL
    AND (
      reviewer_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.workspace_memberships wm
        WHERE wm.workspace_id = email_drafts.workspace_id
          AND wm.user_id = email_drafts.reviewer_id
      )
    )
  );

CREATE POLICY email_drafts_update_scoped
  ON public.email_drafts FOR UPDATE TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (
      created_by = (select auth.uid())
      OR reviewer_id = (select auth.uid())
      OR public.is_workspace_owner(workspace_id)
    )
  )
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND (
      created_by = (select auth.uid())
      OR reviewer_id = (select auth.uid())
      OR public.is_workspace_owner(workspace_id)
    )
    AND (
      reviewer_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.workspace_memberships wm
        WHERE wm.workspace_id = email_drafts.workspace_id
          AND wm.user_id = email_drafts.reviewer_id
      )
    )
  );

CREATE POLICY email_drafts_delete_scoped
  ON public.email_drafts FOR DELETE TO authenticated
  USING (
    public.is_workspace_member(workspace_id)
    AND (created_by = (select auth.uid()) OR public.is_workspace_owner(workspace_id))
  );

-- 3. Email Snooze, Follow-Ups & Send-Later (strictly user-scoped)
CREATE TABLE IF NOT EXISTS public.email_followups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  provider TEXT NOT NULL CHECK (provider IN ('gmail', 'outlook')),
  thread_id TEXT NOT NULL CHECK (char_length(thread_id) BETWEEN 1 AND 256),
  thread_subject TEXT NOT NULL DEFAULT '' CHECK (char_length(thread_subject) <= 300),
  kind TEXT NOT NULL CHECK (kind IN ('snooze', 'followup', 'send_later')),
  remind_at TIMESTAMPTZ NOT NULL,
  draft_id UUID REFERENCES public.email_drafts(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'triggered', 'dismissed', 'cancelled')),
  note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_email_followups_ws_user_remind
  ON public.email_followups (workspace_id, user_id, status, remind_at);
CREATE INDEX IF NOT EXISTS idx_email_followups_draft_id
  ON public.email_followups (draft_id) WHERE draft_id IS NOT NULL;

ALTER TABLE public.email_followups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_followups FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.email_followups FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.email_followups TO authenticated;
GRANT ALL ON TABLE public.email_followups TO service_role;

CREATE POLICY email_followups_select_own
  ON public.email_followups FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id) AND user_id = (select auth.uid()));

CREATE POLICY email_followups_insert_own
  ON public.email_followups FOR INSERT TO authenticated
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND user_id = (select auth.uid())
    AND (
      draft_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.email_drafts ed
        WHERE ed.id = email_followups.draft_id
          AND ed.workspace_id = email_followups.workspace_id
      )
    )
  );

CREATE POLICY email_followups_update_own
  ON public.email_followups FOR UPDATE TO authenticated
  USING (public.is_workspace_member(workspace_id) AND user_id = (select auth.uid()))
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND user_id = (select auth.uid())
    AND (
      draft_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.email_drafts ed
        WHERE ed.id = email_followups.draft_id
          AND ed.workspace_id = email_followups.workspace_id
      )
    )
  );

CREATE POLICY email_followups_delete_own
  ON public.email_followups FOR DELETE TO authenticated
  USING (public.is_workspace_member(workspace_id) AND user_id = (select auth.uid()));

-- Immutability triggers for Stage 4 tables
CREATE OR REPLACE FUNCTION public.stage4_enforce_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, auth
AS $$
BEGIN
  IF NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN
    RAISE EXCEPTION 'workspace_id is immutable';
  END IF;

  IF TG_TABLE_NAME = 'email_drafts' THEN
    IF NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.provider IS DISTINCT FROM OLD.provider THEN
      RAISE EXCEPTION 'email_drafts.created_by and provider are immutable';
    END IF;
    IF OLD.status = 'sent' THEN
      RAISE EXCEPTION 'Sent drafts are immutable';
    END IF;
    IF NEW.status = 'approved' AND OLD.status <> 'approved' AND (select auth.uid()) IS NOT NULL THEN
      NEW.approved_by := (select auth.uid());
      NEW.approved_at := COALESCE(NEW.approved_at, now());
    END IF;
    IF OLD.status = 'approved' AND (
      NEW.subject IS DISTINCT FROM OLD.subject
      OR NEW.body_text IS DISTINCT FROM OLD.body_text
      OR NEW.to_addresses IS DISTINCT FROM OLD.to_addresses
      OR NEW.cc_addresses IS DISTINCT FROM OLD.cc_addresses
      OR NEW.reviewer_id IS DISTINCT FROM OLD.reviewer_id
    ) THEN
      IF NEW.status IN ('approved', 'sent') THEN
        RAISE EXCEPTION 'Approved draft content cannot be modified without resetting approval';
      END IF;
      NEW.approved_by := NULL;
      NEW.approved_at := NULL;
    END IF;
    -- Non-owner creator cannot self-approve or bypass reviewer gate; non-owner non-creator cannot change visibility/ai_indexable
    IF (select auth.uid()) IS NOT NULL AND NOT public.is_workspace_owner(OLD.workspace_id) THEN
      IF OLD.created_by <> (select auth.uid()) THEN
        IF NEW.visibility IS DISTINCT FROM OLD.visibility OR NEW.ai_indexable IS DISTINCT FROM OLD.ai_indexable THEN
          RAISE EXCEPTION 'Only draft creator or workspace owner may change visibility or ai_indexable';
        END IF;
      END IF;
      IF OLD.created_by = (select auth.uid()) AND NEW.status = 'approved' AND OLD.status <> 'approved' THEN
        RAISE EXCEPTION 'Draft creator cannot self-approve';
      END IF;
      IF NEW.status = 'sent' AND COALESCE(NEW.reviewer_id, OLD.reviewer_id) IS NOT NULL AND OLD.status <> 'approved' THEN
        RAISE EXCEPTION 'Draft must be approved by reviewer before sending';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'email_followups' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.provider IS DISTINCT FROM OLD.provider THEN
      RAISE EXCEPTION 'email_followups.user_id and provider are immutable';
    END IF;
  ELSIF TG_TABLE_NAME = 'workspace_availability_blocks' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'workspace_availability_blocks.user_id is immutable';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ws_availability_immutability ON public.workspace_availability_blocks;
CREATE TRIGGER trg_ws_availability_immutability
  BEFORE UPDATE ON public.workspace_availability_blocks
  FOR EACH ROW EXECUTE FUNCTION public.stage4_enforce_immutability();

DROP TRIGGER IF EXISTS trg_email_drafts_immutability ON public.email_drafts;
CREATE TRIGGER trg_email_drafts_immutability
  BEFORE UPDATE ON public.email_drafts
  FOR EACH ROW EXECUTE FUNCTION public.stage4_enforce_immutability();

DROP TRIGGER IF EXISTS trg_email_followups_immutability ON public.email_followups;
CREATE TRIGGER trg_email_followups_immutability
  BEFORE UPDATE ON public.email_followups
  FOR EACH ROW EXECUTE FUNCTION public.stage4_enforce_immutability();
