-- ============================================================
-- MIGRATION 008: PERFORMANCE OPTIMIZATIONS & RLS ACCELERATION
-- 
-- 1. Foreign Key & Filter Indexes for Fast RLS & Aggregations
-- 2. Mark Helper Functions STABLE with (SELECT auth.uid()) Memoization
-- 3. Rewrite RLS Policies to Evaluate (SELECT auth.uid()) Once per Query
-- 4. Set-Based Window Aggregation for get_leaderboard
-- ============================================================

-- ─────────────────────────────────────────────────────────────
-- 1. INDEXES ON FOREIGN KEYS, RLS COLUMNS, AND SORT COLUMNS
-- ─────────────────────────────────────────────────────────────

-- challenge_days: challenge_id and composite for day lookup
CREATE INDEX IF NOT EXISTS idx_challenge_days_challenge_id
  ON public.challenge_days(challenge_id);

CREATE INDEX IF NOT EXISTS idx_challenge_days_challenge_day
  ON public.challenge_days(challenge_id, day_number);

-- activities: challenge_day_id foreign key and sort order
CREATE INDEX IF NOT EXISTS idx_activities_challenge_day_id
  ON public.activities(challenge_day_id);

CREATE INDEX IF NOT EXISTS idx_activities_day_sort
  ON public.activities(challenge_day_id, sort_order);

-- completions: user_id, challenge_day_id, and completed_at
CREATE INDEX IF NOT EXISTS idx_completions_user_id
  ON public.completions(user_id);

CREATE INDEX IF NOT EXISTS idx_completions_challenge_day_id
  ON public.completions(challenge_day_id);

CREATE INDEX IF NOT EXISTS idx_completions_user_day
  ON public.completions(user_id, challenge_day_id);

CREATE INDEX IF NOT EXISTS idx_completions_completed_at
  ON public.completions(completed_at);

-- activity_completions: user_id, activity_id, and completed_at
CREATE INDEX IF NOT EXISTS idx_activity_completions_user_id
  ON public.activity_completions(user_id);

CREATE INDEX IF NOT EXISTS idx_activity_completions_activity_id
  ON public.activity_completions(activity_id);

CREATE INDEX IF NOT EXISTS idx_activity_completions_user_act
  ON public.activity_completions(user_id, activity_id);

CREATE INDEX IF NOT EXISTS idx_activity_completions_act_user
  ON public.activity_completions(activity_id, user_id);

CREATE INDEX IF NOT EXISTS idx_activity_completions_completed_at
  ON public.activity_completions(completed_at);

-- challenge_enrollments: composite for fast member status verification
CREATE INDEX IF NOT EXISTS idx_challenge_enrollments_user_chal_status
  ON public.challenge_enrollments(user_id, challenge_id, status);

-- messages: created_at sort and user_id foreign key
CREATE INDEX IF NOT EXISTS idx_messages_created_at
  ON public.messages(created_at ASC);

CREATE INDEX IF NOT EXISTS idx_messages_user_id
  ON public.messages(user_id);

-- announcements: created_at desc for unread badge count
CREATE INDEX IF NOT EXISTS idx_announcements_created_at
  ON public.announcements(created_at DESC);

-- notes: user_id and challenge_day_id
CREATE INDEX IF NOT EXISTS idx_notes_user_day
  ON public.notes(user_id, challenge_day_id);

-- course tables: member state and completion composites
CREATE INDEX IF NOT EXISTS idx_course_member_state_user
  ON public.course_member_state(user_id);

CREATE INDEX IF NOT EXISTS idx_course_lesson_completions_user_lesson
  ON public.course_lesson_completions(user_id, lesson_id);

CREATE INDEX IF NOT EXISTS idx_course_block_confirmations_user_block
  ON public.course_block_confirmations(user_id, block_id);

-- ─────────────────────────────────────────────────────────────
-- 2. MARK HELPER FUNCTIONS AS STABLE WITH AUTH MEMOIZATION
-- ─────────────────────────────────────────────────────────────

-- 2A. is_admin()
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid()) AND role = 'admin'
  );
$$;

