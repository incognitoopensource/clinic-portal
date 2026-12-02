-- 0001_init.sql
-- Small Clinic Appointment, Consultation, Pharmacy & Lab Portal
-- Core schema, AD-1..AD-6 invariants, RLS policies, atomic booking RPC, and private storage.

-- 1. Extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 2. Schema Grants (Data API exposure with RLS enforcing row access)
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- 3. Core Tables
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'patient'
    CHECK (role IN ('patient', 'admin', 'doctor', 'pharmacy', 'lab')),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  specialty text,
  phone text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'available'
    CHECK (status IN ('available', 'booked', 'blocked')),
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT slots_valid_time_range CHECK (ends_at > starts_at)
);

CREATE TABLE IF NOT EXISTS public.appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slot_id uuid NOT NULL REFERENCES public.slots(id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  doctor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'in_progress', 'completed', 'cancelled')),
  reason_for_visit text,
  medical_history text,
  doctor_observations text,
  booked_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.appointment_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  patient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  storage_path text NOT NULL UNIQUE,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
  uploaded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pharmacy_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  patient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  doctor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'preparing', 'delivered')),
  items jsonb NOT NULL
    CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) > 0),
  notes text,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.lab_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  patient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  doctor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  test_name text NOT NULL,
  status text NOT NULL DEFAULT 'ordered'
    CHECK (status IN ('ordered', 'sample_collected', 'completed')),
  clinical_notes text,
  result_notes text,
  report_storage_path text,
  report_file_name text,
  report_mime_type text,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Indexes (FK indexes, query indexes, and AD-3 partial unique index)
CREATE INDEX IF NOT EXISTS idx_profiles_role_status
  ON public.profiles (role, status);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_doctor_slot_window
  ON public.slots (doctor_id, starts_at, ends_at);

CREATE INDEX IF NOT EXISTS idx_slots_doctor_starts
  ON public.slots (doctor_id, starts_at);

CREATE INDEX IF NOT EXISTS idx_slots_status_starts
  ON public.slots (status, starts_at);

CREATE INDEX IF NOT EXISTS idx_slots_created_by
  ON public.slots (created_by);

-- AD-3: Enforce at most one active appointment per slot at the DB level
CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_appointment_per_slot
  ON public.appointments (slot_id)
  WHERE status IN ('scheduled', 'in_progress');

CREATE INDEX IF NOT EXISTS idx_appointments_patient_id
  ON public.appointments (patient_id);

CREATE INDEX IF NOT EXISTS idx_appointments_doctor_id
  ON public.appointments (doctor_id, status);

CREATE INDEX IF NOT EXISTS idx_appointments_slot_id
  ON public.appointments (slot_id);

CREATE INDEX IF NOT EXISTS idx_appointments_booked_by
  ON public.appointments (booked_by);

CREATE INDEX IF NOT EXISTS idx_appointment_attachments_appointment_id
  ON public.appointment_attachments (appointment_id);

CREATE INDEX IF NOT EXISTS idx_appointment_attachments_patient_id
  ON public.appointment_attachments (patient_id);

CREATE INDEX IF NOT EXISTS idx_appointment_attachments_uploaded_by
  ON public.appointment_attachments (uploaded_by);

CREATE INDEX IF NOT EXISTS idx_pharmacy_orders_appointment_id
  ON public.pharmacy_orders (appointment_id);

CREATE INDEX IF NOT EXISTS idx_pharmacy_orders_patient_id
  ON public.pharmacy_orders (patient_id);

CREATE INDEX IF NOT EXISTS idx_pharmacy_orders_doctor_id
  ON public.pharmacy_orders (doctor_id);

CREATE INDEX IF NOT EXISTS idx_pharmacy_orders_status
  ON public.pharmacy_orders (status, created_at);

CREATE INDEX IF NOT EXISTS idx_pharmacy_orders_updated_by
  ON public.pharmacy_orders (updated_by);

CREATE INDEX IF NOT EXISTS idx_lab_orders_appointment_id
  ON public.lab_orders (appointment_id);

CREATE INDEX IF NOT EXISTS idx_lab_orders_patient_id
  ON public.lab_orders (patient_id);

CREATE INDEX IF NOT EXISTS idx_lab_orders_doctor_id
  ON public.lab_orders (doctor_id);

CREATE INDEX IF NOT EXISTS idx_lab_orders_status
  ON public.lab_orders (status, created_at);

CREATE INDEX IF NOT EXISTS idx_lab_orders_updated_by
  ON public.lab_orders (updated_by);

