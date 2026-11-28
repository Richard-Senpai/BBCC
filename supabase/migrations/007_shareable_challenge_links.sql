-- ============================================================
-- BBCCILEIFE — Migration 007: Shareable Challenge and Course Links
-- 1. Adds share_code column with unique index to challenges
-- 2. Backfills existing challenges and courses with 8-char codes
-- 3. Trigger to auto-generate share_code on insert
-- 4. Updates challenges_with_status view
-- 5. Public SECURITY DEFINER get_share_preview(share_code)
-- 6. Admin reset_challenge_share_code(target_challenge_id)
-- ============================================================

-- 1. Add share_code column to challenges table
ALTER TABLE public.challenges
ADD COLUMN IF NOT EXISTS share_code text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_challenges_share_code
ON public.challenges(share_code);

-- 2. Generator function for random, URL-safe, non-sequential 8-char codes
CREATE OR REPLACE FUNCTION public.generate_unique_share_code()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_chars text := '23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ';
  v_code text := '';
  v_i int;
  v_exists boolean;
BEGIN
  LOOP
    v_code := '';
    FOR v_i IN 1..8 LOOP
      v_code := v_code || substr(v_chars, floor(random() * length(v_chars) + 1)::int, 1);
    END LOOP;

    SELECT EXISTS (SELECT 1 FROM public.challenges WHERE share_code = v_code) INTO v_exists;
    IF NOT v_exists THEN
      RETURN v_code;
    END IF;
  END LOOP;
END;
$$;

-- 3. Backfill any existing challenges and courses missing a share_code
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT id FROM public.challenges WHERE share_code IS NULL OR trim(share_code) = '' LOOP
    UPDATE public.challenges
    SET share_code = public.generate_unique_share_code()
    WHERE id = r.id;
  END LOOP;
END;
$$;

-- 4. Automatic assignment trigger on insert
CREATE OR REPLACE FUNCTION public.set_challenge_share_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.share_code IS NULL OR trim(NEW.share_code) = '' THEN
    NEW.share_code := public.generate_unique_share_code();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_set_challenge_share_code ON public.challenges;
CREATE TRIGGER trg_set_challenge_share_code
  BEFORE INSERT ON public.challenges
  FOR EACH ROW
  EXECUTE FUNCTION public.set_challenge_share_code();

-- 5. Update challenges_with_status view to expose share_code
DROP VIEW IF EXISTS public.challenges_with_status CASCADE;

CREATE VIEW public.challenges_with_status AS
SELECT
  c.id,
  c.name,
  c.duration_days,
  c.start_date,
  (c.start_date + (c.duration_days - 1) * INTERVAL '1 day')::date AS end_date,
  c.timezone,
  c.last_notified_challenge_day,
  c.enrollment_mode,
  c.type,
  c.is_published,
  c.description,
  c.access_mode,
  c.access_end_date,
  c.access_days,
  c.share_code,
  c.created_at,
  CASE
    WHEN ((CURRENT_TIMESTAMP AT TIME ZONE COALESCE(c.timezone, 'Africa/Lagos'))::date < c.start_date) THEN 'upcoming'
    WHEN ((CURRENT_TIMESTAMP AT TIME ZONE COALESCE(c.timezone, 'Africa/Lagos'))::date > (c.start_date + (c.duration_days - 1) * INTERVAL '1 day')::date) THEN 'completed'
    ELSE 'active'
  END AS status,
  CASE
    WHEN ((CURRENT_TIMESTAMP AT TIME ZONE COALESCE(c.timezone, 'Africa/Lagos'))::date < c.start_date) THEN 0
    WHEN ((CURRENT_TIMESTAMP AT TIME ZONE COALESCE(c.timezone, 'Africa/Lagos'))::date > (c.start_date + (c.duration_days - 1) * INTERVAL '1 day')::date) THEN c.duration_days + 1
    ELSE ((CURRENT_TIMESTAMP AT TIME ZONE COALESCE(c.timezone, 'Africa/Lagos'))::date - c.start_date) + 1
  END AS current_day
FROM public.challenges c
WHERE c.type = 'daily';

GRANT SELECT ON public.challenges_with_status TO authenticated, anon;

-- 6. Public preview function: get_share_preview(share_code)
-- SECURITY DEFINER with fixed search_path.
-- Callable by anon and authenticated.
-- Returns ONLY: name, type, description, status, start_date (upcoming only), enrollment_mode.
-- Unpublished courses and unknown codes return identical 'unavailable' response to prevent probing.
CREATE OR REPLACE FUNCTION public.get_share_preview(p_share_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row RECORD;
  v_today date;
  v_status text;
  v_start_date date;
BEGIN
  IF p_share_code IS NULL OR trim(p_share_code) = '' THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  SELECT name, type, description, start_date, duration_days, timezone, enrollment_mode, is_published
  INTO v_row
  FROM public.challenges
  WHERE share_code = trim(p_share_code);

  -- Unknown code -> return unavailable
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  -- Course: Unpublished courses must return identical 'unavailable' response
  IF v_row.type = 'course' THEN
    IF v_row.is_published IS NOT TRUE THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;

    RETURN jsonb_build_object(
      'name', v_row.name,
      'type', 'course',
      'description', v_row.description,
      'status', 'published',
      'start_date', null,
      'enrollment_mode', v_row.enrollment_mode
    );
  END IF;

  -- Daily challenge: calculate timeline status
  v_today := (CURRENT_TIMESTAMP AT TIME ZONE COALESCE(v_row.timezone, 'Africa/Lagos'))::date;

  IF v_today < v_row.start_date THEN
    v_status := 'upcoming';
    v_start_date := v_row.start_date;
  ELSIF v_today > (v_row.start_date + (v_row.duration_days - 1) * INTERVAL '1 day')::date THEN
    v_status := 'completed';
    v_start_date := null;
  ELSE
    v_status := 'active';
    v_start_date := null;
  END IF;

  RETURN jsonb_build_object(
    'name', v_row.name,
    'type', 'daily',
    'description', v_row.description,
    'status', v_status,
    'start_date', v_start_date,
    'enrollment_mode', v_row.enrollment_mode
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_share_preview(text) TO anon, authenticated;

-- 7. Reset share link (admin only)
CREATE OR REPLACE FUNCTION public.reset_challenge_share_code(target_challenge_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_code text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: only admins can reset challenge share links';
  END IF;

  v_new_code := public.generate_unique_share_code();

  UPDATE public.challenges
  SET share_code = v_new_code
  WHERE id = target_challenge_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Challenge not found';
  END IF;

  RETURN v_new_code;
END;
$$;

GRANT EXECUTE ON FUNCTION public.reset_challenge_share_code(uuid) TO authenticated;
