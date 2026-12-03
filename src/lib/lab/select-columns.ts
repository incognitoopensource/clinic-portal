/**
 * Projection used for every `lab_orders` read and write response. It lives
 * outside the `"use server"` action module because such modules may only
 * export async functions, and outside the page so tests can compare it with
 * `labOrderSchema` directly.
 */
export const LAB_ORDER_SELECT_COLUMNS =
  "id, appointment_id, patient_id, doctor_id, test_name, status, clinical_notes, result_notes, report_storage_path, report_file_name, report_mime_type, updated_by, created_at, updated_at";