-- 5. Timestamp Maintenance Trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_slots_updated_at ON public.slots;
CREATE TRIGGER trg_slots_updated_at
  BEFORE UPDATE ON public.slots
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_appointments_updated_at ON public.appointments;
CREATE TRIGGER trg_appointments_updated_at
  BEFORE UPDATE ON public.appointments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_pharmacy_orders_updated_at ON public.pharmacy_orders;
CREATE TRIGGER trg_pharmacy_orders_updated_at
  BEFORE UPDATE ON public.pharmacy_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_lab_orders_updated_at ON public.lab_orders;
CREATE TRIGGER trg_lab_orders_updated_at
  BEFORE UPDATE ON public.lab_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 6. AD-1: Signup Trigger (always enforces role = 'patient')
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_full_name text;
  v_email text;
BEGIN
  v_full_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'Patient'
  );
  v_email := COALESCE(
    NULLIF(trim(NEW.email), ''),
    NEW.id::text || '@no-email.local'
  );

  INSERT INTO public.profiles (id, email, full_name, role, status)
  VALUES (
    NEW.id,
    v_email,
    v_full_name,
    'patient',
    'active'
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- 7. AD-2: Role Lookup Helper
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT role
  FROM public.profiles
  WHERE id = (SELECT auth.uid())
    AND status = 'active';
$$;

REVOKE EXECUTE ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated, service_role;

-- 8. AD-3: Atomic Slot Booking RPC & Cancellation Sync
CREATE OR REPLACE FUNCTION public.book_appointment_slot(
  p_slot_id uuid,
  p_patient_id uuid DEFAULT NULL,
  p_reason_for_visit text DEFAULT NULL,
  p_medical_history text DEFAULT NULL
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_caller_role text;
  v_caller_status text;
  v_patient_id uuid;
  v_slot public.slots%ROWTYPE;
  v_appointment public.appointments%ROWTYPE;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    IF current_user = 'service_role' OR (auth.jwt() ->> 'role') = 'service_role' THEN
      v_caller_role := 'admin';
    ELSE
      RAISE EXCEPTION 'Authentication required to book an appointment slot'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    SELECT role, status
    INTO v_caller_role, v_caller_status
    FROM public.profiles
    WHERE id = v_caller_id;

    IF v_caller_role IS NULL OR v_caller_status <> 'active' THEN
      RAISE EXCEPTION 'Active user profile is required'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_caller_role = 'patient' THEN
    v_patient_id := COALESCE(p_patient_id, v_caller_id);
    IF v_patient_id <> v_caller_id THEN
      RAISE EXCEPTION 'Patients may only book appointments for themselves'
        USING ERRCODE = '42501';
    END IF;
  ELSIF v_caller_role = 'admin' THEN
    IF p_patient_id IS NULL THEN
      RAISE EXCEPTION 'p_patient_id is required when an admin or service_role assigns a slot'
        USING ERRCODE = '22023';
    END IF;
    v_patient_id := p_patient_id;
    IF NOT EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE id = v_patient_id
        AND role = 'patient'
        AND status = 'active'
    ) THEN
      RAISE EXCEPTION 'Target patient profile not found or inactive'
        USING ERRCODE = '22023';
    END IF;
  ELSE
    RAISE EXCEPTION 'Only patients or admins may book appointment slots'
      USING ERRCODE = '42501';
  END IF;

  -- Lock the slot row exclusively for the remainder of the transaction
  SELECT *
  INTO v_slot
  FROM public.slots
  WHERE id = p_slot_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Slot not found'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_slot.status <> 'available' THEN
    RAISE EXCEPTION 'Slot is not available for booking'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_slot.ends_at <= now() THEN
    RAISE EXCEPTION 'Cannot book an expired slot'
      USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = v_slot.doctor_id
      AND role = 'doctor'
      AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Assigned doctor is not active'
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.slots
  SET status = 'booked',
      updated_at = now()
  WHERE id = v_slot.id;

  INSERT INTO public.appointments (
    slot_id,
    patient_id,
    doctor_id,
    status,
    reason_for_visit,
    medical_history,
    booked_by
  ) VALUES (
    v_slot.id,
    v_patient_id,
    v_slot.doctor_id,
    'scheduled',
    NULLIF(trim(COALESCE(p_reason_for_visit, '')), ''),
    NULLIF(trim(COALESCE(p_medical_history, '')), ''),
    v_caller_id
  )
  RETURNING * INTO v_appointment;

  RETURN v_appointment;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.book_appointment_slot(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.book_appointment_slot(uuid, uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.release_slot_on_appointment_cancel()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('scheduled', 'in_progress') THEN
      UPDATE public.slots
      SET status = 'available',
          updated_at = now()
      WHERE id = OLD.slot_id
        AND status = 'booked';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status = 'scheduled' AND NEW.status = 'cancelled' THEN
    UPDATE public.slots
    SET status = 'available',
        updated_at = now()
    WHERE id = OLD.slot_id
      AND status = 'booked';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.release_slot_on_appointment_cancel() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_release_slot_on_appointment_cancel ON public.appointments;
CREATE TRIGGER trg_release_slot_on_appointment_cancel
  AFTER UPDATE OF status ON public.appointments
  FOR EACH ROW
  EXECUTE FUNCTION public.release_slot_on_appointment_cancel();

DROP TRIGGER IF EXISTS trg_release_slot_on_appointment_delete ON public.appointments;
CREATE TRIGGER trg_release_slot_on_appointment_delete
  AFTER DELETE ON public.appointments
  FOR EACH ROW
  EXECUTE FUNCTION public.release_slot_on_appointment_cancel();

CREATE OR REPLACE FUNCTION public.guard_profile_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND public.current_user_role() <> 'admin' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.email IS DISTINCT FROM OLD.email
      OR NEW.role IS DISTINCT FROM OLD.role
      OR NEW.status IS DISTINCT FROM OLD.status
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
      OR (OLD.role <> 'doctor' AND NEW.specialty IS DISTINCT FROM OLD.specialty)
    THEN
      RAISE EXCEPTION 'Users may not modify immutable profile fields'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guard_profile_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_profile_update ON public.profiles;
CREATE TRIGGER trg_guard_profile_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profile_update();

CREATE OR REPLACE FUNCTION public.guard_slot_status_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'booked' THEN
      RAISE EXCEPTION 'Slots cannot be inserted directly with status booked'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.doctor_id IS DISTINCT FROM OLD.doctor_id) THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = NEW.doctor_id
        AND p.role = 'doctor'
        AND p.status = 'active'
    ) THEN
      RAISE EXCEPTION 'Slot doctor_id must reference an active doctor profile'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'booked' THEN
    IF (
      NEW.status IS DISTINCT FROM OLD.status
      OR NEW.doctor_id IS DISTINCT FROM OLD.doctor_id
      OR NEW.starts_at IS DISTINCT FROM OLD.starts_at
      OR NEW.ends_at IS DISTINCT FROM OLD.ends_at
    ) AND EXISTS (
      SELECT 1
      FROM public.appointments a
      WHERE a.slot_id = OLD.id
        AND a.status IN ('scheduled', 'in_progress')
    ) THEN
      RAISE EXCEPTION 'Cannot modify a booked slot while an active appointment exists'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF TG_OP = 'INSERT'
    OR NEW.doctor_id IS DISTINCT FROM OLD.doctor_id
    OR NEW.starts_at IS DISTINCT FROM OLD.starts_at
    OR NEW.ends_at IS DISTINCT FROM OLD.ends_at
  THEN
    IF EXISTS (
      SELECT 1
      FROM public.slots s
      WHERE s.doctor_id = NEW.doctor_id
        AND s.id IS DISTINCT FROM NEW.id
        AND s.starts_at < NEW.ends_at
        AND s.ends_at > NEW.starts_at
    ) THEN
      RAISE EXCEPTION 'Slot overlaps an existing slot for this doctor'
        USING ERRCODE = '23P01';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guard_slot_status_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_slot_status_update ON public.slots;
CREATE TRIGGER trg_guard_slot_status_update
  BEFORE INSERT OR UPDATE ON public.slots
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_slot_status_update();

CREATE OR REPLACE FUNCTION public.guard_appointment_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role text;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (
      (OLD.status = 'scheduled' AND NEW.status IN ('in_progress', 'cancelled'))
      OR (OLD.status = 'in_progress' AND NEW.status = 'completed')
    ) THEN
      RAISE EXCEPTION 'Invalid appointment status transition from % to %', OLD.status, NEW.status
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    IF NEW.slot_id IS DISTINCT FROM OLD.slot_id
      OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
      OR NEW.doctor_id IS DISTINCT FROM OLD.doctor_id
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'Appointment slot, patient, doctor, and created_at are immutable'
        USING ERRCODE = '42501';
    END IF;

    v_role := public.current_user_role();
    IF v_role = 'patient' THEN
      IF NEW.reason_for_visit IS DISTINCT FROM OLD.reason_for_visit
        OR NEW.medical_history IS DISTINCT FROM OLD.medical_history
        OR NEW.doctor_observations IS DISTINCT FROM OLD.doctor_observations
        OR NEW.booked_by IS DISTINCT FROM OLD.booked_by
      THEN
        RAISE EXCEPTION 'Patients may only update appointment status'
          USING ERRCODE = '42501';
      END IF;
    ELSIF v_role = 'doctor' THEN
      IF NEW.reason_for_visit IS DISTINCT FROM OLD.reason_for_visit
        OR NEW.medical_history IS DISTINCT FROM OLD.medical_history
        OR NEW.booked_by IS DISTINCT FROM OLD.booked_by
      THEN
        RAISE EXCEPTION 'Doctors may only update appointment status and observations'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guard_appointment_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_appointment_update ON public.appointments;
CREATE TRIGGER trg_guard_appointment_update
  BEFORE UPDATE ON public.appointments
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_appointment_update();

CREATE OR REPLACE FUNCTION public.guard_pharmacy_order_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role text;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (
      (OLD.status = 'pending' AND NEW.status = 'preparing')
      OR (OLD.status = 'preparing' AND NEW.status = 'delivered')
    ) THEN
      RAISE EXCEPTION 'Invalid pharmacy order status transition from % to %', OLD.status, NEW.status
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.appointment_id IS DISTINCT FROM OLD.appointment_id
      OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
      OR NEW.doctor_id IS DISTINCT FROM OLD.doctor_id
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'Pharmacy order identity fields are immutable'
        USING ERRCODE = '42501';
    END IF;

    v_role := public.current_user_role();
    IF v_role = 'pharmacy' THEN
      IF NEW.items IS DISTINCT FROM OLD.items THEN
        RAISE EXCEPTION 'Pharmacy users may only update fulfillment fields'
          USING ERRCODE = '42501';
      END IF;
      IF NEW.updated_by IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'updated_by must match authenticated pharmacy user'
          USING ERRCODE = '42501';
      END IF;
    ELSIF v_role = 'doctor' THEN
      IF NEW.status IS DISTINCT FROM OLD.status
        OR NEW.updated_by IS DISTINCT FROM OLD.updated_by
        OR (OLD.status <> 'pending' AND NEW.items IS DISTINCT FROM OLD.items)
      THEN
        RAISE EXCEPTION 'Doctors may not mutate pharmacy fulfillment status or items after preparation starts'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guard_pharmacy_order_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_pharmacy_order_update ON public.pharmacy_orders;
CREATE TRIGGER trg_guard_pharmacy_order_update
  BEFORE UPDATE ON public.pharmacy_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_pharmacy_order_update();

CREATE OR REPLACE FUNCTION public.guard_lab_order_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role text;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (
      (OLD.status = 'ordered' AND NEW.status = 'sample_collected')
      OR (OLD.status = 'sample_collected' AND NEW.status = 'completed')
    ) THEN
      RAISE EXCEPTION 'Invalid lab order status transition from % to %', OLD.status, NEW.status
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.appointment_id IS DISTINCT FROM OLD.appointment_id
      OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
      OR NEW.doctor_id IS DISTINCT FROM OLD.doctor_id
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'Lab order identity fields are immutable'
        USING ERRCODE = '42501';
    END IF;

    v_role := public.current_user_role();
    IF v_role = 'lab' THEN
      IF NEW.test_name IS DISTINCT FROM OLD.test_name
        OR NEW.clinical_notes IS DISTINCT FROM OLD.clinical_notes
      THEN
        RAISE EXCEPTION 'Lab users may only update test status and result fields'
          USING ERRCODE = '42501';
      END IF;
      IF NEW.updated_by IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'updated_by must match authenticated lab user'
          USING ERRCODE = '42501';
      END IF;
    ELSIF v_role = 'doctor' THEN
      IF NEW.status IS DISTINCT FROM OLD.status
        OR NEW.result_notes IS DISTINCT FROM OLD.result_notes
        OR NEW.report_storage_path IS DISTINCT FROM OLD.report_storage_path
        OR NEW.report_file_name IS DISTINCT FROM OLD.report_file_name
        OR NEW.report_mime_type IS DISTINCT FROM OLD.report_mime_type
        OR NEW.updated_by IS DISTINCT FROM OLD.updated_by
        OR (OLD.status <> 'ordered' AND NEW.test_name IS DISTINCT FROM OLD.test_name)
      THEN
        RAISE EXCEPTION 'Doctors may not mutate lab fulfillment results or test name after collection'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guard_lab_order_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_lab_order_update ON public.lab_orders;
CREATE TRIGGER trg_guard_lab_order_update
  BEFORE UPDATE ON public.lab_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_lab_order_update();

-- 9. Table Privileges & Row-Level Security (AD-2)
REVOKE ALL ON public.profiles, public.slots, public.appointments, public.appointment_attachments, public.pharmacy_orders, public.lab_orders FROM PUBLIC;
REVOKE ALL ON public.profiles, public.slots, public.appointments, public.appointment_attachments, public.pharmacy_orders, public.lab_orders FROM anon;
-- Allow anon SELECT on profiles only for schema health checks; RLS blocks all rows when unauthenticated.
GRANT SELECT ON public.profiles TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles, public.slots, public.appointments, public.appointment_attachments, public.pharmacy_orders, public.lab_orders TO authenticated, service_role;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pharmacy_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lab_orders ENABLE ROW LEVEL SECURITY;

-- profiles policies
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS profiles_select_admin ON public.profiles;
CREATE POLICY profiles_select_admin ON public.profiles
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin');

DROP POLICY IF EXISTS profiles_select_active_doctors ON public.profiles;
CREATE POLICY profiles_select_active_doctors ON public.profiles
  FOR SELECT TO authenticated
  USING (role = 'doctor' AND status = 'active');

DROP POLICY IF EXISTS profiles_select_clinical_staff ON public.profiles;
CREATE POLICY profiles_select_clinical_staff ON public.profiles
  FOR SELECT TO authenticated
  USING (
    (SELECT public.current_user_role()) IN ('doctor', 'pharmacy', 'lab')
    AND role IN ('patient', 'doctor')
  );

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (
    id = (SELECT auth.uid())
    AND role = (SELECT public.current_user_role())
    AND status = 'active'
  );

DROP POLICY IF EXISTS profiles_update_admin ON public.profiles;
CREATE POLICY profiles_update_admin ON public.profiles
  FOR UPDATE TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin')
  WITH CHECK ((SELECT public.current_user_role()) = 'admin');

-- slots policies
DROP POLICY IF EXISTS slots_select_admin ON public.slots;
CREATE POLICY slots_select_admin ON public.slots
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin');

DROP POLICY IF EXISTS slots_select_doctor ON public.slots;
CREATE POLICY slots_select_doctor ON public.slots
  FOR SELECT TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'doctor'
    AND doctor_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS slots_select_patient ON public.slots;
CREATE POLICY slots_select_patient ON public.slots
  FOR SELECT TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'patient'
    AND (
      status = 'available'
      OR EXISTS (
        SELECT 1
        FROM public.appointments a
        WHERE a.slot_id = slots.id
          AND a.patient_id = (SELECT auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS slots_insert_admin ON public.slots;
CREATE POLICY slots_insert_admin ON public.slots
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.current_user_role()) = 'admin'
    AND status IN ('available', 'blocked')
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = slots.doctor_id
        AND p.role = 'doctor'
        AND p.status = 'active'
    )
  );

DROP POLICY IF EXISTS slots_insert_doctor ON public.slots;
CREATE POLICY slots_insert_doctor ON public.slots
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.current_user_role()) = 'doctor'
    AND doctor_id = (SELECT auth.uid())
    AND status IN ('available', 'blocked')
  );

