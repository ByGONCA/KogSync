-- ============================================================================
-- KogSync Milestone 1 Real Database & RLS Integration Verification Suite
-- Target: Real PostgreSQL 17 + Supabase Engine
-- Executes atomic multi-tenant scenarios with ASSERT validation
-- ============================================================================

\set ON_ERROR_STOP on

BEGIN;

-- ----------------------------------------------------------------------------
-- SETUP: Clean isolated test fixtures
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    RAISE NOTICE '>>> [TEST 1/8] Setting up clean test fixtures in auth.users...';
    
    -- Cleanup any previous test runs
    DELETE FROM auth.users WHERE id IN (
        'a0000000-0000-0000-0000-000000000001'::uuid,
        'b0000000-0000-0000-0000-000000000002'::uuid,
        'c0000000-0000-0000-0000-000000000003'::uuid
    );
END $$;

-- ----------------------------------------------------------------------------
-- TEST 1: User Signup & Personal Workspace Trigger
-- ----------------------------------------------------------------------------
INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES (
    'a0000000-0000-0000-0000-000000000001',
    'alice@example.com',
    '{"name": "Alice"}'::jsonb
);

INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES (
    'b0000000-0000-0000-0000-000000000002',
    'bob@example.com',
    '{"name": "Bob"}'::jsonb
);

INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES (
    'c0000000-0000-0000-0000-000000000003',
    'charlie@example.com',
    '{"name": "Charlie"}'::jsonb
);

DO $$
DECLARE
    alice_ws_count INT;
    alice_role public.workspace_role;
    alice_slug TEXT;
BEGIN
    RAISE NOTICE '>>> [TEST 1/8] Verifying automatic personal workspace creation on signup...';

    SELECT count(*), max(wm.role), max(w.slug)
    INTO alice_ws_count, alice_role, alice_slug
    FROM public.workspace_memberships wm
    JOIN public.workspaces w ON w.id = wm.workspace_id
    WHERE wm.user_id = 'a0000000-0000-0000-0000-000000000001';

    ASSERT alice_ws_count = 1, 'Expected exactly 1 personal workspace for Alice, found ' || alice_ws_count;
    ASSERT alice_role = 'owner', 'Expected Alice to be owner of personal workspace, found ' || alice_role;
    ASSERT alice_slug LIKE 'alice-a0000000%', 'Expected deterministic collision-free slug, found ' || alice_slug;
    
    RAISE NOTICE '✓ [PASS] Automatic personal workspace created for Alice with slug: %', alice_slug;
END $$;

-- ----------------------------------------------------------------------------
-- TEST 2: Duplicate Trigger Execution (Idempotency Guard)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    alice_row auth.users%ROWTYPE;
    after_ws_count INT;
    re_result_id UUID;
BEGIN
    RAISE NOTICE '>>> [TEST 2/8] Testing trigger idempotency under repeated invocation...';

    SELECT * INTO alice_row FROM auth.users WHERE id = 'a0000000-0000-0000-0000-000000000001';
    
    -- Manually call provisioning function to simulate duplicate signup event
    re_result_id := public.provision_personal_workspace(alice_row.id, alice_row.email);

    SELECT count(*) INTO after_ws_count
    FROM public.workspace_memberships
    WHERE user_id = 'a0000000-0000-0000-0000-000000000001';

    ASSERT after_ws_count = 1, 'Idempotency failure: duplicate personal workspace created! Count: ' || after_ws_count;
    RAISE NOTICE '✓ [PASS] Idempotency guard held: duplicate invocation returned existing workspace % without creating duplicate.', re_result_id;
END $$;

-- ----------------------------------------------------------------------------
-- TEST 3: RLS Isolation — User A (Alice) cannot view or access User B (Bob)'s workspace
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    bob_ws_id UUID;
    visible_workspaces_count INT;
    can_read_bob_ws BOOLEAN;
    can_read_bob_memberships INT;
