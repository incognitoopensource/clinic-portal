-- 0005_review_patches.sql
-- Code-review hardening for Story 2.1 (admin slot management).
--
-- F2: Slot overlap must be a database invariant, not a check-then-insert in
--     application code. `uniq_doctor_slot_window` only rejects identical
--     (doctor_id, starts_at, ends_at) triples, so two admins submitting
--     overlapping-but-different ranges concurrently both succeeded.
-- F4: At least one active admin must always remain.

BEGIN;

-- F2 ------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Fail with an actionable message instead of a bare constraint violation if
-- the database already contains overlapping slots.
DO $$
DECLARE
  conflicting public.slots%ROWTYPE;
BEGIN
  SELECT s1.*
  INTO conflicting
  FROM public.slots s1
  JOIN public.slots s2
    ON s2.doctor_id = s1.doctor_id
   AND s2.id <> s1.id
   AND s2.starts_at < s1.ends_at
   AND s2.ends_at > s1.starts_at
  LIMIT 1;

  IF conflicting.id IS NOT NULL THEN
    RAISE EXCEPTION
      'Cannot add slots_no_overlap_doctor: doctor % already has overlapping slots (% .. %). Resolve them before migrating.',
      conflicting.doctor_id,
      conflicting.starts_at,
      conflicting.ends_at;
  END IF;
END;
$$;

ALTER TABLE public.slots
  DROP CONSTRAINT IF EXISTS slots_no_overlap_doctor;

ALTER TABLE public.slots
  ADD CONSTRAINT slots_no_overlap_doctor
  EXCLUDE USING gist (
    doctor_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  );

-- F4 ------------------------------------------------------------------------
-- Deactivating or demoting an admin is only allowed while another active
-- admin remains. The advisory lock serialises concurrent deactivations so two
-- admins cannot each observe the other as still active and both commit.
CREATE OR REPLACE FUNCTION public.guard_last_active_admin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.role = 'admin'
    AND OLD.status = 'active'
    AND (
      NEW.role IS DISTINCT FROM 'admin'
      OR NEW.status IS DISTINCT FROM 'active'
    )
  THEN
    PERFORM pg_advisory_xact_lock(hashtext('public.profiles.last_active_admin'));

    IF NOT EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.role = 'admin'
        AND p.status = 'active'
        AND p.id <> OLD.id
    ) THEN
      RAISE EXCEPTION 'At least one active admin must remain'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guard_last_active_admin() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_last_active_admin ON public.profiles;
CREATE TRIGGER trg_guard_last_active_admin
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_last_active_admin();

COMMIT;