DROP POLICY IF EXISTS slots_update_admin ON public.slots;
CREATE POLICY slots_update_admin ON public.slots
  FOR UPDATE TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin')
  WITH CHECK (
    (SELECT public.current_user_role()) = 'admin'
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = slots.doctor_id
        AND p.role = 'doctor'
        AND p.status = 'active'
    )
  );

DROP POLICY IF EXISTS slots_update_doctor ON public.slots;
CREATE POLICY slots_update_doctor ON public.slots
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'doctor'
    AND doctor_id = (SELECT auth.uid())
  )
  WITH CHECK (
    (SELECT public.current_user_role()) = 'doctor'
    AND doctor_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS slots_delete_admin ON public.slots;
CREATE POLICY slots_delete_admin ON public.slots
  FOR DELETE TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin');

-- appointments policies (inserts go exclusively through book_appointment_slot RPC)
DROP POLICY IF EXISTS appointments_select_patient ON public.appointments;
CREATE POLICY appointments_select_patient ON public.appointments
  FOR SELECT TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'patient'
    AND patient_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS appointments_select_doctor ON public.appointments;
CREATE POLICY appointments_select_doctor ON public.appointments
  FOR SELECT TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'doctor'
    AND doctor_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS appointments_select_admin ON public.appointments;
CREATE POLICY appointments_select_admin ON public.appointments
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin');

DROP POLICY IF EXISTS appointments_update_admin ON public.appointments;
CREATE POLICY appointments_update_admin ON public.appointments
  FOR UPDATE TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin')
  WITH CHECK ((SELECT public.current_user_role()) = 'admin');

DROP POLICY IF EXISTS appointments_update_doctor ON public.appointments;
CREATE POLICY appointments_update_doctor ON public.appointments
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'doctor'
    AND doctor_id = (SELECT auth.uid())
  )
  WITH CHECK (
    (SELECT public.current_user_role()) = 'doctor'
    AND doctor_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS appointments_cancel_patient ON public.appointments;
CREATE POLICY appointments_cancel_patient ON public.appointments
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'patient'
    AND patient_id = (SELECT auth.uid())
    AND status = 'scheduled'
  )
  WITH CHECK (
    (SELECT public.current_user_role()) = 'patient'
    AND patient_id = (SELECT auth.uid())
    AND status = 'cancelled'
  );

