-- 0007_guard_order_active_appointment.sql
-- Story 4.2 — Enforce atomically in Postgres that pharmacy_orders and lab_orders
-- may only be inserted for active ('scheduled' or 'in_progress') appointments.

BEGIN;

CREATE OR REPLACE FUNCTION public.guard_order_active_appointment_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status text;
BEGIN
  SELECT a.status
  INTO v_status
  FROM public.appointments a
  WHERE a.id = NEW.appointment_id
  FOR SHARE;

  IF v_status IS NULL OR v_status NOT IN ('scheduled', 'in_progress') THEN
    RAISE EXCEPTION 'Orders can only be issued for scheduled or in-progress consultations'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_pharmacy_order_active_appointment_insert ON public.pharmacy_orders;
CREATE TRIGGER trg_guard_pharmacy_order_active_appointment_insert
  BEFORE INSERT ON public.pharmacy_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_order_active_appointment_insert();

DROP TRIGGER IF EXISTS trg_guard_lab_order_active_appointment_insert ON public.lab_orders;
CREATE TRIGGER trg_guard_lab_order_active_appointment_insert
  BEFORE INSERT ON public.lab_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_order_active_appointment_insert();

REVOKE EXECUTE ON FUNCTION public.guard_order_active_appointment_insert() FROM PUBLIC, anon, authenticated;

COMMIT;
