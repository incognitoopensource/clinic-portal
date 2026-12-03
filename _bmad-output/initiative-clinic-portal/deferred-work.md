
## Deferred from: code review of story-doctor-views-consultation-queue-patient-rx-files-and-records-plan (2026-12-03)

- `supabase/migrations/0006_appointment_coordination.sql:15` — Pre-existing `guard_appointment_update()` does not block `doctor_observations` updates when `OLD.status IN ('completed', 'cancelled')` (currently enforced only in `saveDoctorObservationsAction` and `/doctor` UI).


## Deferred from: code review of story-doctor-issues-structured-pharmacy-and-lab-orders-plan (2026-12-03)

- `tests/doctor-consultation.test.ts` — Client UI (`DoctorOrdersPanel`) and live Postgres RLS (`doctor_id = auth.uid()`) are verified by unit mocks/inspection rather than component or E2E/DB integration tests (E2E and live RLS verification are scoped to `E06`).


## Deferred from: code review of story-pharmacy-staff-fulfill-medication-orders-plan (2026-12-03)

- source_plan: `_bmad-output/initiative-clinic-portal/tickets/epic-pharmacy-lab-fulfillment/tickets/story-pharmacy-staff-fulfill-medication-orders-plan.md`
  summary: A pharmacy session can still rewrite `pharmacy_orders.notes` through PostgREST because `guard_pharmacy_order_update`'s pharmacy branch does not compare `notes`.
  evidence: `supabase/migrations/0004_review_hardening.sql:404` (and the `0001` original) compares only `items`, identity fields, and `updated_by` for the pharmacy role; the E05 action never sends `notes`, so the UI path is compliant. Closing the gap needs a migration outside story 5.1.
- source_plan: `_bmad-output/initiative-clinic-portal/tickets/epic-pharmacy-lab-fulfillment/tickets/story-pharmacy-staff-fulfill-medication-orders-plan.md`
  summary: The pharmacy queue click path (local row replacement, success banner, `router.refresh()`, in-flight disabled state) has no automated interaction or E2E coverage.
  evidence: `tests/pharmacy-fulfillment.test.ts` unit-tests the Server Action and static-renders the queue; jsdom/React Testing Library is not configured, and client interaction/E2E verification remains `E06` scope per the `E04` review precedent.
- source_plan: `_bmad-output/initiative-clinic-portal/tickets/epic-pharmacy-lab-fulfillment/tickets/story-pharmacy-staff-fulfill-medication-orders-plan.md`
  summary: A Server Action promise that never settles leaves every row's action button disabled until the page is reloaded; no client timeout guards the call.
  evidence: `src/app/pharmacy/pharmacy-queue-workspace.tsx` clears the pending state only in `finally`; a hung request never reaches it. Fixing this needs timeout/abort handling and a client interaction test, both `E06` scope.

## Deferred from: thorough review of story-lab-staff-collect-samples-record-results-and-upload-reports-plan (2026-12-03)

- source_plan: `_bmad-output/initiative-clinic-portal/tickets/epic-pharmacy-lab-fulfillment/tickets/story-lab-staff-collect-samples-record-results-and-upload-reports-plan.md`
  summary: Migration `0008`'s completion gate, post-completion freeze, and the `lab-reports/` storage policies are verified only by source-text assertions; no test executes SQL or Storage.
  evidence: `tests/domain-and-migration.test.ts` matches migration text; `tests/lab-fulfillment.test.ts` mocks Supabase; the live RLS suite is skipped without `SUPABASE_SERVICE_ROLE_KEY` and never touches `lab_orders`. Applying the migration and exercising the trigger/policies live is `E06` scope.
- source_plan: `_bmad-output/initiative-clinic-portal/tickets/epic-pharmacy-lab-fulfillment/tickets/story-lab-staff-collect-samples-record-results-and-upload-reports-plan.md`
  summary: If an order completes between the report upload and its metadata write, the rollback delete is refused by the `clinic_files_delete` policy (`status <> 'completed'`), leaving one orphaned private object.
  evidence: `src/lib/lab/actions.ts` `uploadLabReportAction` attempts `removeStoredReport` after a failed metadata write; the policy in `supabase/migrations/0003_rls_and_trigger_guards.sql` refuses deletion once completed. Closing it needs a storage-policy change (allowing a lab user to delete an object it just uploaded) and belongs to `E06`.