-- appointment_attachments policies
DROP POLICY IF EXISTS attachments_select_patient ON public.appointment_attachments;
CREATE POLICY attachments_select_patient ON public.appointment_attachments
  FOR SELECT TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'patient'
    AND patient_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS attachments_select_doctor ON public.appointment_attachments;
CREATE POLICY attachments_select_doctor ON public.appointment_attachments
  FOR SELECT TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'doctor'
    AND EXISTS (
      SELECT 1
      FROM public.appointments a
      WHERE a.id = appointment_attachments.appointment_id
        AND a.doctor_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS attachments_select_admin ON public.appointment_attachments;
CREATE POLICY attachments_select_admin ON public.appointment_attachments
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin');

DROP POLICY IF EXISTS attachments_insert_patient ON public.appointment_attachments;
CREATE POLICY attachments_insert_patient ON public.appointment_attachments
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.current_user_role()) = 'patient'
    AND patient_id = (SELECT auth.uid())
    AND uploaded_by = (SELECT auth.uid())
    AND storage_path LIKE ('prescriptions/' || appointment_id::text || '/%')
    AND EXISTS (
      SELECT 1
      FROM public.appointments a
      WHERE a.id = appointment_attachments.appointment_id
        AND a.patient_id = (SELECT auth.uid())
        AND a.status IN ('scheduled', 'in_progress')
    )
  );

