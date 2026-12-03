
## Deferred from: code review of story-doctor-views-consultation-queue-patient-rx-files-and-records-plan (2026-12-03)

- `supabase/migrations/0006_appointment_coordination.sql:15` — Pre-existing `guard_appointment_update()` does not block `doctor_observations` updates when `OLD.status IN ('completed', 'cancelled')` (currently enforced only in `saveDoctorObservationsAction` and `/doctor` UI).


## Deferred from: code review of story-doctor-issues-structured-pharmacy-and-lab-orders-plan (2026-12-03)

- `tests/doctor-consultation.test.ts` — Client UI (`DoctorOrdersPanel`) and live Postgres RLS (`doctor_id = auth.uid()`) are verified by unit mocks/inspection rather than component or E2E/DB integration tests (E2E and live RLS verification are scoped to `E06`).
