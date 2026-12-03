-- 0008_guard_lab_order_completion.sql
-- Story 5.2 — Make the lab completion rule and post-completion freeze
-- database truth:
--   * a lab order may only become 'completed' when it carries result notes or
--     a private report path;
--   * result notes and the report fields are frozen once the order is
--     'completed'.

BEGIN;

CREATE OR REPLACE FUNCTION public.guard_lab_order_completion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_has_result_notes boolean;
  v_has_report boolean;
BEGIN
  IF OLD.status = 'completed' THEN
    IF NEW.status IS DISTINCT FROM OLD.status
      OR NEW.test_name IS DISTINCT FROM OLD.test_name
      OR NEW.clinical_notes IS DISTINCT FROM OLD.clinical_notes
      OR NEW.updated_by IS DISTINCT FROM OLD.updated_by
      OR NEW.result_notes IS DISTINCT FROM OLD.result_notes
      OR NEW.report_storage_path IS DISTINCT FROM OLD.report_storage_path
      OR NEW.report_file_name IS DISTINCT FROM OLD.report_file_name
      OR NEW.report_mime_type IS DISTINCT FROM OLD.report_mime_type
    THEN
      RAISE EXCEPTION 'Completed lab orders are locked. Results and the report can no longer be changed.'
        USING ERRCODE = 'P0001';
    END IF;

    RETURN NEW;
  END IF;

  IF NEW.status = 'completed' THEN
    v_has_result_notes := COALESCE(NEW.result_notes ~ '[^[:space:]]', false);
    v_has_report := COALESCE(
      NEW.report_storage_path LIKE ('lab-reports/' || NEW.id::text || '/%')
        AND btrim(NEW.report_file_name) <> ''
        AND btrim(NEW.report_mime_type) <> '',
      false
    );

    IF NOT v_has_result_notes AND NOT v_has_report THEN
      RAISE EXCEPTION 'Add result notes or attach a report before completing this test.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_lab_order_completion ON public.lab_orders;
CREATE TRIGGER trg_guard_lab_order_completion
  BEFORE INSERT OR UPDATE ON public.lab_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_lab_order_completion();

REVOKE EXECUTE ON FUNCTION public.guard_lab_order_completion() FROM PUBLIC, anon, authenticated;

COMMIT;