DROP POLICY IF EXISTS attachments_insert_admin ON public.appointment_attachments;
CREATE POLICY attachments_insert_admin ON public.appointment_attachments
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_user_role()) = 'admin');

DROP POLICY IF EXISTS attachments_delete_patient ON public.appointment_attachments;
CREATE POLICY attachments_delete_patient ON public.appointment_attachments
  FOR DELETE TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'patient'
    AND patient_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.appointments a
      WHERE a.id = appointment_attachments.appointment_id
        AND a.patient_id = (SELECT auth.uid())
        AND a.status IN ('scheduled', 'in_progress')
    )
  );

DROP POLICY IF EXISTS attachments_delete_admin ON public.appointment_attachments;
CREATE POLICY attachments_delete_admin ON public.appointment_attachments
  FOR DELETE TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin');

-- pharmacy_orders policies
DROP POLICY IF EXISTS pharmacy_orders_select_patient ON public.pharmacy_orders;
CREATE POLICY pharmacy_orders_select_patient ON public.pharmacy_orders
  FOR SELECT TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'patient'
    AND patient_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS pharmacy_orders_select_doctor ON public.pharmacy_orders;
CREATE POLICY pharmacy_orders_select_doctor ON public.pharmacy_orders
  FOR SELECT TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'doctor'
    AND doctor_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS pharmacy_orders_select_pharmacy ON public.pharmacy_orders;
