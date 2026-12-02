-- 0003_rls_and_trigger_guards.sql
-- Hardens BEFORE UPDATE column/state guards, doctor order ownership checks,
-- slot cancellation release, and function EXECUTE grants.

-- 1. Use OLD.slot_id when releasing booked slot on appointment cancellation
CREATE OR REPLACE FUNCTION public.release_slot_on_appointment_cancel()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.status IN ('scheduled', 'in_progress') AND NEW.status = 'cancelled' THEN
    UPDATE public.slots
    SET status = 'available',
        updated_at = now()
    WHERE id = OLD.slot_id
      AND status = 'booked';
  END IF;
  RETURN NEW;
END;
$$;

-- 2. Guard slot status updates against resetting a booked slot with an active appointment
CREATE OR REPLACE FUNCTION public.guard_slot_status_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.status = 'booked'
    AND NEW.status IS DISTINCT FROM OLD.status
    AND EXISTS (
      SELECT 1
      FROM public.appointments a
      WHERE a.slot_id = OLD.id
        AND a.status IN ('scheduled', 'in_progress')
    )
  THEN
    RAISE EXCEPTION 'Cannot change status of a booked slot while an active appointment exists'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_slot_status_update ON public.slots;
CREATE TRIGGER trg_guard_slot_status_update
  BEFORE UPDATE ON public.slots
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_slot_status_update();

-- 3. Guard patient appointment updates so only status may change
CREATE OR REPLACE FUNCTION public.guard_appointment_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND public.current_user_role() = 'patient' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.slot_id IS DISTINCT FROM OLD.slot_id
      OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
      OR NEW.doctor_id IS DISTINCT FROM OLD.doctor_id
      OR NEW.reason_for_visit IS DISTINCT FROM OLD.reason_for_visit
      OR NEW.medical_history IS DISTINCT FROM OLD.medical_history
      OR NEW.doctor_observations IS DISTINCT FROM OLD.doctor_observations
      OR NEW.booked_by IS DISTINCT FROM OLD.booked_by
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'Patients may only update appointment status'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_appointment_update ON public.appointments;
CREATE TRIGGER trg_guard_appointment_update
  BEFORE UPDATE ON public.appointments
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_appointment_update();

-- 4. Guard pharmacy updates against mutating clinical or FK columns
CREATE OR REPLACE FUNCTION public.guard_pharmacy_order_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND public.current_user_role() = 'pharmacy' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.appointment_id IS DISTINCT FROM OLD.appointment_id
      OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
      OR NEW.doctor_id IS DISTINCT FROM OLD.doctor_id
      OR NEW.items IS DISTINCT FROM OLD.items
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'Pharmacy users may only update fulfillment fields'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_pharmacy_order_update ON public.pharmacy_orders;
CREATE TRIGGER trg_guard_pharmacy_order_update
  BEFORE UPDATE ON public.pharmacy_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_pharmacy_order_update();

-- 5. Guard lab updates against mutating clinical or FK columns
CREATE OR REPLACE FUNCTION public.guard_lab_order_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND public.current_user_role() = 'lab' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.appointment_id IS DISTINCT FROM OLD.appointment_id
      OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
      OR NEW.doctor_id IS DISTINCT FROM OLD.doctor_id
      OR NEW.test_name IS DISTINCT FROM OLD.test_name
      OR NEW.clinical_notes IS DISTINCT FROM OLD.clinical_notes
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'Lab users may only update test status and result fields'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_lab_order_update ON public.lab_orders;
CREATE TRIGGER trg_guard_lab_order_update
  BEFORE UPDATE ON public.lab_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_lab_order_update();

-- 6. Tighten doctor insert/update policies on pharmacy_orders and lab_orders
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

-- 7. Harden function EXECUTE privileges
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.release_slot_on_appointment_cancel() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_slot_status_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_appointment_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_pharmacy_order_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_lab_order_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.book_appointment_slot(uuid, uuid, text, text) FROM PUBLIC, anon;
