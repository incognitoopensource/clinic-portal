-- 0004_review_hardening.sql
-- Applies all SQL/RLS/trigger hardening fixes identified in Story 1.1 code review (F1-F9, F12).

-- F8: Handle NULL emails uniquely in handle_new_user()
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

-- F7 & F3: Support service_role callers and reject past slots in book_appointment_slot()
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

-- F1 & F9: Align cancellation slot release with AD-6 (scheduled -> cancelled) and release on DELETE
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

CREATE OR REPLACE TRIGGER trg_release_slot_on_appointment_delete
  AFTER DELETE ON public.appointments
  FOR EACH ROW
  EXECUTE FUNCTION public.release_slot_on_appointment_cancel();

-- F5: Protect immutable profile fields on non-admin self-updates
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

CREATE OR REPLACE TRIGGER trg_guard_profile_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profile_update();

-- F3: Prevent booked slot mutations, direct booked inserts, invalid doctors, and overlapping slots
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

CREATE OR REPLACE TRIGGER trg_guard_slot_status_update
  BEFORE INSERT OR UPDATE ON public.slots
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_slot_status_update();

-- F1, F2, F3: Enforce AD-6 appointment transitions and role-scoped column immutability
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

-- F1, F2, F12: Enforce pharmacy_orders non-empty items, AD-6 transitions, and role column immutability
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'pharmacy_orders_items_non_empty'
      AND conrelid = 'public.pharmacy_orders'::regclass
  ) THEN
    ALTER TABLE public.pharmacy_orders
      ADD CONSTRAINT pharmacy_orders_items_non_empty
      CHECK (jsonb_array_length(items) > 0);
  END IF;
END;
$$;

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

-- F1, F2: Enforce lab_orders AD-6 transitions and role column immutability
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

-- F3: Enforce active doctor and non-booked inserts on slots policies
ALTER POLICY slots_insert_admin ON public.slots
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

ALTER POLICY slots_insert_doctor ON public.slots
  WITH CHECK (
    (SELECT public.current_user_role()) = 'doctor'
    AND doctor_id = (SELECT auth.uid())
    AND status IN ('available', 'blocked')
  );

ALTER POLICY slots_update_admin ON public.slots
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

-- F4: Enforce active patient status on all patient SELECT/DELETE policies
ALTER POLICY appointments_select_patient ON public.appointments
  USING (
    (SELECT public.current_user_role()) = 'patient'
    AND patient_id = (SELECT auth.uid())
  );

ALTER POLICY attachments_select_patient ON public.appointment_attachments
  USING (
    (SELECT public.current_user_role()) = 'patient'
    AND patient_id = (SELECT auth.uid())
  );

-- F4 & F6: Lock attachment path, uploader, and active appointment lifecycle
ALTER POLICY attachments_insert_patient ON public.appointment_attachments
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

ALTER POLICY attachments_delete_patient ON public.appointment_attachments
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

ALTER POLICY pharmacy_orders_select_patient ON public.pharmacy_orders
  USING (
    (SELECT public.current_user_role()) = 'patient'
    AND patient_id = (SELECT auth.uid())
  );

ALTER POLICY lab_orders_select_patient ON public.lab_orders
  USING (
    (SELECT public.current_user_role()) = 'patient'
    AND patient_id = (SELECT auth.uid())
  );

-- F4 & F6: Enforce active patient status on clinic_files_select and lifecycle lock on updates/deletes
ALTER POLICY clinic_files_select ON storage.objects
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

ALTER POLICY clinic_files_insert ON storage.objects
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

ALTER POLICY clinic_files_update ON storage.objects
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

ALTER POLICY clinic_files_delete ON storage.objects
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

-- Harden function EXECUTE privileges
REVOKE EXECUTE ON FUNCTION public.guard_profile_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_slot_status_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_appointment_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_pharmacy_order_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_lab_order_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.release_slot_on_appointment_cancel() FROM PUBLIC, anon, authenticated;