CREATE POLICY pharmacy_orders_select_pharmacy ON public.pharmacy_orders
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_role()) = 'pharmacy');

DROP POLICY IF EXISTS pharmacy_orders_select_admin ON public.pharmacy_orders;
CREATE POLICY pharmacy_orders_select_admin ON public.pharmacy_orders
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin');

DROP POLICY IF EXISTS pharmacy_orders_insert_doctor ON public.pharmacy_orders;
CREATE POLICY pharmacy_orders_insert_doctor ON public.pharmacy_orders
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.current_user_role()) = 'doctor'
    AND doctor_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.appointments a
      WHERE a.id = pharmacy_orders.appointment_id
        AND a.doctor_id = (SELECT auth.uid())
        AND a.patient_id = pharmacy_orders.patient_id
    )
  );

DROP POLICY IF EXISTS pharmacy_orders_update_pharmacy ON public.pharmacy_orders;
CREATE POLICY pharmacy_orders_update_pharmacy ON public.pharmacy_orders
  FOR UPDATE TO authenticated
  USING ((SELECT public.current_user_role()) = 'pharmacy')
  WITH CHECK ((SELECT public.current_user_role()) = 'pharmacy');

DROP POLICY IF EXISTS pharmacy_orders_update_doctor ON public.pharmacy_orders;
CREATE POLICY pharmacy_orders_update_doctor ON public.pharmacy_orders
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'doctor'
    AND doctor_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.appointments a
      WHERE a.id = pharmacy_orders.appointment_id
        AND a.doctor_id = (SELECT auth.uid())
        AND a.patient_id = pharmacy_orders.patient_id
    )
  )
  WITH CHECK (
    (SELECT public.current_user_role()) = 'doctor'
    AND doctor_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.appointments a
      WHERE a.id = pharmacy_orders.appointment_id
        AND a.doctor_id = (SELECT auth.uid())
        AND a.patient_id = pharmacy_orders.patient_id
    )
  );

