-- 0006_appointment_coordination.sql
-- Story 2.2 — Admin appointment assignment, cancellation, and rescheduling.
--
-- AD-3: rescheduling must move the existing appointment row, book the target
-- slot, and release the previous slot in one transaction. Authenticated callers
-- may never move `slot_id` directly, so the reschedule RPC turns on a
-- transaction-local flag that the appointment guard honours for exactly the
-- duration of the move.

BEGIN;

-- 1. Appointment guard: narrow, flag-gated exception for `slot_id` -----------
-- Everything else from 0004 is preserved: status transitions, immutable
-- patient/doctor/created_at, and role-scoped clinical column rules.
CREATE OR REPLACE FUNCTION public.guard_appointment_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role text;
  v_reschedule_allowed boolean;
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
    v_reschedule_allowed :=
      COALESCE(current_setting('app.allow_appointment_reschedule', true), 'off') = 'on';

    IF NEW.slot_id IS DISTINCT FROM OLD.slot_id AND NOT v_reschedule_allowed THEN
      RAISE EXCEPTION 'Appointment slot, patient, doctor, and created_at are immutable'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.patient_id IS DISTINCT FROM OLD.patient_id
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

-- 2. Release the previous slot when an appointment moves ---------------------
-- `release_slot_on_appointment_cancel` only reacts to status changes, so a
-- reschedule needs its own AFTER trigger on `slot_id`.
CREATE OR REPLACE FUNCTION public.release_previous_slot_on_reschedule()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.slot_id IS DISTINCT FROM NEW.slot_id
    AND OLD.status IN ('scheduled', 'in_progress')
  THEN
    UPDATE public.slots
    SET status = 'available',
        updated_at = now()
    WHERE id = OLD.slot_id
      AND status = 'booked';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.release_previous_slot_on_reschedule() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_release_previous_slot_on_reschedule ON public.appointments;
CREATE TRIGGER trg_release_previous_slot_on_reschedule
  AFTER UPDATE OF slot_id ON public.appointments
  FOR EACH ROW
  EXECUTE FUNCTION public.release_previous_slot_on_reschedule();

-- 3. Atomic same-doctor reschedule RPC --------------------------------------
-- Locks the appointment and the target slot, validates the whole move, books
-- the target slot, moves only `slot_id`, and lets the trigger above release
-- the previous slot — all inside one transaction.
CREATE OR REPLACE FUNCTION public.reschedule_appointment_slot(
  p_appointment_id uuid,
  p_slot_id uuid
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
  v_appointment public.appointments%ROWTYPE;
  v_target_slot public.slots%ROWTYPE;
  v_updated public.appointments%ROWTYPE;
BEGIN
  v_caller_id := auth.uid();

  IF v_caller_id IS NULL THEN
    IF current_user = 'service_role' OR (auth.jwt() ->> 'role') = 'service_role' THEN
      v_caller_role := 'admin';
    ELSE
      RAISE EXCEPTION 'Authentication required to reschedule an appointment'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    SELECT role, status
    INTO v_caller_role, v_caller_status
    FROM public.profiles
    WHERE id = v_caller_id;

    IF v_caller_role IS DISTINCT FROM 'admin' OR v_caller_status IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION 'Only active clinic admins may reschedule appointments'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_appointment_id IS NULL OR p_slot_id IS NULL THEN
    RAISE EXCEPTION 'Appointment and target slot are required'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_appointment
  FROM public.appointments
  WHERE id = p_appointment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Appointment not found'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_appointment.status <> 'scheduled' THEN
    RAISE EXCEPTION 'Only scheduled appointments can be rescheduled'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_appointment.slot_id = p_slot_id THEN
    RAISE EXCEPTION 'Select a different slot to reschedule this appointment'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_target_slot
  FROM public.slots
  WHERE id = p_slot_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target slot not found'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_target_slot.doctor_id <> v_appointment.doctor_id THEN
    RAISE EXCEPTION 'Target slot belongs to a different doctor'
      USING ERRCODE = '22023';
  END IF;

  IF v_target_slot.status <> 'available' THEN
    RAISE EXCEPTION 'Target slot is no longer available'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_target_slot.starts_at <= now() THEN
    RAISE EXCEPTION 'Cannot reschedule into a slot that has already started'
      USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = v_appointment.doctor_id
      AND role = 'doctor'
      AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Assigned doctor is not active'
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.slots
  SET status = 'booked',
      updated_at = now()
  WHERE id = v_target_slot.id;

  PERFORM set_config('app.allow_appointment_reschedule', 'on', true);

  UPDATE public.appointments
  SET slot_id = v_target_slot.id
  WHERE id = v_appointment.id
  RETURNING * INTO v_updated;

  PERFORM set_config('app.allow_appointment_reschedule', 'off', true);

  RETURN v_updated;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reschedule_appointment_slot(uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reschedule_appointment_slot(uuid, uuid)
  TO authenticated, service_role;

COMMIT;