BEGIN
    RAISE NOTICE '>>> [TEST 3/8] Testing multi-tenant RLS isolation between Alice and Bob...';

    SELECT id INTO bob_ws_id FROM public.workspaces WHERE slug LIKE 'bob-b0000000%';

    -- Switch session to authenticated Alice
    SET LOCAL ROLE authenticated;
    SET LOCAL "request.jwt.claims" = '{"sub": "a0000000-0000-0000-0000-000000000001", "role": "authenticated"}';

    -- Alice selects all workspaces visible through RLS
    SELECT count(*) INTO visible_workspaces_count FROM public.workspaces;
    ASSERT visible_workspaces_count = 1, 'Alice should only see her 1 workspace, but saw ' || visible_workspaces_count;

    -- Alice directly tries to read Bob's workspace
    SELECT EXISTS (SELECT 1 FROM public.workspaces WHERE id = bob_ws_id) INTO can_read_bob_ws;
    ASSERT can_read_bob_ws = false, 'Security violation: Alice read Bob''s workspace!';

    -- Alice directly tries to read Bob's workspace memberships
    SELECT count(*) INTO can_read_bob_memberships FROM public.workspace_memberships WHERE workspace_id = bob_ws_id;
    ASSERT can_read_bob_memberships = 0, 'Security violation: Alice read Bob''s memberships!';

    -- Reset to postgres admin
    RESET ROLE;
    RAISE NOTICE '✓ [PASS] RLS isolation confirmed: Alice cannot select or detect Bob''s workspace.';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 4: Unauthorized Modification & Membership Injection Prevention
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    bob_ws_id UUID;
    updated_rows INT;
    caught_violation BOOLEAN := false;
BEGIN
    RAISE NOTICE '>>> [TEST 4/8] Testing cross-workspace modification and unauthorized membership injection...';

    SELECT id INTO bob_ws_id FROM public.workspaces WHERE slug LIKE 'bob-b0000000%';

    -- Switch to authenticated Alice
    SET LOCAL ROLE authenticated;
    SET LOCAL "request.jwt.claims" = '{"sub": "a0000000-0000-0000-0000-000000000001", "role": "authenticated"}';

    -- Alice tries to update Bob's workspace name
    UPDATE public.workspaces SET name = 'Alice Injected' WHERE id = bob_ws_id;
    GET DIAGNOSTICS updated_rows = ROW_COUNT;
    ASSERT updated_rows = 0, 'Security violation: Alice updated Bob''s workspace!';

    -- Alice tries to insert herself into Bob's workspace memberships
    BEGIN
        INSERT INTO public.workspace_memberships (workspace_id, user_id, role)
        VALUES (bob_ws_id, 'a0000000-0000-0000-0000-000000000001', 'owner');
    EXCEPTION
        WHEN insufficient_privilege OR check_violation THEN
            caught_violation := true;
    END;

    ASSERT caught_violation = true, 'Security violation: Alice inserted herself into Bob''s workspace memberships!';

    RESET ROLE;
    RAISE NOTICE '✓ [PASS] Cross-workspace modification and self-injection strictly blocked by RLS.';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 5: Role Enforcement — Member vs Owner Privileges
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    bob_ws_id UUID;
    charlie_updated_rows INT;
    caught_role_elevation BOOLEAN := false;
BEGIN
    RAISE NOTICE '>>> [TEST 5/8] Testing member vs owner permissions and role elevation...';

    SELECT id INTO bob_ws_id FROM public.workspaces WHERE slug LIKE 'bob-b0000000%';

    -- Bob invites Charlie as a regular 'member'
    INSERT INTO public.workspace_memberships (workspace_id, user_id, role)
    VALUES (bob_ws_id, 'c0000000-0000-0000-0000-000000000003', 'member');

    -- Switch session to Charlie (Member)
    SET LOCAL ROLE authenticated;
    SET LOCAL "request.jwt.claims" = '{"sub": "c0000000-0000-0000-0000-000000000003", "role": "authenticated"}';

    -- Charlie tries to update Bob's workspace (only owners permitted)
    UPDATE public.workspaces SET name = 'Charlie Defaced' WHERE id = bob_ws_id;
    GET DIAGNOSTICS charlie_updated_rows = ROW_COUNT;
    ASSERT charlie_updated_rows = 0, 'Security violation: Member updated workspace without owner role!';

    -- Charlie tries to elevate own role to 'owner'
    BEGIN
        UPDATE public.workspace_memberships
        SET role = 'owner'
        WHERE workspace_id = bob_ws_id AND user_id = 'c0000000-0000-0000-0000-000000000003';
    EXCEPTION
        WHEN insufficient_privilege OR check_violation THEN
            caught_role_elevation := true;
    END;

    -- If no exception was thrown, verify 0 rows were updated by RLS
    IF caught_role_elevation = false THEN
        GET DIAGNOSTICS charlie_updated_rows = ROW_COUNT;
        ASSERT charlie_updated_rows = 0, 'Security violation: Charlie elevated himself to owner!';
    END IF;

    RESET ROLE;
    RAISE NOTICE '✓ [PASS] Member permissions and role escalation defense verified.';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 6: Orphan Workspace Prevention Guard
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    bob_ws_id UUID;
    caught_orphan_demote BOOLEAN := false;
    caught_orphan_delete BOOLEAN := false;
