-- 0002_harden_function_grants.sql
-- Revoke unnecessary anon/authenticated EXECUTE privileges on SECURITY DEFINER functions

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.release_slot_on_appointment_cancel() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.book_appointment_slot(uuid, uuid, text, text) FROM PUBLIC, anon;
