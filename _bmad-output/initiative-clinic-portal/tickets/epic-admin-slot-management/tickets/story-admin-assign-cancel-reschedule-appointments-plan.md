---
title: 'Admin appointment assignment, cancellation, and rescheduling'
type: feature
ticket: '2'
created: '2026-12-03'
status: done
baseline_revision: '5470452df2d923d2daabcc0ef1cbbc8ffbfac323'
route: full
route_source: auto
risk: medium
review: full
review_source: pinned
lenses_ran:
  - quick
  - adversarial
  - edge-case-hunter
  - verification-gap
review_loop_iteration: 0
context:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
  - _bmad-output/initiative-clinic-portal/tickets/epic-admin-slot-management/tickets/story-admin-assign-cancel-reschedule-appointments.md
  - AGENTS.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Story 2.1 gave admins slot and staff controls, but reception still cannot see clinic-wide appointments or assign, cancel, and reschedule patients without touching PostgreSQL directly.

**Approach:** Add an Appointment Coordination console at `/admin/appointments` with a filterable list, an atomic patient-to-slot assignment form backed by `book_appointment_slot`, and cancel/reschedule Server Actions. Rescheduling keeps the appointment with its current doctor and uses a new transactional `reschedule_appointment_slot` RPC because appointment slot ownership is immutable to authenticated callers and the old slot must return to `available` in the same transaction.

## Boundaries & Constraints

**Always:**
- Enforce `AD-1`/`AD-2`: every page uses `requireRole(["admin"])`; every Server Action verifies an active admin profile before any DB call and returns `ActionResult<T>` errors.
- Enforce `AD-3`: assignment only through `book_appointment_slot`; rescheduling only through the new atomic RPC. Never check-then-insert/update across separate requests.
- Cancel only `scheduled` appointments; completed/in-progress visits keep their clinical record. Rescheduling moves the existing appointment row to another available future slot of the **same doctor** (preserving attachments and history), not a cancel-plus-rebook.
- Scope appointment/slot choices to real `doctor_id` values (`AD-5`) and show patient, doctor, slot time, and status for every row.

**Never:**
- Do not implement patient self-booking (`E03`), doctor consultation (`E04`), or pharmacy/lab fulfillment (`E05`).
- Do not import `src/lib/supabase/admin.ts` or use `SUPABASE_SERVICE_ROLE_KEY` in `/admin` runtime code.
- Do not edit migrations `0001`–`0005`; add a new `0006` migration.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Non-admin calls action | Unauthenticated or non-admin invokes assign/cancel/reschedule | Rejected before any DB call | `Only active clinic admins can perform this action.` |
| Assign patient | Available future slot + active patient + optional note | `scheduled` appointment; slot `booked`; note in `reason_for_visit` | No error |
| Assign unavailable slot | Slot booked, blocked, started, or missing | No appointment created | Clear "slot no longer available" message |
| Assign invalid patient | Missing/inactive/non-patient profile | No appointment created | Clear "select an active patient" message |
| Cancel scheduled | `scheduled` appointment | Status `cancelled`; original slot returns `available` | No error |
| Cancel not scheduled | `in_progress`, `completed`, or `cancelled` | No status change | Clear "only scheduled appointments" message |
| Reschedule scheduled | `scheduled` appointment + a different available future slot of the same doctor | Same appointment row moves (doctor unchanged); old slot `available`; new slot `booked` | No error |
| Reschedule invalidly | Same slot, unavailable/expired slot, slot belonging to another doctor, or stale status | No change to either slot or appointment | Clear validation message |
| Filter console | Doctor, date, or status selection | Only matching appointments render | Empty state when none match |

</frozen-after-approval>

## Code Map