BEGIN
    RAISE NOTICE '>>> [TEST 6/8] Testing orphan workspace prevention guard...';

    SELECT id INTO bob_ws_id FROM public.workspaces WHERE slug LIKE 'bob-b0000000%';

    -- Bob tries to demote himself to 'member' when he is the only owner
    BEGIN
        UPDATE public.workspace_memberships
        SET role = 'member'
        WHERE workspace_id = bob_ws_id AND user_id = 'b0000000-0000-0000-0000-000000000002';
    EXCEPTION
        WHEN OTHERS THEN
            IF SQLERRM LIKE '%A workspace must have at least one owner%' THEN
                caught_orphan_demote := true;
            END IF;
    END;

    ASSERT caught_orphan_demote = true, 'Integrity failure: Sole owner demoted themselves without error!';

    -- Bob tries to delete his own owner membership when he is the only owner
    BEGIN
        DELETE FROM public.workspace_memberships
        WHERE workspace_id = bob_ws_id AND user_id = 'b0000000-0000-0000-0000-000000000002';
    EXCEPTION
        WHEN OTHERS THEN
            IF SQLERRM LIKE '%A workspace must have at least one owner%' THEN
                caught_orphan_delete := true;
            END IF;
    END;

    ASSERT caught_orphan_delete = true, 'Integrity failure: Sole owner deleted membership leaving 0 owners!';

    RAISE NOTICE '✓ [PASS] Orphan workspace prevention trigger actively blocked owner demotion and deletion.';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 7: Atomic Workspace Creation Procedure (RPC)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    new_team_ws_id UUID;
    team_ws_owner UUID;
BEGIN
    RAISE NOTICE '>>> [TEST 7/8] Testing atomic create_workspace() RPC...';

    -- Switch to authenticated Alice
    SET LOCAL ROLE authenticated;
    SET LOCAL "request.jwt.claims" = '{"sub": "a0000000-0000-0000-0000-000000000001", "role": "authenticated"}';

    -- Alice creates a team workspace
    new_team_ws_id := public.create_workspace('Alice Team Hub', 'alice-team-hub');
    ASSERT new_team_ws_id IS NOT NULL, 'create_workspace returned NULL ID';

    -- Verify Alice was automatically assigned as owner
    SELECT user_id INTO team_ws_owner
    FROM public.workspace_memberships
    WHERE workspace_id = new_team_ws_id AND role = 'owner';

    ASSERT team_ws_owner = 'a0000000-0000-0000-0000-000000000001', 'Alice was not recorded as owner of created workspace!';

    RESET ROLE;
    RAISE NOTICE '✓ [PASS] create_workspace() procedure executed atomically in single transaction.';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 8: Function Execution Permissions (Anonymous / Public Restriction)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    caught_anon_rpc BOOLEAN := false;
BEGIN
    RAISE NOTICE '>>> [TEST 8/8] Testing anonymous RPC execution restriction...';

    -- Switch to anonymous role
    SET LOCAL ROLE anon;
    SET LOCAL "request.jwt.claims" = '{"role": "anon"}';

    BEGIN
        PERFORM public.create_workspace('Hacker Workspace', 'hacker-ws');
    EXCEPTION
        WHEN OTHERS THEN
            IF SQLERRM LIKE '%Authentication required%' OR SQLSTATE = '42501' THEN
                caught_anon_rpc := true;
            END IF;
    END;

    ASSERT caught_anon_rpc = true, 'Security failure: Anonymous user was able to execute create_workspace()!';

    RESET ROLE;
    RAISE NOTICE '✓ [PASS] Anonymous execution of sensitive SECURITY DEFINER RPC successfully restricted.';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 9: TRUNCATE Privilege Revocation & Internal RPC Lockout
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    caught_truncate BOOLEAN := false;
    caught_internal_rpc BOOLEAN := false;
