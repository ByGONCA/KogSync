-- Covering indexes for composite cross-tenant Foreign Keys
CREATE INDEX IF NOT EXISTS idx_ai_messages_thread_ws ON public.ai_messages(thread_id, workspace_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_folders_parent_ws ON public.knowledge_folders(parent_id, workspace_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_pages_folder_ws ON public.knowledge_pages(folder_id, workspace_id);