-- 2B. can_access_challenge(target_challenge_id uuid)
CREATE OR REPLACE FUNCTION public.can_access_challenge(target_challenge_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_profile_role text;
  v_profile_status text;
  v_mode text;
  v_enroll_status text;
BEGIN
  IF target_challenge_id IS NULL THEN
    RETURN false;
  END IF;

  v_user_id := (SELECT auth.uid());
  IF v_user_id IS NULL THEN
    RETURN false;
  END IF;

  -- 1. Read profile
  SELECT role, status INTO v_profile_role, v_profile_status
  FROM public.profiles
  WHERE id = v_user_id;

  -- Admin always has access
  IF v_profile_role = 'admin' THEN
    RETURN true;
  END IF;

  -- Account-level approval check: only approved members can enter any challenge
  IF v_profile_status != 'approved' THEN
    RETURN false;
  END IF;

  -- 2. Read challenge enrollment mode
  SELECT enrollment_mode INTO v_mode
  FROM public.challenges
  WHERE id = target_challenge_id;

  -- If challenge is open (or default): member has access
  IF v_mode IS NULL OR v_mode = 'open' THEN
    RETURN true;
  END IF;

  -- 3. If approval mode: must have status = 'approved' in challenge_enrollments
  IF v_mode = 'approval' THEN
    SELECT status INTO v_enroll_status
    FROM public.challenge_enrollments
    WHERE challenge_id = target_challenge_id AND user_id = v_user_id;

    RETURN (v_enroll_status = 'approved');
  END IF;

  RETURN false;
END;
$$;

-- 2C. can_access_course(target_challenge_id uuid)
CREATE OR REPLACE FUNCTION public.can_access_course(target_challenge_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_profile_role text;
  v_profile_status text;
  v_is_published boolean;
  v_mode text;
  v_enroll_status text;
  v_access_mode text;
  v_access_end_date date;
  v_access_days int;
  v_timezone text;
  v_started_at timestamptz;
  v_override_until timestamptz;
  v_now timestamptz := now();
  v_tz text;
  v_expiry_ts timestamptz;
BEGIN
  IF target_challenge_id IS NULL THEN
    RETURN false;
  END IF;

  v_user_id := (SELECT auth.uid());
  IF v_user_id IS NULL THEN
    RETURN false;
  END IF;

  -- 1. Read profile
  SELECT role, status INTO v_profile_role, v_profile_status
  FROM public.profiles
  WHERE id = v_user_id;

  IF v_profile_role = 'admin' THEN
    RETURN true;
  END IF;

  IF v_profile_status != 'approved' THEN
    RETURN false;
  END IF;

  -- 2. Read course challenge configuration
  SELECT
    is_published,
    enrollment_mode,
    access_mode,
    access_end_date,
    access_days,
    timezone
  INTO
    v_is_published,
    v_mode,
    v_access_mode,
    v_access_end_date,
    v_access_days,
    v_timezone
  FROM public.challenges
  WHERE id = target_challenge_id AND type = 'course';

  IF v_is_published IS NOT TRUE THEN
    RETURN false;
  END IF;

  -- 3. Enrollment check
  IF v_mode = 'approval' THEN
    SELECT status INTO v_enroll_status
    FROM public.challenge_enrollments
    WHERE challenge_id = target_challenge_id AND user_id = v_user_id;

    IF v_enroll_status != 'approved' THEN
      RETURN false;
    END IF;
  END IF;

  -- 4. Expiry evaluation
  v_tz := COALESCE(v_timezone, 'Africa/Lagos');

  SELECT started_at, access_override_until
  INTO v_started_at, v_override_until
  FROM public.course_member_state
  WHERE challenge_id = target_challenge_id AND user_id = v_user_id;

  IF v_override_until IS NOT NULL THEN
    RETURN (v_now <= v_override_until);
  END IF;

  IF v_access_mode IS NULL OR v_access_mode = 'unlimited' THEN
    RETURN true;
  ELSIF v_access_mode = 'fixed_end' THEN
    IF v_access_end_date IS NULL THEN
      RETURN true;
    END IF;
    v_expiry_ts := (v_access_end_date + INTERVAL '1 day')::timestamp AT TIME ZONE v_tz;
    RETURN (v_now < v_expiry_ts);
  ELSIF v_access_mode = 'per_member_days' THEN
    IF v_started_at IS NULL THEN
      RETURN true;
    END IF;
    IF v_access_days IS NULL OR v_access_days <= 0 THEN
      RETURN true;
    END IF;
    v_expiry_ts := v_started_at + (v_access_days * INTERVAL '1 day');
    RETURN (v_now < v_expiry_ts);
  END IF;

  RETURN true;
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 3. REWRITE RLS POLICIES TO EVALUATE (SELECT auth.uid()) ONCE
-- ─────────────────────────────────────────────────────────────

-- 3A. profiles
DROP POLICY IF EXISTS "profiles_select" ON public.profiles;
CREATE POLICY "profiles_select" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS "profiles_insert" ON public.profiles;
CREATE POLICY "profiles_insert" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS "profiles_update" ON public.profiles;
CREATE POLICY "profiles_update" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()) OR (SELECT public.is_admin()))
  WITH CHECK (id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

-- 3B. completions
DROP POLICY IF EXISTS "completions_select" ON public.completions;
CREATE POLICY "completions_select" ON public.completions
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS "completions_insert" ON public.completions;
CREATE POLICY "completions_insert" ON public.completions
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS "completions_delete" ON public.completions;
CREATE POLICY "completions_delete" ON public.completions
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

-- 3C. activity_completions
DROP POLICY IF EXISTS "activity_completions_select" ON public.activity_completions;
CREATE POLICY "activity_completions_select" ON public.activity_completions
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS "activity_completions_insert" ON public.activity_completions;
CREATE POLICY "activity_completions_insert" ON public.activity_completions
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS "activity_completions_delete" ON public.activity_completions;
CREATE POLICY "activity_completions_delete" ON public.activity_completions
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

-- 3D. notes
DROP POLICY IF EXISTS "notes_select" ON public.notes;
CREATE POLICY "notes_select" ON public.notes
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS "notes_insert" ON public.notes;
CREATE POLICY "notes_insert" ON public.notes
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS "notes_update" ON public.notes;
CREATE POLICY "notes_update" ON public.notes
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()))
  WITH CHECK (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS "notes_delete" ON public.notes;
CREATE POLICY "notes_delete" ON public.notes
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

-- 3E. challenge_enrollments
DROP POLICY IF EXISTS "challenge_enrollments_select" ON public.challenge_enrollments;
CREATE POLICY "challenge_enrollments_select" ON public.challenge_enrollments
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS "challenge_enrollments_insert" ON public.challenge_enrollments;
CREATE POLICY "challenge_enrollments_insert" ON public.challenge_enrollments
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.is_admin()) OR (
      user_id = (SELECT auth.uid())
      AND status = 'pending'
      AND EXISTS (
        SELECT 1 FROM public.challenges c
        WHERE c.id = challenge_enrollments.challenge_id
          AND c.enrollment_mode = 'approval'
          AND (
            (c.type = 'daily' AND (CURRENT_TIMESTAMP AT TIME ZONE COALESCE(c.timezone, 'Africa/Lagos'))::date <= (c.start_date + (c.duration_days - 1) * INTERVAL '1 day')::date)
            OR
            (c.type = 'course' AND c.is_published = true AND (c.access_mode != 'fixed_end' OR c.access_end_date IS NULL OR (CURRENT_TIMESTAMP AT TIME ZONE COALESCE(c.timezone, 'Africa/Lagos'))::date <= c.access_end_date))
          )
      )
    )
  );