BEGIN
    RAISE NOTICE '>>> [TEST 9/11] Testing TRUNCATE denial and internal RPC lockout for authenticated role...';

    SET LOCAL ROLE authenticated;
    SET LOCAL "request.jwt.claims" = '{"sub": "a0000000-0000-0000-0000-000000000001", "role": "authenticated"}';

    BEGIN
        TRUNCATE TABLE public.workspaces;
    EXCEPTION
        WHEN insufficient_privilege THEN
            caught_truncate := true;
    END;
    ASSERT caught_truncate = true, 'Security violation: authenticated role was able to TRUNCATE workspaces!';

    BEGIN
        PERFORM public.provision_personal_workspace('b0000000-0000-0000-0000-000000000002', 'bob@example.com');
    EXCEPTION
        WHEN insufficient_privilege THEN
            caught_internal_rpc := true;
    END;
    ASSERT caught_internal_rpc = true, 'Security violation: authenticated role executed provision_personal_workspace!';

    RESET ROLE;
    RAISE NOTICE '✓ [PASS] TRUNCATE and internal provisioning RPC strictly blocked for authenticated users.';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 10: Cross-Tenant Foreign Key Oracle Prevention & Remaining Table Isolation
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    alice_ws_id UUID;
    bob_ws_id UUID;
    bob_folder_id UUID;
    bob_thread_id UUID;
    caught_cross_fk_page BOOLEAN := false;
    caught_cross_fk_msg BOOLEAN := false;
    visible_widgets INT;
    visible_snapshots INT;
BEGIN
    RAISE NOTICE '>>> [TEST 10/11] Testing cross-tenant FK injection and isolation on widgets/snapshots/ai/knowledge...';

    SELECT id INTO alice_ws_id FROM public.workspaces WHERE slug LIKE 'alice-a0000000%';
    SELECT id INTO bob_ws_id FROM public.workspaces WHERE slug LIKE 'bob-b0000000%';

    INSERT INTO public.knowledge_folders (workspace_id, created_by, name)
    VALUES (bob_ws_id, 'b0000000-0000-0000-0000-000000000002', 'Bob Secret Folder')
    RETURNING id INTO bob_folder_id;

    INSERT INTO public.ai_threads (workspace_id, created_by, title)
    VALUES (bob_ws_id, 'b0000000-0000-0000-0000-000000000002', 'Bob Secret Thread')
    RETURNING id INTO bob_thread_id;

    INSERT INTO public.dashboard_widgets (workspace_id, created_by, title, widget_type)
    VALUES (bob_ws_id, 'b0000000-0000-0000-0000-000000000002', 'Bob KPI', 'kpi');

    INSERT INTO public.workspace_metric_snapshots (workspace_id, metric_key, period_label, value)
    VALUES (bob_ws_id, 'sync_and_queries', 'Jan', 100);

    SET LOCAL ROLE authenticated;
    SET LOCAL "request.jwt.claims" = '{"sub": "a0000000-0000-0000-0000-000000000001", "role": "authenticated"}';

    SELECT count(*) INTO visible_widgets FROM public.dashboard_widgets WHERE workspace_id = bob_ws_id;
    ASSERT visible_widgets = 0, 'Security violation: Alice read Bob''s dashboard_widgets!';

    SELECT count(*) INTO visible_snapshots FROM public.workspace_metric_snapshots WHERE workspace_id = bob_ws_id;
    ASSERT visible_snapshots = 0, 'Security violation: Alice read Bob''s metric snapshots!';

    BEGIN
        INSERT INTO public.knowledge_pages (workspace_id, created_by, folder_id, title)
        VALUES (alice_ws_id, 'a0000000-0000-0000-0000-000000000001', bob_folder_id, 'Cross-tenant probe');
    EXCEPTION
        WHEN foreign_key_violation THEN
            caught_cross_fk_page := true;
    END;
    ASSERT caught_cross_fk_page = true, 'Security violation: Alice linked a page to Bob''s folder!';

    BEGIN
        INSERT INTO public.ai_messages (workspace_id, thread_id, role, content)
        VALUES (alice_ws_id, bob_thread_id, 'user', 'Cross-tenant probe');
    EXCEPTION
        WHEN foreign_key_violation THEN
            caught_cross_fk_msg := true;
    END;
    ASSERT caught_cross_fk_msg = true, 'Security violation: Alice injected a message into Bob''s thread!';

    RESET ROLE;
    RAISE NOTICE '✓ [PASS] Composite FKs and RLS blocked cross-tenant references and reads across all tables.';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 11: Workspace AI Credentials Isolation & Owner-Only Write Enforcement
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    bob_ws_id UUID;
    caught_member_write BOOLEAN := false;
    alice_visible_creds INT;
