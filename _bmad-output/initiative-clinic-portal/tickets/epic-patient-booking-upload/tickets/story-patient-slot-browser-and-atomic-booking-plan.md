---
title: "Patient browses doctor slots and books appointments atomically"
type: feature
ticket: '1'
created: '2026-12-03'
status: built
baseline_revision: 'a3f827fe524bc45e139d816a36dc339cdbb00b87'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran:
  - quick
review_loop_iteration: 0
context:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `/patient` currently renders a static placeholder (`PortalOverview`), leaving authenticated patients unable to browse open doctor slots, book appointments atomically, or view and cancel their scheduled appointments.

**Approach:** Replace the `/patient` page with a server-loaded Patient Portal workspace (`PatientSlotBrowser` + `MyAppointments`) backed by role-guarded Next.js Server Actions calling `book_appointment_slot` RPC for atomic booking and direct RLS-guarded `appointments` updates for cancellation.

## Boundaries & Constraints

**Always:**
- Enforce `requireRole(["patient"])` on `/patient` Server Component and `requirePatientProfile()` on every patient Server Action (`AD-2`).
- Book exclusively via `supabase.rpc("book_appointment_slot", ...)` without passing another user's `p_patient_id` (`AD-3`, `AD-5`).
- Scope all slot queries to `status = 'available'` and future `ends_at > now()`, and appointment queries to `patient_id = profile.id`.
- Return `{ ok: true; data: T } | { ok: false; error: string }` from all Server Actions and validate inputs with Zod.

**Never:**
- Never check-then-insert into `appointments` from client or server code; always let `book_appointment_slot` lock the slot row.
- Never allow a `patient` to book or cancel on behalf of another `patient`, or allow non-`patient` roles to invoke patient actions.
- Never implement prior prescription uploads (`appointment_attachments` / `clinic-files`) or pharmacy/lab order displays — those belong to Story `3.2`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Filter slots | `doctor_id` and/or `date` (`YYYY-MM-DD`) | Only `available` future slots matching doctor and local date shown with doctor name & time window | Empty state message when zero match |
| Valid atomic booking | `slotId` (UUID), `reasonForVisit` (trimmed, required, <= 500 chars), optional `medicalHistory` (<= 2000 chars) | `book_appointment_slot` creates `scheduled` appointment, marks slot `booked`, refreshes view | Validation error on blank reason or bad UUID |
| Concurrent / unavailable slot | Two patients book same `slotId`, or slot is `booked`/`blocked`/past | First succeeds; second fails cleanly without duplicate appointment | Map `P0001`/`23505`/`P0002` to clear conflict/unavailable message |
| Cancel own scheduled appointment | `appointmentId` (UUID) owned by caller with `status = 'scheduled'` | Updates `status` to `cancelled`; DB trigger releases slot to `available` | Reject non-scheduled or unowned appointment cleanly |
| Non-patient or unauthenticated caller | Caller role != `patient` or missing session | Action aborts before DB mutation | Return `{ ok: false, error }` without leaking records |

</frozen-after-approval>

## Code Map

- `src/app/patient/layout.tsx` -- `PatientPortalLayout`, already enforces `requireRole(["patient"])` and renders `PortalShell` (`teal` accent). Keep as-is.
- `src/app/patient/page.tsx` -- Currently renders `PortalOverview` placeholder; replace with Server Component loading active doctors, available future slots, and caller's own appointments.
- `src/lib/auth/session.ts` -- Reuse `getSessionProfile()` and `requireRole(["patient"])`.
- `src/lib/types/domain.ts` -- Reuse `profileSchema`, `slotSchema`, `appointmentSchema`, `ActionResult<T>`.
- `src/lib/admin/date-display.ts` -- Reuse `getLocalDateKey`, `formatSlotDate`, `formatSlotTime`, `formatDurationMinutes` for UTC-safe SSR + local hydration.
- `src/lib/admin/guard.ts`, `src/lib/admin/appointment-actions.ts` -- Reference patterns for `requirePatientProfile()`, Zod parsing, Postgres error mapping (`42501`, `22023`, `P0002`, `P0001`, `23505`), and `revalidatePath`.
- `supabase/migrations/0004_review_hardening.sql` -- Defines `book_appointment_slot(p_slot_id, p_patient_id, p_reason_for_visit, p_medical_history)` RPC.
- `supabase/migrations/0006_appointment_update_guard.sql` -- `appointments_cancel_patient` RLS + `guard_appointment_update()` + `release_slot_on_appointment_cancel()`.

## Tasks & Acceptance

