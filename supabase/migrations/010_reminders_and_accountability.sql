-- ============================================================
-- BBCCILEIFE — Migration 010: Reminders & Admin Accountability
--
-- 1. Member reminder notification preference (profiles.reminders_enabled)
-- 2. Per-challenge/course reminder settings on public.challenges
-- 3. reminder_log (with strict idempotency & 1-per-day cap indexes)
-- 4. reminder_runs (cron audit & last-run summary)
-- 5. accountability_notes (strict admin-only private pastoral notes)
-- 6. Supporting indexes for set-based accountability & reminder queries
-- 7. Shared set-based SQL functions:
--    - compute_daily_challenge_status()
--    - compute_course_status()
-- 8. Admin-only SECURITY DEFINER RPCs (EXECUTE revoked from anon/public):
--    - admin_get_accountability_summary()
--    - admin_get_accountability_members()
--    - admin_get_daily_accountability_grid()
--    - admin_get_course_lesson_funnel()
--    - admin_get_member_progress_detail()
--    - admin_get_accountability_export()
--    - admin_get_reminder_stats()
-- 9. Service-role reminder candidate function:
--    - service_get_due_reminders()
--
-- Run this in the Supabase SQL Editor.
-- ============================================================

-- ─────────────────────────────────────────────────────────────
-- 1. MEMBER NOTIFICATION PREFERENCE: REMINDERS
-- ─────────────────────────────────────────────────────────────

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS reminders_enabled boolean NOT NULL DEFAULT true;

-- ─────────────────────────────────────────────────────────────
-- 2. PER-CHALLENGE / COURSE REMINDER SETTINGS
-- ─────────────────────────────────────────────────────────────

ALTER TABLE public.challenges
  ADD COLUMN IF NOT EXISTS reminders_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS reminder_time time NOT NULL DEFAULT '19:00',
  ADD COLUMN IF NOT EXISTS inactivity_days int NOT NULL DEFAULT 3
    CHECK (inactivity_days BETWEEN 1 AND 60),
  ADD COLUMN IF NOT EXISTS max_nudges int NOT NULL DEFAULT 3
    CHECK (max_nudges BETWEEN 1 AND 20),
  ADD COLUMN IF NOT EXISTS expiry_warning_days int[] NOT NULL DEFAULT ARRAY[7, 2];

-- ─────────────────────────────────────────────────────────────
-- 3. REMINDER LOG (IDEMPOTENT + 1/DAY CAP + AUDIT)
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.reminder_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  challenge_id uuid NOT NULL REFERENCES public.challenges(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('daily_evening', 'course_stalled', 'course_expiring', 'manual')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  local_date date NOT NULL,
  nudge_number int,
  expiry_days_left int,
  sent_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  message_preview text
);

-- Prevents duplicate automatic reminders on cron retries
CREATE UNIQUE INDEX IF NOT EXISTS uq_reminder_log_auto_idempotent
  ON public.reminder_log(user_id, challenge_id, kind, local_date)
  WHERE kind IN ('daily_evening', 'course_stalled', 'course_expiring');

-- Enforces at most ONE reminder push per member per day across all challenges & courses
CREATE UNIQUE INDEX IF NOT EXISTS uq_reminder_log_one_per_user_per_day
  ON public.reminder_log(user_id, local_date);

-- Prevents re-sending the exact same expiry threshold (e.g. 7d or 2d) for the same member/course
CREATE UNIQUE INDEX IF NOT EXISTS uq_reminder_log_course_expiring_tier
  ON public.reminder_log(user_id, challenge_id, expiry_days_left)
  WHERE kind = 'course_expiring' AND expiry_days_left IS NOT NULL;

-- Fast lookups for cooldowns, 7-day stats, and unanswered nudge counts
CREATE INDEX IF NOT EXISTS idx_reminder_log_challenge_sent_at
  ON public.reminder_log(challenge_id, sent_at DESC);

CREATE INDEX IF NOT EXISTS idx_reminder_log_user_challenge_kind_sent
  ON public.reminder_log(user_id, challenge_id, kind, sent_at DESC);

CREATE INDEX IF NOT EXISTS idx_reminder_log_sent_at
  ON public.reminder_log(sent_at DESC);

ALTER TABLE public.reminder_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reminder_log_admin_select" ON public.reminder_log;
CREATE POLICY "reminder_log_admin_select" ON public.reminder_log
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "reminder_log_admin_insert" ON public.reminder_log;
CREATE POLICY "reminder_log_admin_insert" ON public.reminder_log
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "reminder_log_admin_delete" ON public.reminder_log;
CREATE POLICY "reminder_log_admin_delete" ON public.reminder_log
  FOR DELETE TO authenticated
  USING (public.is_admin());

-- ─────────────────────────────────────────────────────────────
-- 4. REMINDER RUNS (CRON AUDIT TRAIL)
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.reminder_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ran_at timestamptz NOT NULL DEFAULT now(),
  processed_count int NOT NULL DEFAULT 0,
  sent_count int NOT NULL DEFAULT 0,
  skipped_count int NOT NULL DEFAULT 0,
  deferred_quiet_hours boolean NOT NULL DEFAULT false,
  summary text
);

CREATE INDEX IF NOT EXISTS idx_reminder_runs_ran_at
  ON public.reminder_runs(ran_at DESC);

ALTER TABLE public.reminder_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reminder_runs_admin_select" ON public.reminder_runs;
CREATE POLICY "reminder_runs_admin_select" ON public.reminder_runs
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "reminder_runs_admin_insert" ON public.reminder_runs;
CREATE POLICY "reminder_runs_admin_insert" ON public.reminder_runs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

