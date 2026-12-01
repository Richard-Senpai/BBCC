-- ============================================================
-- BBCCILEIFE — Migration 009: Course Embed & Code Snippet Blocks
-- 1. Expands course_blocks.type CHECK constraint to allow
--    'embed' and 'code' alongside existing block types.
-- 2. Existing lessons, blocks, RLS policies, confirm_block(),
--    and complete_lesson() continue working unchanged.
-- Run this in the Supabase SQL Editor.
-- ============================================================

DO $$
DECLARE
  v_constraint_name text;
BEGIN
  -- Find any existing CHECK constraint on public.course_blocks that constrains the "type" column
  FOR v_constraint_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'course_blocks'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%type%'
  LOOP
    EXECUTE format('ALTER TABLE public.course_blocks DROP CONSTRAINT %I', v_constraint_name);
  END LOOP;
END;
$$;

ALTER TABLE public.course_blocks
  ADD CONSTRAINT course_blocks_type_check
  CHECK (type IN ('rich_text', 'image_text', 'image', 'video', 'link', 'embed', 'code'));