-- 3F. course_member_state
DROP POLICY IF EXISTS "course_member_state_select" ON public.course_member_state;
CREATE POLICY "course_member_state_select" ON public.course_member_state
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

-- 3G. course_lesson_completions
DROP POLICY IF EXISTS "course_lesson_completions_select" ON public.course_lesson_completions;
CREATE POLICY "course_lesson_completions_select" ON public.course_lesson_completions
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

-- 3H. course_block_confirmations
DROP POLICY IF EXISTS "course_block_confirmations_select" ON public.course_block_confirmations;
CREATE POLICY "course_block_confirmations_select" ON public.course_block_confirmations
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

-- ─────────────────────────────────────────────────────────────
-- 4. SET-BASED WINDOW AGGREGATION FOR get_leaderboard
-- ─────────────────────────────────────────────────────────────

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
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Access denied: Must be authenticated';
  END IF;

  -- 1. Resolve challenge ID: passed parameter or active daily challenge or latest daily challenge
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

  -- 2. Ensure target is daily challenge
  SELECT type INTO v_type FROM public.challenges WHERE id = v_challenge_id;
  IF v_type = 'course' THEN
    RETURN jsonb_build_object(
      'members', '[]'::jsonb,
      'total_ranked_members', 0,
      'my_rank', NULL,
      'my_total_activities', 0
    );
  END IF;

  -- 3. Access verification
  IF NOT public.can_access_challenge(v_challenge_id) THEN
    RAISE EXCEPTION 'Access denied: You do not have access to this challenge';
  END IF;

  SELECT enrollment_mode INTO v_mode
  FROM public.challenges
  WHERE id = v_challenge_id;

  -- 4. Single Set-Based Window Aggregation
  WITH eligible_members AS (
    SELECT p.id AS user_id, p.full_name, p.avatar_url, p.display_tag, p.role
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
  member_activity_counts AS (
    SELECT
      ac.user_id,
      COUNT(ac.id)::int AS total_activities
    FROM public.activity_completions ac
    JOIN public.activities a ON a.id = ac.activity_id
    JOIN public.challenge_days cd ON cd.id = a.challenge_day_id AND cd.challenge_id = v_challenge_id
    GROUP BY ac.user_id
  ),
  member_metrics AS (
    SELECT
      em.user_id,
      em.full_name,
      em.avatar_url,
      em.display_tag,
      em.role,
      COALESCE(mac.total_activities, 0) AS total_activities
    FROM eligible_members em
    LEFT JOIN member_activity_counts mac ON mac.user_id = em.user_id
  ),
  ranked AS (
    SELECT
      mm.*,
      DENSE_RANK() OVER (ORDER BY mm.total_activities DESC, mm.full_name ASC) AS rank
    FROM member_metrics mm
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

GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.can_access_challenge(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_course(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_leaderboard(uuid) TO authenticated;
