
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