-- ─────────────────────────────────────────────────────────────
-- 5. PRIVATE ADMIN-ONLY ACCOUNTABILITY NOTES
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.accountability_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge_id uuid NOT NULL REFERENCES public.challenges(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  note text NOT NULL,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_accountability_notes_challenge_user_created
  ON public.accountability_notes(challenge_id, user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_accountability_notes_user
  ON public.accountability_notes(user_id);

ALTER TABLE public.accountability_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "accountability_notes_admin_select" ON public.accountability_notes;
CREATE POLICY "accountability_notes_admin_select" ON public.accountability_notes
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "accountability_notes_admin_insert" ON public.accountability_notes;
CREATE POLICY "accountability_notes_admin_insert" ON public.accountability_notes
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "accountability_notes_admin_update" ON public.accountability_notes;
CREATE POLICY "accountability_notes_admin_update" ON public.accountability_notes
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "accountability_notes_admin_delete" ON public.accountability_notes;
CREATE POLICY "accountability_notes_admin_delete" ON public.accountability_notes
  FOR DELETE TO authenticated
  USING (public.is_admin());

-- ─────────────────────────────────────────────────────────────
-- 6. PERFORMANCE INDEXES FOR SET-BASED QUERIES
-- ─────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_profiles_role_status
  ON public.profiles(role, status);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id
  ON public.push_subscriptions(user_id);

CREATE INDEX IF NOT EXISTS idx_course_lesson_completions_user_completed
  ON public.course_lesson_completions(user_id, completed_at DESC);

CREATE INDEX IF NOT EXISTS idx_challenges_type_reminders
  ON public.challenges(type, reminders_enabled);

-- ─────────────────────────────────────────────────────────────
-- 7A. SHARED SET-BASED DEFINITION: DAILY CHALLENGE STATUS
-- Internal building block used by BOTH accountability & reminders.
-- Counts ONLY approved non-admin members with access to the challenge.
-- NEVER reads journal notes.
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.compute_daily_challenge_status(
  p_challenge_id uuid,
  p_behind_days int DEFAULT 2,
  p_inactive_days int DEFAULT 5,
  p_now timestamptz DEFAULT now()
)
RETURNS TABLE (
  user_id uuid,
  full_name text,
  email text,
  avatar_url text,
  display_tag text,
  fellowship_unit text,
  today_done int,
  today_total int,
  current_streak int,
  longest_run int,
  days_completed int,
  days_missed int,
  total_activities_completed int,
  last_active_at timestamptz,
  days_since_active int,
  status text,
  has_push_subscription boolean,
  reminders_enabled boolean,
  last_followed_up_at timestamptz,
  latest_note text,
  notes_count int,
  last_reminded_at timestamptz,
  last_manual_reminded_at timestamptz,
  reminded_today boolean,
  challenge_current_day int,
  challenge_duration_days int,
  challenge_status text,
  challenge_local_date date
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_type text;
  v_start_date date;
  v_duration_days int;
  v_tz text;
  v_enroll_mode text;
  v_local_date date;
  v_lagos_date date;
  v_current_day int;
  v_challenge_status text;
  v_effective_day int;
  v_past_days_elapsed int;
BEGIN
  SELECT
    c.type,
    c.start_date,
    COALESCE(c.duration_days, 40),
    COALESCE(c.timezone, 'Africa/Lagos'),
    COALESCE(c.enrollment_mode, 'open')
  INTO v_type, v_start_date, v_duration_days, v_tz, v_enroll_mode
  FROM public.challenges c
  WHERE c.id = p_challenge_id;

  IF v_type IS NULL OR v_type <> 'daily' THEN
    RETURN;
  END IF;

  v_local_date := (p_now AT TIME ZONE v_tz)::date;
  v_lagos_date := (p_now AT TIME ZONE 'Africa/Lagos')::date;

  IF v_start_date IS NULL OR v_local_date < v_start_date THEN
    v_challenge_status := 'upcoming';
    v_current_day := 0;
  ELSIF v_local_date > (v_start_date + (v_duration_days - 1)) THEN
    v_challenge_status := 'completed';
    v_current_day := v_duration_days;
  ELSE
    v_challenge_status := 'active';
    v_current_day := (v_local_date - v_start_date) + 1;
  END IF;

  v_effective_day := LEAST(GREATEST(v_current_day, 0), v_duration_days);
  -- For active challenges, "missed days" counts strictly past days (< current_day) so members aren't penalized mid-day.
  -- For completed challenges, counts all duration_days.
  v_past_days_elapsed := CASE
    WHEN v_challenge_status = 'completed' THEN v_duration_days
    WHEN v_challenge_status = 'active' THEN GREATEST(v_effective_day - 1, 0)
    ELSE 0
  END;

  RETURN QUERY
  WITH eligible_members AS (
    SELECT
      p.id,
      COALESCE(NULLIF(TRIM(p.full_name), ''), 'Anonymous Member') AS full_name,
      p.email,
      p.avatar_url,
      p.display_tag,
      COALESCE(p.fellowship_unit, 'General Assembly') AS fellowship_unit,
      COALESCE(p.reminders_enabled, true) AS reminders_enabled
    FROM public.profiles p
    WHERE p.role = 'member'
      AND p.status = 'approved'
      AND (
        v_enroll_mode <> 'approval'
        OR EXISTS (
          SELECT 1
          FROM public.challenge_enrollments ce
          WHERE ce.challenge_id = p_challenge_id
            AND ce.user_id = p.id
            AND ce.status = 'approved'
        )
      )
  ),
  today_activities AS (
    SELECT a.id AS activity_id
    FROM public.challenge_days cd
    JOIN public.activities a ON a.challenge_day_id = cd.id
    WHERE cd.challenge_id = p_challenge_id
      AND cd.day_number = v_current_day
      AND v_challenge_status = 'active'
  ),
  today_total_cte AS (
    SELECT COUNT(*)::int AS cnt FROM today_activities
  ),
  today_member_done AS (
    SELECT
      ac.user_id,
      COUNT(DISTINCT ac.activity_id)::int AS done_cnt
    FROM public.activity_completions ac
    JOIN today_activities ta ON ta.activity_id = ac.activity_id
    GROUP BY ac.user_id
  ),
  today_day_completed AS (
    SELECT DISTINCT comp.user_id
    FROM public.completions comp
    JOIN public.challenge_days cd ON cd.id = comp.challenge_day_id
    WHERE cd.challenge_id = p_challenge_id
      AND cd.day_number = v_current_day
      AND v_challenge_status = 'active'
  ),
  act_agg AS (
    SELECT
      ac.user_id,
      COUNT(*)::int AS total_acts,
      MAX(ac.completed_at) AS last_act_at
    FROM public.activity_completions ac
    JOIN public.activities a ON a.id = ac.activity_id
    JOIN public.challenge_days cd ON cd.id = a.challenge_day_id
    WHERE cd.challenge_id = p_challenge_id
    GROUP BY ac.user_id
  ),
  distinct_comp_days AS (
    SELECT DISTINCT
      comp.user_id,
      cd.day_number,
      comp.completed_at
    FROM public.completions comp
    JOIN public.challenge_days cd ON cd.id = comp.challenge_day_id
    WHERE cd.challenge_id = p_challenge_id
      AND cd.day_number >= 1
      AND cd.day_number <= v_duration_days
  ),
  comp_agg AS (
    SELECT
      dcd.user_id,
      COUNT(DISTINCT dcd.day_number)::int AS days_done,
      COUNT(DISTINCT CASE
        WHEN v_challenge_status = 'completed' OR dcd.day_number < v_effective_day
        THEN dcd.day_number
      END)::int AS past_days_done,
      MAX(dcd.completed_at) AS last_comp_at
    FROM distinct_comp_days dcd
    GROUP BY dcd.user_id
  ),
  islands AS (
    SELECT
      d.user_id,
      d.day_number,
      (d.day_number - ROW_NUMBER() OVER (PARTITION BY d.user_id ORDER BY d.day_number))::int AS grp
    FROM (
      SELECT DISTINCT user_id, day_number FROM distinct_comp_days
    ) d
  ),
  runs AS (
    SELECT
      i.user_id,
      MAX(i.day_number)::int AS run_end,
      COUNT(*)::int AS run_len
    FROM islands i
    GROUP BY i.user_id, i.grp
  ),
  streaks AS (
    SELECT
      r.user_id,
      COALESCE(MAX(r.run_len), 0)::int AS longest_run,
      COALESCE(
        MAX(CASE
          WHEN v_effective_day > 0 AND (r.run_end = v_effective_day OR r.run_end = v_effective_day - 1)
          THEN r.run_len
          ELSE 0
        END),
        0
      )::int AS current_streak
    FROM runs r
    GROUP BY r.user_id
  ),
  push_users AS (
    SELECT DISTINCT ps.user_id FROM public.push_subscriptions ps
  ),
  notes_agg AS (
    SELECT DISTINCT ON (an.user_id)
      an.user_id,
      an.created_at AS last_followed_up_at,
      an.note AS latest_note,
      COUNT(*) OVER (PARTITION BY an.user_id)::int AS notes_count
    FROM public.accountability_notes an
    WHERE an.challenge_id = p_challenge_id
    ORDER BY an.user_id, an.created_at DESC
  ),
  rem_challenge_agg AS (
    SELECT
      rl.user_id,
      MAX(rl.sent_at) AS last_reminded_at,
      MAX(CASE WHEN rl.kind = 'manual' THEN rl.sent_at END) AS last_manual_reminded_at
    FROM public.reminder_log rl
    WHERE rl.challenge_id = p_challenge_id
    GROUP BY rl.user_id
  ),
  rem_today_users AS (
    SELECT DISTINCT rl.user_id
    FROM public.reminder_log rl
    WHERE rl.local_date = v_lagos_date
  ),
  combined AS (
    SELECT
      em.id AS user_id,
      em.full_name,
      em.email,
      em.avatar_url,
      em.display_tag,
      em.fellowship_unit,
      COALESCE(tmd.done_cnt, 0)::int AS today_done,
      (SELECT cnt FROM today_total_cte)::int AS today_total,
      COALESCE(st.current_streak, 0)::int AS current_streak,
      COALESCE(st.longest_run, 0)::int AS longest_run,
      COALESCE(ca.days_done, 0)::int AS days_completed,
      GREATEST(0, v_past_days_elapsed - COALESCE(ca.past_days_done, 0))::int AS days_missed,
      COALESCE(aa.total_acts, 0)::int AS total_activities_completed,
      GREATEST(aa.last_act_at, ca.last_comp_at) AS last_active_at,
      (tdc.user_id IS NOT NULL) AS completed_day_row,
      (pu.user_id IS NOT NULL) AS has_push_subscription,
      em.reminders_enabled,
      na.last_followed_up_at,
      na.latest_note,
      COALESCE(na.notes_count, 0)::int AS notes_count,
      rca.last_reminded_at,
      rca.last_manual_reminded_at,
      (rtu.user_id IS NOT NULL) AS reminded_today
    FROM eligible_members em
    LEFT JOIN today_member_done tmd ON tmd.user_id = em.id
    LEFT JOIN today_day_completed tdc ON tdc.user_id = em.id
    LEFT JOIN act_agg aa ON aa.user_id = em.id
    LEFT JOIN comp_agg ca ON ca.user_id = em.id
    LEFT JOIN streaks st ON st.user_id = em.id
    LEFT JOIN push_users pu ON pu.user_id = em.id
    LEFT JOIN notes_agg na ON na.user_id = em.id
    LEFT JOIN rem_challenge_agg rca ON rca.user_id = em.id
    LEFT JOIN rem_today_users rtu ON rtu.user_id = em.id
  )
  SELECT
    c.user_id,
    c.full_name,
    c.email,
    c.avatar_url,
    c.display_tag,
    c.fellowship_unit,
    c.today_done,
    c.today_total,
    c.current_streak,
    c.longest_run,
    c.days_completed,
    c.days_missed,
    c.total_activities_completed,
    c.last_active_at,
    CASE
      WHEN c.last_active_at IS NULL THEN NULL
      ELSE GREATEST(0, (v_local_date - (c.last_active_at AT TIME ZONE v_tz)::date))::int
    END AS days_since_active,
    CASE
      WHEN v_challenge_status = 'active' AND ((c.today_total > 0 AND c.today_done >= c.today_total) OR c.completed_day_row) THEN 'completed_today'
      WHEN c.last_active_at IS NULL THEN 'not_started'
      WHEN GREATEST(0, (v_local_date - (c.last_active_at AT TIME ZONE v_tz)::date)) >= p_inactive_days THEN 'inactive'
      WHEN GREATEST(0, (v_local_date - (c.last_active_at AT TIME ZONE v_tz)::date)) >= p_behind_days THEN 'behind'
      ELSE 'on_track'
    END AS status,
    c.has_push_subscription,
    c.reminders_enabled,
    c.last_followed_up_at,
    c.latest_note,
    c.notes_count,
    c.last_reminded_at,
    c.last_manual_reminded_at,
    c.reminded_today,
    v_current_day AS challenge_current_day,
    v_duration_days AS challenge_duration_days,
    v_challenge_status AS challenge_status,
    v_local_date AS challenge_local_date
  FROM combined c;
END;
$$;

REVOKE ALL ON FUNCTION public.compute_daily_challenge_status(uuid, int, int, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compute_daily_challenge_status(uuid, int, int, timestamptz) TO service_role;

-- ─────────────────────────────────────────────────────────────
-- 7B. SHARED SET-BASED DEFINITION: COURSE STATUS
-- Internal building block used by BOTH accountability & reminders.
-- Counts ONLY approved non-admin members with access to the course.
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.compute_course_status(
  p_challenge_id uuid,
  p_inactivity_days int DEFAULT NULL,
  p_now timestamptz DEFAULT now()
)
RETURNS TABLE (
  user_id uuid,
  full_name text,
  email text,
  avatar_url text,
  display_tag text,
  fellowship_unit text,
  lessons_completed int,
  total_lessons int,
  started_at timestamptz,
  enrolled_at timestamptz,
  last_progress_at timestamptz,
  access_expires_at timestamptz,
  is_access_expired boolean,
  days_until_expiry int,
  current_lesson_id uuid,
  current_lesson_position int,
  current_lesson_title text,
  completed_at timestamptz,
  days_since_progress int,
  status text,
  has_push_subscription boolean,
  reminders_enabled boolean,
  last_followed_up_at timestamptz,
  latest_note text,
  notes_count int,
  last_reminded_at timestamptz,
  last_manual_reminded_at timestamptz,
  reminded_today boolean,
  unanswered_nudges_count int,
  last_stalled_nudge_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_type text;
  v_enroll_mode text;
  v_access_mode text;
  v_access_end_date date;
  v_access_days int;
  v_tz text;
  v_inactivity_days int;
  v_local_date date;
  v_lagos_date date;
  v_total_lessons int;
BEGIN
  SELECT
    c.type,
    COALESCE(c.enrollment_mode, 'open'),
    COALESCE(c.access_mode, 'unlimited'),
    c.access_end_date,
    c.access_days,
    COALESCE(c.timezone, 'Africa/Lagos'),
    COALESCE(p_inactivity_days, c.inactivity_days, 3)
  INTO v_type, v_enroll_mode, v_access_mode, v_access_end_date, v_access_days, v_tz, v_inactivity_days
  FROM public.challenges c
  WHERE c.id = p_challenge_id;

  IF v_type IS NULL OR v_type <> 'course' THEN
    RETURN;
  END IF;

  v_local_date := (p_now AT TIME ZONE v_tz)::date;
  v_lagos_date := (p_now AT TIME ZONE 'Africa/Lagos')::date;

  SELECT COUNT(*)::int INTO v_total_lessons
  FROM public.course_lessons
  WHERE challenge_id = p_challenge_id;

  RETURN QUERY
  WITH eligible_members AS (
    SELECT
      p.id,
      COALESCE(NULLIF(TRIM(p.full_name), ''), 'Anonymous Member') AS full_name,
      p.email,
      p.avatar_url,
      p.display_tag,
      COALESCE(p.fellowship_unit, 'General Assembly') AS fellowship_unit,
      COALESCE(p.reminders_enabled, true) AS reminders_enabled,
      COALESCE(ce.decided_at, ce.requested_at, p.created_at) AS enrolled_at
    FROM public.profiles p
    LEFT JOIN public.challenge_enrollments ce
      ON ce.challenge_id = p_challenge_id
      AND ce.user_id = p.id
      AND ce.status = 'approved'
    WHERE p.role = 'member'
      AND p.status = 'approved'
      AND (v_enroll_mode <> 'approval' OR ce.id IS NOT NULL)
  ),
  course_lessons_cte AS (
    SELECT cl.id, cl.position, cl.title
    FROM public.course_lessons cl
    WHERE cl.challenge_id = p_challenge_id
  ),
  member_lesson_comp AS (
    SELECT
      clc.user_id,
      clc.lesson_id,
      clc.completed_at
    FROM public.course_lesson_completions clc
    JOIN course_lessons_cte cl ON cl.id = clc.lesson_id
  ),
  comp_agg AS (
    SELECT
      mlc.user_id,
      COUNT(DISTINCT mlc.lesson_id)::int AS lessons_completed,
      MAX(mlc.completed_at) AS last_lesson_completed_at
    FROM member_lesson_comp mlc
    GROUP BY mlc.user_id
  ),
  -- First uncompleted lesson for each member (set-based DISTINCT ON)
  next_lesson AS (
    SELECT DISTINCT ON (em.id)
      em.id AS user_id,
      cl.id AS lesson_id,
      cl.position AS lesson_position,
      cl.title AS lesson_title
    FROM eligible_members em
    CROSS JOIN course_lessons_cte cl
    LEFT JOIN member_lesson_comp mlc
      ON mlc.user_id = em.id AND mlc.lesson_id = cl.id
    WHERE mlc.lesson_id IS NULL
    ORDER BY em.id, cl.position ASC
  ),
  member_state AS (
    SELECT
      cms.user_id,
      cms.started_at,
      cms.access_override_until,
      cms.completed_at
    FROM public.course_member_state cms
    WHERE cms.challenge_id = p_challenge_id
  ),
  push_users AS (
    SELECT DISTINCT ps.user_id FROM public.push_subscriptions ps
  ),
  notes_agg AS (
    SELECT DISTINCT ON (an.user_id)
      an.user_id,
      an.created_at AS last_followed_up_at,
      an.note AS latest_note,
      COUNT(*) OVER (PARTITION BY an.user_id)::int AS notes_count
    FROM public.accountability_notes an
    WHERE an.challenge_id = p_challenge_id
    ORDER BY an.user_id, an.created_at DESC
  ),
  rem_challenge_agg AS (
    SELECT
      rl.user_id,
      MAX(rl.sent_at) AS last_reminded_at,
      MAX(CASE WHEN rl.kind = 'manual' THEN rl.sent_at END) AS last_manual_reminded_at,
      MAX(CASE WHEN rl.kind = 'course_stalled' THEN rl.sent_at END) AS last_stalled_nudge_at
    FROM public.reminder_log rl
    WHERE rl.challenge_id = p_challenge_id
    GROUP BY rl.user_id
  ),
  rem_today_users AS (
    SELECT DISTINCT rl.user_id
    FROM public.reminder_log rl
    WHERE rl.local_date = v_lagos_date
  ),
  base AS (
    SELECT
      em.id AS user_id,
      em.full_name,
      em.email,
      em.avatar_url,
      em.display_tag,
      em.fellowship_unit,
      COALESCE(ca.lessons_completed, 0)::int AS lessons_completed,
      v_total_lessons::int AS total_lessons,
      ms.started_at,
      em.enrolled_at,
      GREATEST(ms.started_at, ca.last_lesson_completed_at) AS last_progress_at,
      CASE
        WHEN ms.access_override_until IS NOT NULL THEN ms.access_override_until
        WHEN v_access_mode = 'fixed_end' AND v_access_end_date IS NOT NULL
          THEN ((v_access_end_date + INTERVAL '1 day')::timestamp AT TIME ZONE v_tz)
        WHEN v_access_mode = 'per_member_days' AND v_access_days IS NOT NULL AND v_access_days > 0 AND ms.started_at IS NOT NULL
          THEN ms.started_at + (v_access_days * INTERVAL '1 day')
        ELSE NULL
      END AS access_expires_at,
      nl.lesson_id AS current_lesson_id,
      nl.lesson_position AS current_lesson_position,
      nl.lesson_title AS current_lesson_title,
      ms.completed_at,
      (pu.user_id IS NOT NULL) AS has_push_subscription,
      em.reminders_enabled,
      na.last_followed_up_at,
      na.latest_note,
      COALESCE(na.notes_count, 0)::int AS notes_count,
      rca.last_reminded_at,
      rca.last_manual_reminded_at,
      rca.last_stalled_nudge_at,
      (rtu.user_id IS NOT NULL) AS reminded_today
    FROM eligible_members em
    LEFT JOIN comp_agg ca ON ca.user_id = em.id
    LEFT JOIN next_lesson nl ON nl.user_id = em.id
    LEFT JOIN member_state ms ON ms.user_id = em.id
    LEFT JOIN push_users pu ON pu.user_id = em.id
    LEFT JOIN notes_agg na ON na.user_id = em.id
    LEFT JOIN rem_challenge_agg rca ON rca.user_id = em.id
    LEFT JOIN rem_today_users rtu ON rtu.user_id = em.id
  ),
  unanswered AS (
    SELECT
      b.user_id,
      COUNT(rl.id)::int AS cnt
    FROM base b
    LEFT JOIN public.reminder_log rl
      ON rl.user_id = b.user_id
      AND rl.challenge_id = p_challenge_id
      AND rl.kind = 'course_stalled'
      AND rl.sent_at > COALESCE(b.last_progress_at, '1970-01-01'::timestamptz)
    GROUP BY b.user_id
  )
  SELECT
    b.user_id,
    b.full_name,
    b.email,
    b.avatar_url,
    b.display_tag,
    b.fellowship_unit,
    b.lessons_completed,
    b.total_lessons,
    b.started_at,
    b.enrolled_at,
    b.last_progress_at,
    b.access_expires_at,
    (b.access_expires_at IS NOT NULL AND p_now >= b.access_expires_at) AS is_access_expired,
    CASE
      WHEN b.access_expires_at IS NULL OR p_now >= b.access_expires_at THEN NULL
      ELSE GREATEST(0, CEIL(EXTRACT(EPOCH FROM (b.access_expires_at - p_now)) / 86400.0))::int
    END AS days_until_expiry,
    b.current_lesson_id,
    b.current_lesson_position,
    b.current_lesson_title,
    b.completed_at,
    CASE
      WHEN b.last_progress_at IS NULL THEN NULL
      ELSE GREATEST(0, (v_local_date - (b.last_progress_at AT TIME ZONE v_tz)::date))::int
    END AS days_since_progress,
    CASE
      WHEN b.completed_at IS NOT NULL OR (b.total_lessons > 0 AND b.lessons_completed >= b.total_lessons) THEN 'completed'
      WHEN b.access_expires_at IS NOT NULL AND p_now >= b.access_expires_at THEN 'access_ended'
      WHEN b.started_at IS NULL AND b.lessons_completed = 0 THEN 'not_started'
      WHEN GREATEST(0, (v_local_date - (b.last_progress_at AT TIME ZONE v_tz)::date)) >= v_inactivity_days THEN 'stalled'
      ELSE 'in_progress'
    END AS status,
    b.has_push_subscription,
    b.reminders_enabled,
    b.last_followed_up_at,
    b.latest_note,
    b.notes_count,
    b.last_reminded_at,
    b.last_manual_reminded_at,
    b.reminded_today,
    COALESCE(u.cnt, 0)::int AS unanswered_nudges_count,
    b.last_stalled_nudge_at
  FROM base b
  LEFT JOIN unanswered u ON u.user_id = b.user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.compute_course_status(uuid, int, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compute_course_status(uuid, int, timestamptz) TO service_role;

-- ─────────────────────────────────────────────────────────────
-- 8A. ADMIN RPC: ACCOUNTABILITY SUMMARY TILES
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.admin_get_accountability_summary(p_challenge_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_type text;
  v_name text;
  v_tz text;
  v_duration int;
  v_is_published boolean;
  v_reminders_sent_7d int := 0;
  v_last_run record;
  v_result jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: Administrator privileges required';
  END IF;

  SELECT c.type, c.name, COALESCE(c.timezone, 'Africa/Lagos'), COALESCE(c.duration_days, 40), COALESCE(c.is_published, false)
  INTO v_type, v_name, v_tz, v_duration, v_is_published
  FROM public.challenges c
  WHERE c.id = p_challenge_id;

  IF v_type IS NULL THEN
    RAISE EXCEPTION 'Challenge not found';
  END IF;

  SELECT COUNT(*)::int INTO v_reminders_sent_7d
  FROM public.reminder_log
  WHERE challenge_id = p_challenge_id
    AND sent_at >= now() - INTERVAL '7 days';

  SELECT ran_at, sent_count, skipped_count, deferred_quiet_hours, summary
  INTO v_last_run
  FROM public.reminder_runs
  ORDER BY ran_at DESC
  LIMIT 1;

  IF v_type = 'course' THEN
    SELECT jsonb_build_object(
      'challenge_id', p_challenge_id,
      'challenge_name', v_name,
      'challenge_type', 'course',
      'is_published', v_is_published,
      'total_lessons', COALESCE(MAX(cs.total_lessons), (SELECT COUNT(*)::int FROM public.course_lessons WHERE challenge_id = p_challenge_id)),
      'enrolled', COUNT(*)::int,
      'active_recent', COUNT(*) FILTER (WHERE cs.last_progress_at >= now() - INTERVAL '7 days')::int,
      'behind_or_stalled', COUNT(*) FILTER (WHERE cs.status = 'stalled')::int,
      'not_started', COUNT(*) FILTER (WHERE cs.status = 'not_started')::int,
      'completed', COUNT(*) FILTER (WHERE cs.status = 'completed')::int,
      'in_progress', COUNT(*) FILTER (WHERE cs.status = 'in_progress')::int,
      'access_ended', COUNT(*) FILTER (WHERE cs.status = 'access_ended')::int,
      'reachable_by_push', COUNT(*) FILTER (WHERE cs.has_push_subscription AND cs.reminders_enabled)::int,
      'reminders_sent_7d', v_reminders_sent_7d,
      'last_reminder_run_at', v_last_run.ran_at,
      'last_reminder_run_summary', v_last_run.summary
    ) INTO v_result
    FROM public.compute_course_status(p_challenge_id) cs;
  ELSE
    SELECT jsonb_build_object(
      'challenge_id', p_challenge_id,
      'challenge_name', v_name,
      'challenge_type', 'daily',
      'challenge_status', COALESCE(MAX(ds.challenge_status), 'active'),
      'current_day', COALESCE(MAX(ds.challenge_current_day), 0),
      'duration_days', v_duration,
      'enrolled', COUNT(*)::int,
      'active_recent', COUNT(*) FILTER (WHERE ds.last_active_at >= now() - INTERVAL '24 hours')::int,
      'behind_or_stalled', COUNT(*) FILTER (WHERE ds.status IN ('behind', 'inactive'))::int,
      'behind', COUNT(*) FILTER (WHERE ds.status = 'behind')::int,
      'inactive', COUNT(*) FILTER (WHERE ds.status = 'inactive')::int,
      'on_track', COUNT(*) FILTER (WHERE ds.status = 'on_track')::int,
      'not_started', COUNT(*) FILTER (WHERE ds.status = 'not_started')::int,
      'completed', COUNT(*) FILTER (WHERE ds.status = 'completed_today')::int,
      'reachable_by_push', COUNT(*) FILTER (WHERE ds.has_push_subscription AND ds.reminders_enabled)::int,
      'reminders_sent_7d', v_reminders_sent_7d,
      'last_reminder_run_at', v_last_run.ran_at,
      'last_reminder_run_summary', v_last_run.summary
    ) INTO v_result
    FROM public.compute_daily_challenge_status(p_challenge_id) ds;
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_accountability_summary(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_accountability_summary(uuid) TO authenticated;

-- ─────────────────────────────────────────────────────────────
-- 8B. ADMIN RPC: PAGINATED, FILTERED, SORTED ACCOUNTABILITY MEMBERS
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.admin_get_accountability_members(
  p_challenge_id uuid,
  p_status text DEFAULT 'all',
  p_search text DEFAULT '',
  p_sort text DEFAULT 'attention',
  p_page int DEFAULT 1,
  p_page_size int DEFAULT 25
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_type text;
  v_page int := GREATEST(COALESCE(p_page, 1), 1);
  v_page_size int := LEAST(GREATEST(COALESCE(p_page_size, 25), 1), 100);
  v_offset int;
  v_search text := LOWER(TRIM(COALESCE(p_search, '')));
  v_status text := LOWER(TRIM(COALESCE(p_status, 'all')));
  v_total int := 0;
  v_rows jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: Administrator privileges required';
  END IF;

  v_offset := (v_page - 1) * v_page_size;

  SELECT c.type INTO v_type FROM public.challenges c WHERE c.id = p_challenge_id;
  IF v_type IS NULL THEN
    RAISE EXCEPTION 'Challenge not found';
  END IF;

  IF v_type = 'course' THEN
    WITH filtered AS (
      SELECT *
      FROM public.compute_course_status(p_challenge_id) cs
      WHERE (v_status = 'all' OR cs.status = v_status)
        AND (
          v_search = ''
          OR LOWER(cs.full_name) LIKE '%' || v_search || '%'
          OR LOWER(cs.email) LIKE '%' || v_search || '%'
          OR LOWER(COALESCE(cs.display_tag, '')) LIKE '%' || v_search || '%'
        )
    ),
    ordered AS (
      SELECT
        f.*,
        COUNT(*) OVER ()::int AS total_count
      FROM filtered f
      ORDER BY
        CASE
          WHEN p_sort = 'last_active' THEN 0
          ELSE CASE f.status
            WHEN 'stalled' THEN 1
            WHEN 'not_started' THEN 2
            WHEN 'in_progress' THEN 3
            WHEN 'access_ended' THEN 4
            WHEN 'completed' THEN 5
            ELSE 6
          END
        END ASC,
        CASE WHEN p_sort = 'last_active' THEN f.last_progress_at END DESC NULLS LAST,
        CASE WHEN p_sort <> 'last_active' THEN f.last_progress_at END ASC NULLS FIRST,
        f.full_name ASC
      LIMIT v_page_size OFFSET v_offset
    )
    SELECT
      COALESCE(MAX(total_count), 0),
      COALESCE(jsonb_agg(jsonb_build_object(
        'user_id', user_id,
        'full_name', full_name,
        'email', email,
        'avatar_url', avatar_url,
        'display_tag', display_tag,
        'fellowship_unit', fellowship_unit,
        'status', status,
        'lessons_completed', lessons_completed,
        'total_lessons', total_lessons,
        'started_at', started_at,
        'last_active_at', last_progress_at,
        'access_expires_at', access_expires_at,
        'is_access_expired', is_access_expired,
        'days_until_expiry', days_until_expiry,
        'current_lesson_id', current_lesson_id,
        'current_lesson_position', current_lesson_position,
        'current_lesson_title', current_lesson_title,
        'completed_at', completed_at,
        'has_push_subscription', has_push_subscription,
        'reminders_enabled', reminders_enabled,
        'last_followed_up_at', last_followed_up_at,
        'latest_note', latest_note,
        'notes_count', notes_count,
        'last_reminded_at', last_reminded_at,
        'last_manual_reminded_at', last_manual_reminded_at,
        'reminded_today', reminded_today
      )), '[]'::jsonb)
    INTO v_total, v_rows
    FROM ordered;
  ELSE
    WITH filtered AS (
      SELECT *
      FROM public.compute_daily_challenge_status(p_challenge_id) ds
      WHERE (
        v_status = 'all'
        OR ds.status = v_status
        OR (v_status = 'behind_or_inactive' AND ds.status IN ('behind', 'inactive'))
      )
      AND (
        v_search = ''
        OR LOWER(ds.full_name) LIKE '%' || v_search || '%'
        OR LOWER(ds.email) LIKE '%' || v_search || '%'
        OR LOWER(COALESCE(ds.display_tag, '')) LIKE '%' || v_search || '%'
      )
    ),
    ordered AS (
      SELECT
        f.*,
        COUNT(*) OVER ()::int AS total_count
      FROM filtered f
      ORDER BY
        CASE
          WHEN p_sort = 'last_active' THEN 0
          ELSE CASE f.status
            WHEN 'inactive' THEN 1
            WHEN 'behind' THEN 2
            WHEN 'not_started' THEN 3
            WHEN 'on_track' THEN 4
            WHEN 'completed_today' THEN 5
            ELSE 6
          END
        END ASC,
        CASE WHEN p_sort = 'last_active' THEN f.last_active_at END DESC NULLS LAST,
        CASE WHEN p_sort <> 'last_active' THEN f.last_active_at END ASC NULLS FIRST,
        f.full_name ASC
      LIMIT v_page_size OFFSET v_offset
    )
    SELECT
      COALESCE(MAX(total_count), 0),
      COALESCE(jsonb_agg(jsonb_build_object(
        'user_id', user_id,
        'full_name', full_name,
        'email', email,
        'avatar_url', avatar_url,
        'display_tag', display_tag,
        'fellowship_unit', fellowship_unit,
        'status', status,
        'today_done', today_done,
        'today_total', today_total,
        'current_streak', current_streak,
        'longest_run', longest_run,
        'days_completed', days_completed,
        'days_missed', days_missed,
        'total_activities_completed', total_activities_completed,
        'last_active_at', last_active_at,
        'days_since_active', days_since_active,
        'has_push_subscription', has_push_subscription,
        'reminders_enabled', reminders_enabled,
        'last_followed_up_at', last_followed_up_at,
        'latest_note', latest_note,
        'notes_count', notes_count,
        'last_reminded_at', last_reminded_at,
        'last_manual_reminded_at', last_manual_reminded_at,
        'reminded_today', reminded_today
      )), '[]'::jsonb)
    INTO v_total, v_rows
    FROM ordered;
  END IF;

  RETURN jsonb_build_object(
    'challenge_type', v_type,
    'total_count', v_total,
    'page', v_page,
    'page_size', v_page_size,
    'rows', v_rows
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_accountability_members(uuid, text, text, text, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_accountability_members(uuid, text, text, text, int, int) TO authenticated;

-- ─────────────────────────────────────────────────────────────
-- 8C. ADMIN RPC: LAZY-LOADED DAILY DAY-BY-DAY GRID
-- Compact matrix: member × days ('done' | 'partial' | 'missed').
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.admin_get_daily_accountability_grid(
  p_challenge_id uuid,
  p_user_ids uuid[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_type text;
  v_duration int;
  v_start_date date;
  v_tz text;
  v_max_day int;
  v_days jsonb;
  v_members jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: Administrator privileges required';
  END IF;

  SELECT c.type, COALESCE(c.duration_days, 40), c.start_date, COALESCE(c.timezone, 'Africa/Lagos')
  INTO v_type, v_duration, v_start_date, v_tz
  FROM public.challenges c
  WHERE c.id = p_challenge_id;

  IF v_type IS NULL OR v_type <> 'daily' THEN
    RETURN jsonb_build_object('days', '[]'::jsonb, 'members', '[]'::jsonb);
  END IF;

  IF v_start_date IS NULL THEN
    v_max_day := v_duration;
  ELSE
    v_max_day := LEAST(v_duration, GREATEST(1, ((now() AT TIME ZONE v_tz)::date - v_start_date) + 1));
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'day_number', cd.day_number,
    'title', COALESCE(cd.title, 'Day ' || cd.day_number)
  ) ORDER BY cd.day_number ASC), '[]'::jsonb)
  INTO v_days
  FROM public.challenge_days cd
  WHERE cd.challenge_id = p_challenge_id
    AND cd.day_number BETWEEN 1 AND v_max_day;

  WITH target_members AS (
    SELECT ds.user_id, ds.full_name, ds.status
    FROM public.compute_daily_challenge_status(p_challenge_id) ds
    WHERE p_user_ids IS NULL OR ds.user_id = ANY(p_user_ids)
    ORDER BY ds.full_name ASC
    LIMIT 200
  ),
  day_totals AS (
    SELECT
      cd.id AS challenge_day_id,
      cd.day_number,
      COUNT(a.id)::int AS total_acts
    FROM public.challenge_days cd
    LEFT JOIN public.activities a ON a.challenge_day_id = cd.id
    WHERE cd.challenge_id = p_challenge_id
      AND cd.day_number BETWEEN 1 AND v_max_day
    GROUP BY cd.id, cd.day_number
  ),
  member_day_acts AS (
    SELECT
      ac.user_id,
      dt.day_number,
      COUNT(DISTINCT ac.activity_id)::int AS done_acts
    FROM public.activity_completions ac
    JOIN public.activities a ON a.id = ac.activity_id
    JOIN day_totals dt ON dt.challenge_day_id = a.challenge_day_id
    JOIN target_members tm ON tm.user_id = ac.user_id
    GROUP BY ac.user_id, dt.day_number
  ),
  member_day_full AS (
    SELECT comp.user_id, dt.day_number
    FROM public.completions comp
    JOIN day_totals dt ON dt.challenge_day_id = comp.challenge_day_id
    JOIN target_members tm ON tm.user_id = comp.user_id
  ),
  cells AS (
    SELECT
      tm.user_id,
      tm.full_name,
      tm.status,
      dt.day_number,
      CASE
        WHEN mdf.user_id IS NOT NULL OR (dt.total_acts > 0 AND COALESCE(mda.done_acts, 0) >= dt.total_acts) THEN 'done'
        WHEN COALESCE(mda.done_acts, 0) > 0 THEN 'partial'
        ELSE 'missed'
      END AS cell_state
    FROM target_members tm
    CROSS JOIN day_totals dt
    LEFT JOIN member_day_acts mda ON mda.user_id = tm.user_id AND mda.day_number = dt.day_number
    LEFT JOIN member_day_full mdf ON mdf.user_id = tm.user_id AND mdf.day_number = dt.day_number
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'user_id', m.user_id,
    'full_name', m.full_name,
    'status', m.status,
    'cells', m.cells
  ) ORDER BY m.full_name ASC), '[]'::jsonb)
  INTO v_members
  FROM (
    SELECT
      c.user_id,
      c.full_name,
      c.status,
      jsonb_object_agg(c.day_number::text, c.cell_state) AS cells
    FROM cells c
    GROUP BY c.user_id, c.full_name, c.status
  ) m;

  RETURN jsonb_build_object(
    'max_day', v_max_day,
    'days', v_days,
    'members', v_members
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_daily_accountability_grid(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_daily_accountability_grid(uuid, uuid[]) TO authenticated;

-- ─────────────────────────────────────────────────────────────
-- 8D. ADMIN RPC: COURSE LESSON FUNNEL
-- Shows how many eligible members reached and completed each lesson.
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.admin_get_course_lesson_funnel(p_challenge_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_type text;
  v_enrolled int := 0;
  v_started int := 0;
  v_lessons jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: Administrator privileges required';
  END IF;

  SELECT c.type INTO v_type FROM public.challenges c WHERE c.id = p_challenge_id;
  IF v_type IS NULL OR v_type <> 'course' THEN
    RETURN jsonb_build_object('enrolled', 0, 'started', 0, 'lessons', '[]'::jsonb);
  END IF;

  WITH eligible AS (
    SELECT cs.user_id, cs.started_at, cs.lessons_completed
    FROM public.compute_course_status(p_challenge_id) cs
  ),
  lesson_ordered AS (
    SELECT
      cl.id,
      cl.position,
      cl.title,
      LAG(cl.id) OVER (ORDER BY cl.position ASC) AS prev_lesson_id
    FROM public.course_lessons cl
    WHERE cl.challenge_id = p_challenge_id
  ),
  lesson_stats AS (
    SELECT
      lo.id AS lesson_id,
      lo.position,
      lo.title,
      COUNT(DISTINCT CASE
        WHEN lo.prev_lesson_id IS NULL THEN CASE WHEN e.started_at IS NOT NULL OR e.lessons_completed > 0 THEN e.user_id END
        ELSE CASE WHEN prev_comp.user_id IS NOT NULL OR cur_comp.user_id IS NOT NULL THEN e.user_id END
      END)::int AS reached_count,
      COUNT(DISTINCT cur_comp.user_id)::int AS completed_count
    FROM lesson_ordered lo
    CROSS JOIN eligible e
    LEFT JOIN public.course_lesson_completions cur_comp
      ON cur_comp.lesson_id = lo.id AND cur_comp.user_id = e.user_id
    LEFT JOIN public.course_lesson_completions prev_comp
      ON prev_comp.lesson_id = lo.prev_lesson_id AND prev_comp.user_id = e.user_id
    GROUP BY lo.id, lo.position, lo.title
  )
  SELECT
    (SELECT COUNT(*)::int FROM eligible),
    (SELECT COUNT(*)::int FROM eligible WHERE started_at IS NOT NULL OR lessons_completed > 0),
    COALESCE(jsonb_agg(jsonb_build_object(
      'lesson_id', ls.lesson_id,
      'position', ls.position,
      'title', ls.title,
      'reached_count', ls.reached_count,
      'completed_count', ls.completed_count
    ) ORDER BY ls.position ASC), '[]'::jsonb)
  INTO v_enrolled, v_started, v_lessons
  FROM lesson_stats ls;

  RETURN jsonb_build_object(
    'enrolled', v_enrolled,
    'started', v_started,
    'lessons', v_lessons
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_course_lesson_funnel(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_course_lesson_funnel(uuid) TO authenticated;

-- ─────────────────────────────────────────────────────────────
-- 8E. ADMIN RPC: PER-MEMBER PROGRESS BREAKDOWN (NO JOURNAL CONTENT)
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.admin_get_member_progress_detail(
  p_challenge_id uuid,
  p_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_type text;
  v_items jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: Administrator privileges required';
  END IF;

  SELECT c.type INTO v_type FROM public.challenges c WHERE c.id = p_challenge_id;
  IF v_type IS NULL THEN
    RAISE EXCEPTION 'Challenge not found';
  END IF;

  IF v_type = 'course' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'lesson_id', cl.id,
      'position', cl.position,
      'title', cl.title,
      'completed', (clc.id IS NOT NULL),
      'completed_at', clc.completed_at
    ) ORDER BY cl.position ASC), '[]'::jsonb)
    INTO v_items
    FROM public.course_lessons cl
    LEFT JOIN public.course_lesson_completions clc
      ON clc.lesson_id = cl.id AND clc.user_id = p_user_id
    WHERE cl.challenge_id = p_challenge_id;
  ELSE
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'day_id', cd.id,
      'day_number', cd.day_number,
      'title', COALESCE(cd.title, 'Day ' || cd.day_number),
      'day_completed', (comp.id IS NOT NULL),
      'activities', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'id', a.id,
          'description', a.description,
          'completed', (ac.id IS NOT NULL),
          'completed_at', ac.completed_at
        ) ORDER BY a.sort_order ASC)
        FROM public.activities a
        LEFT JOIN public.activity_completions ac
          ON ac.activity_id = a.id AND ac.user_id = p_user_id
        WHERE a.challenge_day_id = cd.id
      ), '[]'::jsonb)
    ) ORDER BY cd.day_number ASC), '[]'::jsonb)
    INTO v_items
    FROM public.challenge_days cd
    LEFT JOIN public.completions comp
      ON comp.challenge_day_id = cd.id AND comp.user_id = p_user_id
    WHERE cd.challenge_id = p_challenge_id;
  END IF;

  RETURN jsonb_build_object(
    'challenge_type', v_type,
    'items', v_items
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_member_progress_detail(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_member_progress_detail(uuid, uuid) TO authenticated;

-- ─────────────────────────────────────────────────────────────
-- 8F. ADMIN RPC: CSV EXPORT ROWS (SCOPED, NO JOURNALS)
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.admin_get_accountability_export(
  p_challenge_id uuid,
  p_status text DEFAULT 'all',
  p_search text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_type text;
  v_search text := LOWER(TRIM(COALESCE(p_search, '')));
  v_status text := LOWER(TRIM(COALESCE(p_status, 'all')));
  v_rows jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: Administrator privileges required';
  END IF;

  SELECT c.type INTO v_type FROM public.challenges c WHERE c.id = p_challenge_id;
  IF v_type IS NULL THEN
    RAISE EXCEPTION 'Challenge not found';
  END IF;

  IF v_type = 'course' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'full_name', cs.full_name,
      'email', cs.email,
      'display_tag', cs.display_tag,
      'fellowship_unit', cs.fellowship_unit,
      'status', cs.status,
      'lessons_completed', cs.lessons_completed,
      'total_lessons', cs.total_lessons,
      'current_lesson_position', cs.current_lesson_position,
      'current_lesson_title', cs.current_lesson_title,
      'started_at', cs.started_at,
      'last_active_at', cs.last_progress_at,
      'access_expires_at', cs.access_expires_at,
      'reachable_by_push', (cs.has_push_subscription AND cs.reminders_enabled),
      'last_followed_up_at', cs.last_followed_up_at
    ) ORDER BY cs.full_name ASC), '[]'::jsonb)
    INTO v_rows
    FROM public.compute_course_status(p_challenge_id) cs
    WHERE (v_status = 'all' OR cs.status = v_status)
      AND (
        v_search = ''
        OR LOWER(cs.full_name) LIKE '%' || v_search || '%'
        OR LOWER(cs.email) LIKE '%' || v_search || '%'
        OR LOWER(COALESCE(cs.display_tag, '')) LIKE '%' || v_search || '%'
      );
  ELSE
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'full_name', ds.full_name,
      'email', ds.email,
      'display_tag', ds.display_tag,
      'fellowship_unit', ds.fellowship_unit,
      'status', ds.status,
      'today_done', ds.today_done,
      'today_total', ds.today_total,
      'current_streak', ds.current_streak,
      'longest_run', ds.longest_run,
      'days_completed', ds.days_completed,
      'days_missed', ds.days_missed,
      'total_activities_completed', ds.total_activities_completed,
      'last_active_at', ds.last_active_at,
      'reachable_by_push', (ds.has_push_subscription AND ds.reminders_enabled),
      'last_followed_up_at', ds.last_followed_up_at
    ) ORDER BY ds.full_name ASC), '[]'::jsonb)
    INTO v_rows
    FROM public.compute_daily_challenge_status(p_challenge_id) ds
    WHERE (
      v_status = 'all'
      OR ds.status = v_status
      OR (v_status = 'behind_or_inactive' AND ds.status IN ('behind', 'inactive'))
    )
    AND (
      v_search = ''
      OR LOWER(ds.full_name) LIKE '%' || v_search || '%'
      OR LOWER(ds.email) LIKE '%' || v_search || '%'
      OR LOWER(COALESCE(ds.display_tag, '')) LIKE '%' || v_search || '%'
    );
  END IF;

  RETURN jsonb_build_object('challenge_type', v_type, 'rows', v_rows);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_accountability_export(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_accountability_export(uuid, text, text) TO authenticated;

-- ─────────────────────────────────────────────────────────────
-- 8G. ADMIN RPC: REMINDER STATS FOR SETTINGS UI
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.admin_get_reminder_stats(p_challenge_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_sent_7d int := 0;
  v_manual_7d int := 0;
  v_last_run record;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: Administrator privileges required';
  END IF;

  SELECT
    COUNT(*)::int,
    COUNT(*) FILTER (WHERE kind = 'manual')::int
  INTO v_sent_7d, v_manual_7d
  FROM public.reminder_log
  WHERE challenge_id = p_challenge_id
    AND sent_at >= now() - INTERVAL '7 days';

  SELECT ran_at, sent_count, skipped_count, deferred_quiet_hours, summary
  INTO v_last_run
  FROM public.reminder_runs
  ORDER BY ran_at DESC
  LIMIT 1;

  RETURN jsonb_build_object(
    'sent_last_7_days', v_sent_7d,
    'manual_last_7_days', v_manual_7d,
    'last_run_at', v_last_run.ran_at,
    'last_run_sent', COALESCE(v_last_run.sent_count, 0),
    'last_run_deferred_quiet_hours', COALESCE(v_last_run.deferred_quiet_hours, false),
    'last_run_summary', v_last_run.summary
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_reminder_stats(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_reminder_stats(uuid) TO authenticated;

-- ─────────────────────────────────────────────────────────────
-- 9. SERVICE-ROLE FUNCTION: DUE AUTOMATIC REMINDERS
-- Uses the EXACT SAME shared definitions (compute_daily_challenge_status
-- and compute_course_status) across all active challenges & published courses.
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.service_get_due_reminders(
  p_now timestamptz DEFAULT now(),
  p_batch_limit int DEFAULT 500
)
RETURNS TABLE (
  user_id uuid,
  challenge_id uuid,
  challenge_name text,
  challenge_type text,
  kind text,
  priority int,
  local_date date,
  current_day int,
  remaining_activities int,
  current_streak int,
  lessons_completed int,
  total_lessons int,
  current_lesson_id uuid,
  current_lesson_position int,
  current_lesson_title text,
  days_until_expiry int,
  next_nudge_number int
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_lagos_date date := (p_now AT TIME ZONE 'Africa/Lagos')::date;
BEGIN
  RETURN QUERY
  WITH active_daily AS (
    SELECT
      c.id,
      c.name,
      COALESCE(c.timezone, 'Africa/Lagos') AS tz,
      COALESCE(c.reminder_time, '19:00'::time) AS reminder_time,
      (p_now AT TIME ZONE COALESCE(c.timezone, 'Africa/Lagos'))::date AS chal_local_date,
      (p_now AT TIME ZONE COALESCE(c.timezone, 'Africa/Lagos'))::time AS chal_local_time
    FROM public.challenges c
    WHERE c.type = 'daily'
      AND c.reminders_enabled = true
      AND c.start_date IS NOT NULL
      AND c.duration_days IS NOT NULL
      AND (p_now AT TIME ZONE COALESCE(c.timezone, 'Africa/Lagos'))::date
          BETWEEN c.start_date AND (c.start_date + (c.duration_days - 1))
  ),
  daily_candidates AS (
    SELECT
      ds.user_id,
      ad.id AS challenge_id,
      ad.name AS challenge_name,
      'daily'::text AS challenge_type,
      'daily_evening'::text AS kind,
      2::int AS priority,
      v_lagos_date AS local_date,
      ds.challenge_current_day AS current_day,
      GREATEST(0, ds.today_total - ds.today_done)::int AS remaining_activities,
      ds.current_streak,
      0::int AS lessons_completed,
      0::int AS total_lessons,
      NULL::uuid AS current_lesson_id,
      NULL::int AS current_lesson_position,
      NULL::text AS current_lesson_title,
      NULL::int AS days_until_expiry,
      NULL::int AS next_nudge_number
    FROM active_daily ad
    CROSS JOIN LATERAL public.compute_daily_challenge_status(ad.id, 2, 5, p_now) ds
    WHERE (
        ad.chal_local_time >= ad.reminder_time
        OR (
          (p_now AT TIME ZONE 'Africa/Lagos')::time >= '07:00'::time
          AND (
            ad.reminder_time >= '21:00'::time
            OR ad.reminder_time < '07:00'::time
          )
        )
      )
      AND ds.has_push_subscription = true
      AND ds.reminders_enabled = true
      AND ds.reminded_today = false
      AND ds.status <> 'completed_today'
      AND ds.today_total > 0
      AND ds.today_done < ds.today_total
      AND NOT EXISTS (
        SELECT 1 FROM public.reminder_log rl
        WHERE rl.user_id = ds.user_id
          AND rl.challenge_id = ad.id
          AND rl.kind = 'daily_evening'
          AND rl.local_date = v_lagos_date
      )
  ),
  published_courses AS (
    SELECT
      c.id,
      c.name,
      COALESCE(c.timezone, 'Africa/Lagos') AS tz,
      COALESCE(c.inactivity_days, 3) AS inactivity_days,
      COALESCE(c.max_nudges, 3) AS max_nudges,
      COALESCE(c.expiry_warning_days, ARRAY[7, 2]) AS expiry_warning_days
    FROM public.challenges c
    WHERE c.type = 'course'
      AND c.is_published = true
      AND c.reminders_enabled = true
  ),
  course_eval AS (
    SELECT
      pc.id AS challenge_id,
      pc.name AS challenge_name,
      pc.inactivity_days,
      pc.max_nudges,
      pc.expiry_warning_days,
      pc.tz,
      cs.*
    FROM published_courses pc
    CROSS JOIN LATERAL public.compute_course_status(pc.id, pc.inactivity_days, p_now) cs
    WHERE cs.has_push_subscription = true
      AND cs.reminders_enabled = true
      AND cs.reminded_today = false
      AND cs.status NOT IN ('completed', 'access_ended')
      AND cs.is_access_expired = false
      AND cs.total_lessons > 0
  ),
  course_expiring_candidates AS (
    SELECT
      ce.user_id,
      ce.challenge_id,
      ce.challenge_name,
      'course'::text AS challenge_type,
      'course_expiring'::text AS kind,
      1::int AS priority,
      v_lagos_date AS local_date,
      0::int AS current_day,
      0::int AS remaining_activities,
      0::int AS current_streak,
      ce.lessons_completed,
      ce.total_lessons,
      ce.current_lesson_id,
      ce.current_lesson_position,
      ce.current_lesson_title,
      ce.days_until_expiry,
      NULL::int AS next_nudge_number
    FROM course_eval ce
    WHERE ce.days_until_expiry IS NOT NULL
      AND ce.days_until_expiry = ANY(ce.expiry_warning_days)
      AND NOT EXISTS (
        SELECT 1 FROM public.reminder_log rl
        WHERE rl.user_id = ce.user_id
          AND rl.challenge_id = ce.challenge_id
          AND rl.kind = 'course_expiring'
          AND rl.expiry_days_left = ce.days_until_expiry
      )
  ),
  course_stalled_candidates AS (
    SELECT
      ce.user_id,
      ce.challenge_id,
      ce.challenge_name,
      'course'::text AS challenge_type,
      'course_stalled'::text AS kind,
      3::int AS priority,
      v_lagos_date AS local_date,
      0::int AS current_day,
      0::int AS remaining_activities,
      0::int AS current_streak,
      ce.lessons_completed,
      ce.total_lessons,
      ce.current_lesson_id,
      ce.current_lesson_position,
      ce.current_lesson_title,
      ce.days_until_expiry,
      (ce.unanswered_nudges_count + 1)::int AS next_nudge_number
    FROM course_eval ce
    WHERE (
        ce.status = 'stalled'
        OR (
          ce.status = 'not_started'
          AND ce.enrolled_at IS NOT NULL
          AND ((p_now AT TIME ZONE ce.tz)::date - (ce.enrolled_at AT TIME ZONE ce.tz)::date) >= ce.inactivity_days
        )
      )
      AND ce.unanswered_nudges_count < ce.max_nudges
      AND (
        ce.last_stalled_nudge_at IS NULL
        OR ce.last_stalled_nudge_at <= (p_now - (ce.inactivity_days * INTERVAL '1 day'))
      )
  ),
  all_candidates AS (
    SELECT * FROM course_expiring_candidates
    UNION ALL
    SELECT * FROM daily_candidates
    UNION ALL
    SELECT * FROM course_stalled_candidates
  )
  SELECT *
  FROM all_candidates
  ORDER BY priority ASC, user_id ASC
  LIMIT GREATEST(COALESCE(p_batch_limit, 500), 1);
END;
$$;

REVOKE ALL ON FUNCTION public.service_get_due_reminders(timestamptz, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_get_due_reminders(timestamptz, int) TO service_role;