-- lab_orders policies
DROP POLICY IF EXISTS lab_orders_select_patient ON public.lab_orders;
CREATE POLICY lab_orders_select_patient ON public.lab_orders
  FOR SELECT TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'patient'
    AND patient_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS lab_orders_select_doctor ON public.lab_orders;
CREATE POLICY lab_orders_select_doctor ON public.lab_orders
  FOR SELECT TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'doctor'
    AND doctor_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS lab_orders_select_lab ON public.lab_orders;
CREATE POLICY lab_orders_select_lab ON public.lab_orders
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_role()) = 'lab');

DROP POLICY IF EXISTS lab_orders_select_admin ON public.lab_orders;
CREATE POLICY lab_orders_select_admin ON public.lab_orders
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin');

DROP POLICY IF EXISTS lab_orders_insert_doctor ON public.lab_orders;
CREATE POLICY lab_orders_insert_doctor ON public.lab_orders
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.current_user_role()) = 'doctor'
    AND doctor_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.appointments a
      WHERE a.id = lab_orders.appointment_id
        AND a.doctor_id = (SELECT auth.uid())
        AND a.patient_id = lab_orders.patient_id
    )
  );

DROP POLICY IF EXISTS lab_orders_update_lab ON public.lab_orders;
CREATE POLICY lab_orders_update_lab ON public.lab_orders
  FOR UPDATE TO authenticated
  USING ((SELECT public.current_user_role()) = 'lab')
  WITH CHECK ((SELECT public.current_user_role()) = 'lab');

DROP POLICY IF EXISTS lab_orders_update_doctor ON public.lab_orders;
CREATE POLICY lab_orders_update_doctor ON public.lab_orders
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'doctor'
    AND doctor_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.appointments a
      WHERE a.id = lab_orders.appointment_id
        AND a.doctor_id = (SELECT auth.uid())
        AND a.patient_id = lab_orders.patient_id
    )
  )
  WITH CHECK (
    (SELECT public.current_user_role()) = 'doctor'
    AND doctor_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.appointments a
      WHERE a.id = lab_orders.appointment_id
        AND a.doctor_id = (SELECT auth.uid())
        AND a.patient_id = lab_orders.patient_id
    )
  );

-- 10. AD-4: Private Storage Bucket & Storage Object RLS Policies
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'clinic-files',
  'clinic-files',
  false,
  10485760,
  ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $$
BEGIN
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
EXCEPTION
  WHEN insufficient_privilege THEN
    NULL;
END;
$$;

