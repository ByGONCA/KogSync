-- Add Notion-style page icon and cover_url to knowledge_pages
ALTER TABLE public.knowledge_pages
  ADD COLUMN IF NOT EXISTS icon TEXT CHECK (icon IS NULL OR char_length(icon) <= 32),
  ADD COLUMN IF NOT EXISTS cover_url TEXT CHECK (cover_url IS NULL OR char_length(cover_url) <= 500);