**Execution:**
- [x] `src/lib/patient/schemas.ts` -- Create Zod schemas (`bookSlotInputSchema`, `cancelAppointmentInputSchema`) validating UUIDs, required trimmed `reasonForVisit`, and optional `medicalHistory` -- Keeps server action input validation strict and unit-testable.
- [x] `src/lib/patient/guard.ts` -- Create `requirePatientProfile()` using `getSessionProfile()` (returning `{ ok: true; profile } | { ok: false; error }`) -- Enforces `AD-2` in patient Server Actions without redirecting.
- [x] `src/lib/patient/actions.ts` -- Implement `bookPatientSlotAction` (calling `book_appointment_slot` RPC with `p_patient_id: profile.id` and mapping `P0001`/`23505`/`P0002`/`42501`/`22023`) and `cancelPatientAppointmentAction` (updating `appointments` `status = 'cancelled'` scoped to `id`, `patient_id = profile.id`, `status = 'scheduled'`), both calling `revalidatePath("/patient")` -- Provides atomic booking and safe self-cancellation.
- [x] `src/app/patient/page.tsx` -- Replace placeholder with `force-dynamic` Server Component querying active `doctor` profiles, `available` future `slots` (`ends_at > now()`), and caller's own `appointments` (with joined/mapped slot & doctor info), passing initial data + `loadError` to workspace client component -- Loads isolated patient state server-side.
- [x] `src/app/patient/patient-portal-workspace.tsx` -- Build client workspace with Doctor & Date filters, available slot cards + booking form (`reasonForVisit`, `medicalHistory`), and My Appointments list with Cancel button for `scheduled` bookings and inline feedback banners -- Delivers full Story 3.1 UI using existing Tailwind v4 / `teal` clinical styling and `date-display.ts`.
- [x] `tests/patient-booking.test.ts` -- Add Vitest unit tests covering `schemas.ts`, `requirePatientProfile()`, `bookPatientSlotAction` (success, conflict/unavailable error mapping, non-patient rejection), and `cancelPatientAppointmentAction` (success, non-scheduled/unowned failure) -- Verifies I/O Matrix and auth boundaries.

**Acceptance Criteria:**
- Given an authenticated `patient` on `/patient`, when they filter by doctor and/or date, then only `available` future slots matching the filters appear with doctor name and time window.
- Given an authenticated `patient` submitting a valid booking on an `available` slot, when `bookPatientSlotAction` runs, then the appointment is created as `scheduled`, the slot leaves the available list, and My Appointments displays the new booking.
- Given an authenticated `patient` viewing My Appointments, when they cancel a `scheduled` appointment, then its status updates to `cancelled` and the released slot becomes `available` again.

## Implementation Notes

## Plan Change Log

## Review Triage Log

### Pass 1 (quick)
- Counts: 0 high, 0 medium, 1 low, 0 false, 0 maybe-false
- `src/app/patient/patient-portal-workspace.tsx` (lines 313–317, 460–465): **low** -> **patch** — `openSlots.length` includes slots whose `doctor_id` is absent from `doctorMap` (inactive doctors), whereas `filteredSlots` excludes them; align the "Open Slots" counter with active-doctor slots.

## Design Notes

- **Date filtering in UI:** Because `slots.starts_at` is stored in UTC, filter by `getLocalDateKey(slot.starts_at, useLocal)` in `PatientPortalWorkspace` after hydration (matching `src/app/admin/appointments/`), so patients filter by their own local calendar date without SSR hydration mismatch.
- **Keep `date-display.ts` in place:** Import `src/lib/admin/date-display.ts` directly rather than moving it in this story to avoid unnecessary churn in `admin` files.

## Verification

**Commands:**
- `npm test -- tests/patient-booking.test.ts` -- expected: all patient booking/cancellation/guard unit tests pass
- `npm run typecheck` -- expected: exits 0 with no TypeScript errors
- `npm run lint` -- expected: exits 0 with no ESLint errors
- `npm run build` -- expected: Next.js production build succeeds

## Code Review

### 2026-12-03
> **Code review complete.** 0 `decision-needed`, 7 `patch`, 0 `defer`, 7 rejected.

- [x] [Review][Patch] Uncaught Server Action rejections in `PatientPortalWorkspace` leave users without error feedback [src/app/patient/patient-portal-workspace.tsx:377]
- [x] [Review][Patch] `PatientPortalPage` server data loading, `missingSlotIds` hydration, and `loadError` handling are untested [src/app/patient/page.tsx:39]
- [x] [Review][Patch] Action-boundary invalid-input rejection, `FormData` parsing, and `parseAppointmentRow` failure paths lack tests [src/lib/patient/actions.ts:978]
- [x] [Review][Patch] `parseAppointmentRow` failure after DB commit skips logging and `revalidatePath("/patient")` [src/lib/patient/actions.ts:1003]
- [x] [Review][Patch] Changing filters can hide the selected slot while keeping the booking form open [src/app/patient/patient-portal-workspace.tsx:331]
- [x] [Review][Patch] Query truncation at 200 doctors / 500 slots / 200 appointments is silent [src/app/patient/page.tsx:30]
- [x] [Review][Patch] Slot and Cancel buttons lack `aria-pressed` and distinguishing `aria-label` attributes [src/app/patient/patient-portal-workspace.tsx:720]

#### Rejected
- `R1` (`low`, rejected): `profiles_select_active_doctors` RLS already exposes active doctor rows to authenticated users; adding a separate doctor projection type adds unnecessary complexity.
- `R5` (`low`, rejected): Immediate cancellation is reversible by re-booking; adding confirmation modal state adds unrequested UI complexity.
- `R6` (`low`, rejected): `router.refresh()` immediately re-fetches server truth; optimistically restoring a cancelled slot risks showing an admin-blocked slot.
- `R7` (`false`, rejected): `src/app/patient/page.tsx:97` already inserts every `availableSlots` item into `appointmentSlotsById` (`knownSlots`).
- `R9` (`false`, rejected): Story 3.1 and `0006_appointment_update_guard.sql` permit `scheduled -> cancelled` without a time cutoff.
- `R17` (`false`, rejected): `ends_at > nowIso` in `src/app/patient/page.tsx:66` matches `book_appointment_slot` in `0004_review_hardening.sql`.
- `R18` (`false`, rejected): `pharmacy_orders`, `lab_orders`, and signed report links are explicitly out of scope of Story 3.1 (owned by Story 3.2).