- `supabase/migrations/0001_init.sql`–`0005_review_patches.sql` — read-only. Reuse `book_appointment_slot`, `uniq_active_appointment_per_slot`, `guard_appointment_update`, `release_slot_on_appointment_cancel`, admin RLS on `appointments`/`slots`/`profiles`.
- `supabase/migrations/0006_appointment_coordination.sql` — new same-doctor reschedule RPC, reschedule-release trigger, and the narrow guard exception.
- `src/lib/types/domain.ts` — reuse `Appointment`, `Slot`, `Profile`, `APPOINTMENT_STATUSES`, `appointmentSchema`, `slotSchema`, `profileSchema`, `ActionResult`.
- `src/lib/auth/session.ts` — `getSessionProfile()` for actions; `requireRole(["admin"])` for pages.
- `src/lib/supabase/server.ts` — `createClient()` for RLS-enforced reads/writes; never the service-role client.
- `src/lib/admin/actions.ts` — extract `requireAdminProfile`, `ADMIN_AUTH_ERROR`, `logActionFailure`, `revalidateAdminPaths` to a shared non-`"use server"` module, then import them.
- `src/lib/admin/guard.ts` — new host for those shared admin helpers.
- `src/lib/admin/schemas.ts` — add assign/cancel/reschedule Zod schemas.
- `src/lib/admin/appointment-actions.ts` — new `"use server"` module with three actions.
- `src/lib/admin/appointments.ts` — pure filter/sort/option helpers for the list and slot picker.
- `src/lib/admin/date-display.ts`, `src/lib/admin/use-has-mounted.ts` — extract the slot-table formatters and hydration hook so the new console does not add a third copy; update `src/components/admin/slot-manager.tsx` imports only.
- `src/app/admin/appointments/page.tsx` — bounded server fetch of appointments, referenced slots, available future slots, and profiles.
- `src/components/admin/appointment-manager.tsx` — filter chips, assignment form, appointment cards/table, cancel/reschedule controls; the reschedule picker lists only the appointment's doctor's available future slots.
- `src/app/admin/layout.tsx`, `src/app/admin/page.tsx` — add the `Appointments` nav item and a third workspace card.
- `tests/admin-appointments.test.ts` — schemas, helpers, action guards, RPC error mapping, and migration assertions.
- `src/components/admin/slot-manager.tsx` — only swap local date/hook definitions for the extracted modules; keep behavior.

## Tasks & Acceptance