BEGIN
    RAISE NOTICE '>>> [TEST 11/11] Testing workspace_ai_credentials RLS (owner-only writes, no cross-tenant reads)...';

    SELECT id INTO bob_ws_id FROM public.workspaces WHERE slug LIKE 'bob-b0000000%';

    INSERT INTO public.workspace_ai_credentials (workspace_id, updated_by, provider_id, encrypted_key, key_hint)
    VALUES (bob_ws_id, 'b0000000-0000-0000-0000-000000000002', 'openai', 'enc:v1:00112233445566778899aabb:00112233445566778899aabbccddeeff:deadbeef', 'sk-ab••••cdef');

    -- Charlie (member of Bob's workspace) cannot insert/update credentials
    SET LOCAL ROLE authenticated;
    SET LOCAL "request.jwt.claims" = '{"sub": "c0000000-0000-0000-0000-000000000003", "role": "authenticated"}';

    BEGIN
        INSERT INTO public.workspace_ai_credentials (workspace_id, updated_by, provider_id, encrypted_key, key_hint)
        VALUES (bob_ws_id, 'c0000000-0000-0000-0000-000000000003', 'anthropic', 'enc:v1:00112233445566778899aabb:00112233445566778899aabbccddeeff:deadbeef', 'sk-an••••1234');
    EXCEPTION
        WHEN insufficient_privilege OR check_violation THEN
            caught_member_write := true;
    END;
    ASSERT caught_member_write = true, 'Security violation: Non-owner member inserted AI credentials!';

    -- Alice (outside Bob's workspace) sees 0 credentials
    SET LOCAL "request.jwt.claims" = '{"sub": "a0000000-0000-0000-0000-000000000001", "role": "authenticated"}';
    SELECT count(*) INTO alice_visible_creds FROM public.workspace_ai_credentials WHERE workspace_id = bob_ws_id;
    ASSERT alice_visible_creds = 0, 'Security violation: Alice read Bob''s AI credentials!';

    RESET ROLE;
    RAISE NOTICE '✓ [PASS] workspace_ai_credentials RLS enforced owner-only writes and strict tenant isolation.';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 12: Explicit anon & authenticated RLS + RPC Isolation for AI Credits
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    alice_ws_id UUID;
    bob_ws_id UUID;
    anon_visible_ws INT;
    anon_visible_balances INT;
    anon_visible_ledger INT;
    anon_visible_executions INT;
    anon_visible_creds INT;
    alice_visible_bob_balances INT;
    alice_visible_bob_ledger INT;
    alice_visible_bob_exec INT;
    alice_own_balances INT;
    caught_anon_write BOOLEAN := false;
    caught_auth_balance_write BOOLEAN := false;
    caught_auth_ledger_write BOOLEAN := false;
    caught_auth_res_read BOOLEAN := false;
    caught_anon_rpc BOOLEAN := false;
    caught_auth_rpc BOOLEAN := false;
    bob_exec_id UUID := gen_random_uuid();
BEGIN
    RAISE NOTICE '>>> [TEST 12/12] Testing explicit anon & authenticated permissions on AI Credits tables and RPCs...';

    SELECT id INTO alice_ws_id FROM public.workspaces WHERE slug LIKE 'alice-a0000000%';
    SELECT id INTO bob_ws_id FROM public.workspaces WHERE slug LIKE 'bob-b0000000%';

    -- Seed credits & usage execution as service/admin for Alice & Bob
    PERFORM public.grant_or_adjust_ai_credits(
        alice_ws_id, 'a0000000-0000-0000-0000-000000000001', 'grant', 5000000, 'rls-test-alice', NULL, '{}'::jsonb
    );
    PERFORM public.grant_or_adjust_ai_credits(
        bob_ws_id, 'b0000000-0000-0000-0000-000000000002', 'grant', 8000000, 'rls-test-bob', NULL, '{}'::jsonb
    );

    INSERT INTO public.ai_usage_executions (
        id, workspace_id, user_id, provider_id, model_id, funding_mode, status, final_credit_charge_microcredits
    ) VALUES (
        bob_exec_id, bob_ws_id, 'b0000000-0000-0000-0000-000000000002', 'openai', 'gpt-4o', 'kogsync_credits', 'completed', 1000
    );

    -- 1. Verify anon role has zero read/write access and zero RPC execute access
    SET LOCAL ROLE anon;
    BEGIN
        SELECT count(*) INTO anon_visible_ws FROM public.workspaces;
        ASSERT anon_visible_ws = 0, 'Security violation: anon saw workspaces!';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        SELECT count(*) INTO anon_visible_balances FROM public.workspace_credit_balances;
        ASSERT anon_visible_balances = 0, 'Security violation: anon saw workspace_credit_balances!';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        SELECT count(*) INTO anon_visible_ledger FROM public.ai_credit_ledger;
        ASSERT anon_visible_ledger = 0, 'Security violation: anon saw ai_credit_ledger!';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        SELECT count(*) INTO anon_visible_executions FROM public.ai_usage_executions;
        ASSERT anon_visible_executions = 0, 'Security violation: anon saw ai_usage_executions!';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        SELECT count(*) INTO anon_visible_creds FROM public.workspace_ai_credentials;
        ASSERT anon_visible_creds = 0, 'Security violation: anon saw workspace_ai_credentials!';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    BEGIN
        INSERT INTO public.workspace_credit_balances (workspace_id, available_credits)
        VALUES (alice_ws_id, 999999);
    EXCEPTION WHEN insufficient_privilege THEN
        caught_anon_write := true;
    END;
    ASSERT caught_anon_write = true, 'Security violation: anon inserted into workspace_credit_balances!';

    BEGIN
        PERFORM public.reserve_ai_credits(
            alice_ws_id, 'a0000000-0000-0000-0000-000000000001', gen_random_uuid(), 'anon-probe', 'openai', 'gpt-4o', 1000
        );
    EXCEPTION WHEN insufficient_privilege THEN
        caught_anon_rpc := true;
    END;
    ASSERT caught_anon_rpc = true, 'Security violation: anon executed reserve_ai_credits!';

    -- 2. Verify authenticated role (Alice) can read own balance, cannot read Bob's, cannot mutate balances/ledger, cannot call credit RPCs
    SET LOCAL ROLE authenticated;
    SET LOCAL "request.jwt.claims" = '{"sub": "a0000000-0000-0000-0000-000000000001", "role": "authenticated"}';

    SELECT count(*) INTO alice_own_balances FROM public.workspace_credit_balances WHERE workspace_id = alice_ws_id;
    ASSERT alice_own_balances = 1, 'Expected Alice to read her own workspace_credit_balances row!';

    SELECT count(*) INTO alice_visible_bob_balances FROM public.workspace_credit_balances WHERE workspace_id = bob_ws_id;
    SELECT count(*) INTO alice_visible_bob_ledger FROM public.ai_credit_ledger WHERE workspace_id = bob_ws_id;
    SELECT count(*) INTO alice_visible_bob_exec FROM public.ai_usage_executions WHERE workspace_id = bob_ws_id;

    ASSERT alice_visible_bob_balances = 0, 'Security violation: Alice read Bob''s credit balance!';
    ASSERT alice_visible_bob_ledger = 0, 'Security violation: Alice read Bob''s credit ledger!';
    ASSERT alice_visible_bob_exec = 0, 'Security violation: Alice read Bob''s AI usage executions!';

    BEGIN
        UPDATE public.workspace_credit_balances SET available_credits = 999999999 WHERE workspace_id = alice_ws_id;
    EXCEPTION WHEN insufficient_privilege THEN
        caught_auth_balance_write := true;
    END;
    ASSERT caught_auth_balance_write = true, 'Security violation: authenticated user updated workspace_credit_balances!';

    BEGIN
        INSERT INTO public.ai_credit_ledger (
            workspace_id, entry_type, available_delta, reserved_delta, balance_after, reserved_after, idempotency_key
        ) VALUES (
            alice_ws_id, 'grant', 999999, 0, 999999, 0, 'forged-grant'
        );
    EXCEPTION WHEN insufficient_privilege THEN
        caught_auth_ledger_write := true;
    END;
    ASSERT caught_auth_ledger_write = true, 'Security violation: authenticated user inserted into ai_credit_ledger!';

    BEGIN
        SELECT count(*) INTO anon_visible_ws FROM public.ai_credit_reservations;
        ASSERT anon_visible_ws = 0, 'Security violation: authenticated user read ai_credit_reservations!';
        caught_auth_res_read := true;
    EXCEPTION WHEN insufficient_privilege THEN
        caught_auth_res_read := true;
    END;
    ASSERT caught_auth_res_read = true, 'Security violation: authenticated user selected from ai_credit_reservations!';

    BEGIN
        PERFORM public.grant_or_adjust_ai_credits(
            alice_ws_id, 'a0000000-0000-0000-0000-000000000001', 'grant', 9999999, 'forged-rpc', NULL, '{}'::jsonb
        );
    EXCEPTION WHEN insufficient_privilege THEN
        caught_auth_rpc := true;
    END;
    ASSERT caught_auth_rpc = true, 'Security violation: authenticated user executed grant_or_adjust_ai_credits!';

    RESET ROLE;
    RAISE NOTICE '✓ [PASS] Explicit anon & authenticated RLS + RPC isolation verified for all AI Credits primitives.';
END $$;

-- TEST 13: Owner-only AI credentials, cross-tenant lock RPC denial, and created_by spoofing prevention
DO $$
DECLARE
    alice_ws_id UUID;
    bob_ws_id UUID;
    bob_id UUID := 'b0000000-0000-0000-0000-000000000002';
    alice_id UUID := 'a0000000-0000-0000-0000-000000000001';
    cred_count INT;
    lock_ok BOOLEAN;
    caught_spoof BOOLEAN := false;
BEGIN
    SELECT workspace_id INTO alice_ws_id
    FROM public.workspace_memberships
    WHERE user_id = alice_id AND role = 'owner'
    LIMIT 1;
    SELECT workspace_id INTO bob_ws_id
    FROM public.workspace_memberships
    WHERE user_id = bob_id AND role = 'owner'
    LIMIT 1;

    -- Add Bob as a non-owner member of Alice's workspace and seed an AI credential
    INSERT INTO public.workspace_memberships (workspace_id, user_id, role)
    VALUES (alice_ws_id, bob_id, 'member')
    ON CONFLICT (workspace_id, user_id) DO NOTHING;

    INSERT INTO public.workspace_ai_credentials (workspace_id, updated_by, provider_id, encrypted_key, key_hint)
    VALUES (alice_ws_id, alice_id, 'openai', repeat('a', 48), 'sk-...1234');

    -- Act as Bob (member of Alice's workspace)
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', bob_id, 'role', 'authenticated')::text, true);

    -- Bob (member) must NOT see Alice's encrypted AI credentials
    SELECT count(*) INTO cred_count FROM public.workspace_ai_credentials WHERE workspace_id = alice_ws_id;
    ASSERT cred_count = 0, 'Security violation: non-owner member read workspace_ai_credentials!';

    -- Bob must NOT acquire refresh/sync locks on Alice's workspace
    SELECT public.acquire_integration_refresh_lock(alice_ws_id, 'gmail', 'evil-lock', 30) INTO lock_ok;
    ASSERT lock_ok = false, 'Security violation: non-owner acquired integration refresh lock!';

    SELECT public.acquire_integration_sync_lock(alice_ws_id, 'gmail', 90) INTO lock_ok;
    ASSERT lock_ok = false, 'Security violation: non-owner acquired integration sync lock!';

    -- Bob must NOT spoof created_by = Alice's UUID when inserting ai_threads
    BEGIN
        INSERT INTO public.ai_threads (workspace_id, created_by, title)
        VALUES (alice_ws_id, alice_id, 'Spoofed thread');
    EXCEPTION WHEN insufficient_privilege THEN
        caught_spoof := true;
    END;
    ASSERT caught_spoof = true, 'Security violation: member spoofed created_by on ai_threads!';

    RESET ROLE;
    RAISE NOTICE '✓ [PASS] Owner-only AI credentials, lock RPC isolation, and created_by anti-spoofing verified.';
END $$;

-- Clean rollback ensures test execution leaves database in clean state
ROLLBACK;