DROP POLICY IF EXISTS clinic_files_select ON storage.objects;
CREATE POLICY clinic_files_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'clinic-files'
    AND (
      (SELECT public.current_user_role()) = 'admin'
      OR (
        (storage.foldername(name))[1] = 'prescriptions'
        AND (
          (
            (SELECT public.current_user_role()) = 'patient'
            AND EXISTS (
              SELECT 1
              FROM public.appointments a
              WHERE a.id::text = (storage.foldername(name))[2]
                AND a.patient_id = (SELECT auth.uid())
            )
          )
          OR (
            (SELECT public.current_user_role()) = 'doctor'
            AND EXISTS (
              SELECT 1
              FROM public.appointments a
              WHERE a.id::text = (storage.foldername(name))[2]
                AND a.doctor_id = (SELECT auth.uid())
            )
          )
        )
      )
      OR (
        (storage.foldername(name))[1] = 'lab-reports'
        AND (
          (SELECT public.current_user_role()) = 'lab'
          OR (
            (SELECT public.current_user_role()) = 'patient'
            AND EXISTS (
              SELECT 1
              FROM public.lab_orders lo
              WHERE lo.id::text = (storage.foldername(name))[2]
                AND lo.patient_id = (SELECT auth.uid())
            )
          )
          OR (
            (SELECT public.current_user_role()) = 'doctor'
            AND EXISTS (
              SELECT 1
              FROM public.lab_orders lo
              WHERE lo.id::text = (storage.foldername(name))[2]
                AND lo.doctor_id = (SELECT auth.uid())
            )
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS clinic_files_insert ON storage.objects;
CREATE POLICY clinic_files_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'clinic-files'
    AND (
      (SELECT public.current_user_role()) = 'admin'
      OR (
        (storage.foldername(name))[1] = 'prescriptions'
        AND (SELECT public.current_user_role()) = 'patient'
        AND EXISTS (
          SELECT 1
          FROM public.appointments a
          WHERE a.id::text = (storage.foldername(name))[2]
            AND a.patient_id = (SELECT auth.uid())
            AND a.status IN ('scheduled', 'in_progress')
        )
      )
      OR (
        (storage.foldername(name))[1] = 'lab-reports'
        AND (SELECT public.current_user_role()) = 'lab'
        AND EXISTS (
          SELECT 1
          FROM public.lab_orders lo
          WHERE lo.id::text = (storage.foldername(name))[2]
            AND lo.status <> 'completed'
        )
      )
    )
  );

DROP POLICY IF EXISTS clinic_files_update ON storage.objects;
CREATE POLICY clinic_files_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'clinic-files'
    AND (
      (SELECT public.current_user_role()) = 'admin'
      OR (
        (storage.foldername(name))[1] = 'prescriptions'
        AND (SELECT public.current_user_role()) = 'patient'
        AND EXISTS (
          SELECT 1
          FROM public.appointments a
          WHERE a.id::text = (storage.foldername(name))[2]
            AND a.patient_id = (SELECT auth.uid())
            AND a.status IN ('scheduled', 'in_progress')
        )
      )
      OR (
        (storage.foldername(name))[1] = 'lab-reports'
        AND (SELECT public.current_user_role()) = 'lab'
        AND EXISTS (
          SELECT 1
          FROM public.lab_orders lo
          WHERE lo.id::text = (storage.foldername(name))[2]
            AND lo.status <> 'completed'
        )
      )
    )
  )
  WITH CHECK (
    bucket_id = 'clinic-files'
    AND (
      (SELECT public.current_user_role()) = 'admin'
      OR (
        (storage.foldername(name))[1] = 'prescriptions'
        AND (SELECT public.current_user_role()) = 'patient'
        AND EXISTS (
          SELECT 1
          FROM public.appointments a
          WHERE a.id::text = (storage.foldername(name))[2]
            AND a.patient_id = (SELECT auth.uid())
            AND a.status IN ('scheduled', 'in_progress')
        )
      )
      OR (
        (storage.foldername(name))[1] = 'lab-reports'
        AND (SELECT public.current_user_role()) = 'lab'
        AND EXISTS (
          SELECT 1
          FROM public.lab_orders lo
          WHERE lo.id::text = (storage.foldername(name))[2]
            AND lo.status <> 'completed'
        )
      )
    )
  );

DROP POLICY IF EXISTS clinic_files_delete ON storage.objects;
CREATE POLICY clinic_files_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'clinic-files'
    AND (
      (SELECT public.current_user_role()) = 'admin'
      OR (
        (storage.foldername(name))[1] = 'prescriptions'
        AND (SELECT public.current_user_role()) = 'patient'
        AND EXISTS (
          SELECT 1
          FROM public.appointments a
          WHERE a.id::text = (storage.foldername(name))[2]
            AND a.patient_id = (SELECT auth.uid())
            AND a.status IN ('scheduled', 'in_progress')
        )
      )
      OR (
        (storage.foldername(name))[1] = 'lab-reports'
        AND (SELECT public.current_user_role()) = 'lab'
        AND EXISTS (
          SELECT 1
          FROM public.lab_orders lo
          WHERE lo.id::text = (storage.foldername(name))[2]
            AND lo.status <> 'completed'
        )
      )
    )
  );