**Execution:**
- [x] `supabase/migrations/0006_appointment_coordination.sql` — add `reschedule_appointment_slot(uuid, uuid)` (admin-only, locks appointment and target slot, validates `scheduled`/`available`/future/target slot belongs to the appointment's doctor, books the new slot, moves `slot_id` only, releases the old slot via trigger) plus the guard exception and grants — makes same-doctor rescheduling atomic under `AD-3`.
- [x] `src/lib/admin/guard.ts`, `src/lib/admin/actions.ts` — move shared admin guard/log/revalidate helpers without behavior change — lets the new action module reuse `AD-2` checks.
- [x] `src/lib/admin/schemas.ts` — add `assignAppointmentSchema`, `cancelAppointmentSchema`, `rescheduleAppointmentSchema` with UUID ids and a trimmed 500-char note — rejects malformed payloads before DB access.
- [x] `src/lib/admin/appointment-actions.ts` — implement assign (RPC), cancel (CAS update), and reschedule (RPC) actions with admin verification, error mapping, logging, and revalidation of `/admin`, `/admin/appointments`, `/admin/slots`.
- [x] `src/lib/admin/appointments.ts` — implement filter/sort/availability helpers; tests cover the I/O matrix rows without a live DB.
- [x] `src/lib/admin/date-display.ts`, `src/lib/admin/use-has-mounted.ts`, `src/components/admin/slot-manager.tsx` — extract shared display helpers and update imports only.
- [x] `src/app/admin/appointments/page.tsx` — load up to 500 appointments, their referenced slots, up to 500 available future slots, and up to 1000 profiles; surface truncation/row-skip banners; pass parsed data to the console.
- [x] `src/components/admin/appointment-manager.tsx` — render status counts, doctor/date/status filters, assignment form, mobile cards plus desktop table, and per-row cancel/reschedule flows with confirmations and per-row busy state.
- [x] `src/app/admin/layout.tsx`, `src/app/admin/page.tsx` — add the Appointments nav item and workspace card linking to it.
- [x] `tests/admin-appointments.test.ts` — cover schemas, helper filtering/sorting, non-admin rejection, assignment RPC arguments, cancel CAS/error mapping, reschedule RPC/error mapping, and `0006` structural assertions.

**Acceptance Criteria:**
- Given appointments across multiple doctors, when an admin opens `/admin/appointments` and filters by doctor, date, or status, then matching rows show patient name, doctor name, slot time, and status.
- Given an available future slot and an active patient, when the admin assigns them with an optional reception note, then a `scheduled` appointment appears and the slot becomes `booked`; assigning a booked/blocked slot fails cleanly.
- Given a `scheduled` appointment, when the admin cancels it, then it becomes `cancelled` and its slot returns to `available`; `completed` and `in_progress` appointments cannot be cancelled from reception.
- Given a `scheduled` appointment, when the admin reschedules it to another available future slot of the same doctor, then the same appointment row moves, the old slot returns to `available`, and the new slot becomes `booked`; offering a slot owned by a different doctor is rejected cleanly.
- Given mobile (`375px`) and desktop (`1280px`) viewports, when `/admin/appointments` renders, then controls and rows remain readable with zero horizontal overflow.

## Implementation Notes

- Applied `supabase/migrations/0006_appointment_coordination.sql` to `clinic-portal` (`qpaglrpaalgfcfjqvlwi`) and verified `guard_appointment_update`, `release_previous_slot_on_reschedule`, and `reschedule_appointment_slot` in `pg_proc`.
- Verified `npm run typecheck`, `npm run lint`, `npm run build`, and `npm test` (5/5 test files, 70/70 tests passed with `.env.local` sourced).

## Plan Change Log

## Review Triage Log

## Design Notes

- **Why a new RPC:** `guard_appointment_update` blocks `slot_id`/`doctor_id` changes whenever `auth.uid()` is set, so an admin Server Action cannot move an appointment directly. The RPC sets a transaction-local `app.allow_appointment_reschedule` flag; the guard permits the `slot_id` move only while that flag is on, and an `AFTER UPDATE OF slot_id` trigger returns the previous slot to `available`. The RPC itself rejects a target slot whose `doctor_id` differs from the appointment's, so `doctor_id` never changes. Direct PATCH attempts therefore stay blocked.
- **Reception note:** the schema has no reception-note column; the note uses `reason_for_visit` (nullable, already shown to the doctor).
- **Cancel stays a single CAS update** (`.eq("id", …).eq("status", "scheduled")`): the AD-6 guard rejects illegal transitions and `release_slot_on_appointment_cancel` frees the slot in the same statement.
- **Bounded, client-filtered list:** mirrors `SlotManager` so doctor/date/status changes are instant; 500 appointments, 500 available slots, and 1000 profiles with explicit truncation notices keep the page payload bounded.
- **Formatting consolidation:** the new console needs the same date/time/hydration logic as the slot table; extracting it avoids a third divergent copy. Keep `SlotManager` behavior byte-for-byte otherwise.

## Verification

**Commands:**
- `npm run typecheck` — expected: exits 0 with zero TypeScript errors
- `npm run lint` — expected: exits 0 with zero ESLint errors
- `npm test` — expected: new `tests/admin-appointments.test.ts` and all existing suites pass; the live RLS test may remain skipped without `SUPABASE_SERVICE_ROLE_KEY`
- `npm run build` — expected: `/admin/appointments` compiles in the production build

**Manual checks (when connected to Supabase):**
- Apply `supabase/migrations/0006_appointment_coordination.sql` to the project, then sign in as `admin@clinic.local` and verify assign, cancel, and reschedule against seeded slots.
- Confirm the old slot returns to `available` after cancel/reschedule and that the dataset has no slot with two active appointments.
