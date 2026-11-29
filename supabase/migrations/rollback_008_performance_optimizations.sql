-- ============================================================
-- ROLLBACK MIGRATION 008: REVERSE PERFORMANCE OPTIMIZATIONS
-- Run this in the Supabase SQL Editor if you ever need to revert
-- ============================================================

-- Drop indexes created in migration 008
DROP INDEX IF EXISTS public.idx_challenge_days_challenge_id;
DROP INDEX IF EXISTS public.idx_challenge_days_challenge_day;
DROP INDEX IF EXISTS public.idx_activities_challenge_day_id;
DROP INDEX IF EXISTS public.idx_activities_day_sort;
DROP INDEX IF EXISTS public.idx_completions_user_id;
DROP INDEX IF EXISTS public.idx_completions_challenge_day_id;
DROP INDEX IF EXISTS public.idx_completions_user_day;
DROP INDEX IF EXISTS public.idx_completions_completed_at;
DROP INDEX IF EXISTS public.idx_activity_completions_user_id;
DROP INDEX IF EXISTS public.idx_activity_completions_activity_id;
DROP INDEX IF EXISTS public.idx_activity_completions_user_act;
DROP INDEX IF EXISTS public.idx_activity_completions_act_user;
DROP INDEX IF EXISTS public.idx_activity_completions_completed_at;
DROP INDEX IF EXISTS public.idx_challenge_enrollments_user_chal_status;
DROP INDEX IF EXISTS public.idx_messages_created_at;
DROP INDEX IF EXISTS public.idx_messages_user_id;
DROP INDEX IF EXISTS public.idx_announcements_created_at;
DROP INDEX IF EXISTS public.idx_notes_user_day;
DROP INDEX IF EXISTS public.idx_course_member_state_user;
DROP INDEX IF EXISTS public.idx_course_lesson_completions_user_lesson;
DROP INDEX IF EXISTS public.idx_course_block_confirmations_user_block;

-- Restore 003 get_leaderboard
CREATE OR REPLACE FUNCTION public.get_leaderboard(target_challenge_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_caller_id uuid;
  v_challenge_id uuid;
  v_type text;
  v_mode text;
  v_result jsonb;
  v_total_ranked int;
  v_my_rank int := NULL;
  v_my_total_activities int := 0;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Access denied: Must be authenticated';
  END IF;

  IF target_challenge_id IS NOT NULL THEN
    v_challenge_id := target_challenge_id;
  ELSE
    SELECT id INTO v_challenge_id
    FROM public.challenges_with_status
    WHERE status = 'active'
    ORDER BY start_date DESC
    LIMIT 1;

    IF v_challenge_id IS NULL THEN
      SELECT id INTO v_challenge_id
      FROM public.challenges
      WHERE type = 'daily'
      ORDER BY start_date DESC
      LIMIT 1;
    END IF;
  END IF;

  IF v_challenge_id IS NULL THEN
    RETURN jsonb_build_object(
      'members', '[]'::jsonb,
      'total_ranked_members', 0,
      'my_rank', NULL,
      'my_total_activities', 0
    );
  END IF;

  SELECT type INTO v_type FROM public.challenges WHERE id = v_challenge_id;
  IF v_type = 'course' THEN
    RETURN jsonb_build_object(
      'members', '[]'::jsonb,
      'total_ranked_members', 0,
      'my_rank', NULL,
      'my_total_activities', 0
    );
  END IF;

  IF NOT public.can_access_challenge(v_challenge_id) THEN
    RAISE EXCEPTION 'Access denied: You do not have access to this challenge';
  END IF;

  SELECT enrollment_mode INTO v_mode
  FROM public.challenges
  WHERE id = v_challenge_id;

  WITH eligible_members AS (
    SELECT p.id, p.full_name, p.avatar_url, p.display_tag, p.role
    FROM public.profiles p
    WHERE p.status = 'approved'
      AND (
        COALESCE(v_mode, 'open') = 'open'
        OR EXISTS (
          SELECT 1 FROM public.challenge_enrollments ce
          WHERE ce.challenge_id = v_challenge_id
            AND ce.user_id = p.id
            AND ce.status = 'approved'
        )
      )
  ),
  member_counts AS (
    SELECT
      em.id AS user_id,
      em.full_name,
      em.avatar_url,
      em.display_tag,
      em.role,
      COUNT(ac.id)::int AS total_activities
    FROM eligible_members em
    LEFT JOIN public.activity_completions ac ON ac.user_id = em.id
    LEFT JOIN public.activities a ON a.id = ac.activity_id
    LEFT JOIN public.challenge_days cd ON cd.id = a.challenge_day_id AND cd.challenge_id = v_challenge_id
    GROUP BY em.id, em.full_name, em.avatar_url, em.display_tag, em.role
  ),
  ranked AS (
    SELECT
      mc.*,
      DENSE_RANK() OVER (ORDER BY mc.total_activities DESC, mc.full_name ASC) AS rank
    FROM member_counts mc
  )
  SELECT
    COUNT(*)::int,
    MAX(CASE WHEN user_id = v_caller_id THEN rank END),
    COALESCE(MAX(CASE WHEN user_id = v_caller_id THEN total_activities END), 0),
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', r.user_id,
          'user_id', r.user_id,
          'rank', r.rank,
          'total_activities', r.total_activities,
          'full_name', r.full_name,
          'avatar_url', r.avatar_url,
          'display_tag', r.display_tag,
          'role', r.role
        ) ORDER BY r.rank ASC, r.full_name ASC
      ) FILTER (WHERE r.rank <= 6),
      '[]'::jsonb
    )
  INTO v_total_ranked, v_my_rank, v_my_total_activities, v_result
  FROM ranked r;

  RETURN jsonb_build_object(
    'members', v_result,
    'total_ranked_members', COALESCE(v_total_ranked, 0),
    'my_rank', v_my_rank,
    'my_total_activities', v_my_total_activities
  );
END;
$$;
