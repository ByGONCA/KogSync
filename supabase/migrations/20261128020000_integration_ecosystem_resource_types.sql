-- ============================================================================
-- Extend workspace_integration_items.resource_type for full integration ecosystem
-- ============================================================================

ALTER TABLE public.workspace_integration_items
  DROP CONSTRAINT IF EXISTS workspace_integration_items_resource_type_check;

ALTER TABLE public.workspace_integration_items
  ADD CONSTRAINT workspace_integration_items_resource_type_check
  CHECK (
    resource_type IN (
      'email_thread',
      'calendar_event',
      'meeting',
      'chat_message',
      'document',
      'spreadsheet',
      'issue',
      'pull_request',
      'task',
      'design',
      'analytics',
      'transaction',
      'order',
      'invoice',
      'webhook_event'
    )
  );
