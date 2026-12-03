---
title: 'Doctor views consultation queue, patient Rx files, and records observations'
type: feature
ticket: '1'
created: '2026-12-03'
status: built
baseline_revision: '4637be603a41501f02c4f863564bcf940257a20b'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `/doctor` is currently a static placeholder (`PortalOverview`), so doctors cannot view their scheduled patient queue, inspect patient-uploaded prior prescriptions, advance consultation statuses, or record clinical observations.

**Approach:** Replace `/doctor` with a server-loaded Doctor Consultation Workspace backed by doctor-scoped Supabase queries and Server Actions for signed-URL Rx viewing, consultation status transitions (`scheduled` → `in_progress` → `completed`), and `doctor_observations` updates.

## Boundaries & Constraints

**Always:**
- Enforce `requireRole(["doctor"])` on `/doctor` and in every doctor Server Action, scoping all queries and `.eq("doctor_id", profile.id)` mutations to the signed-in doctor (`AD-2`, `AD-5`).
- Generate short-lived signed URLs (`clinic-files`, 300s TTL) server-side only after verifying the attachment's appointment belongs to the calling doctor (`AD-4`).
- Validate inputs with Zod, return `{ ok: true; data: T } | { ok: false; error: string }`, and enforce `scheduled` → `in_progress` → `completed` transitions and `scheduled`/`in_progress` observation editability server-side (`AD-6`).

**Never:**
- Never expose or mutate appointments, slots, or attachments belonging to another `doctor_id`, or allow non-`doctor` roles to invoke doctor actions.
- Never allow doctors to modify `reason_for_visit`, `medical_history`, `slot_id`, `patient_id`, or `booked_by`.
- Never implement `pharmacy_orders` or `lab_orders` creation/display here (deferred to Story `4.2`).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Queue load & filters | Authenticated `doctor` on `/doctor` with date/status filters | Lists only `doctor_id = auth.uid()` appointments with patient name, slot window, status, reason, medical history, and attachments | Show load error banner if query fails; never leak other doctors' rows |
| Signed Rx URL (owner) | Valid `attachmentId` on calling doctor's appointment | Returns `{ ok: true, data: { signedUrl, fileName } }` (300s TTL) | Reject with `{ ok: false, error }` if storage signing fails |
| Signed Rx URL (non-owner / missing) | `attachmentId` on another doctor's appointment or unknown ID | Rejected before `createSignedUrl` is called | Return `{ ok: false, error: "Attachment not found." }` |
| Start consultation | `appointmentId` in `scheduled` owned by calling doctor | Updates status to `in_progress` and revalidates `/doctor` | Reject if not `scheduled` or not owned (`{ ok: false, error }`) |
| Save observations | `appointmentId` in `scheduled` or `in_progress`, valid `doctor_observations` | Updates `doctor_observations` (trimmed, bounded) and revalidates `/doctor` | Reject if `completed`/`cancelled`, invalid UUID, or > 4000 chars |
| Complete consultation | `appointmentId` in `in_progress` owned by calling doctor | Updates status to `completed` (optionally saving observations) and revalidates `/doctor` | Reject if `scheduled`, `completed`, or `cancelled` |

</frozen-after-approval>

## Code Map

- `src/app/doctor/layout.tsx` -- Existing layout enforcing `requireRole(["doctor"])` and `PortalShell`; keep unchanged.
- `src/app/doctor/page.tsx` -- Currently static `PortalOverview`; replace with Server Component loading doctor-scoped `appointments`, `slots`, patient `profiles`, and `appointment_attachments`.
- `src/lib/auth/session.ts` -- Reuse `requireRole(["doctor"])` (`getSessionProfile`).
- `src/lib/supabase/server.ts` -- Reuse `createClient()` SSR client (RLS-enforced).
- `src/lib/types/domain.ts` -- Reuse `appointmentSchema`, `slotSchema`, `appointmentAttachmentSchema`, `canTransitionAppointmentStatus`, `ActionResult`.
- `src/lib/admin/date-display.ts` & `src/lib/admin/use-has-mounted.ts` -- Reuse `formatSlotDate`, `formatSlotTime`, `formatDurationMinutes`, `getLocalDateKey`, `useHasMounted` for hydration-safe local date/time formatting.
- `src/lib/patient/guard.ts` & `src/lib/patient/actions.ts` -- Reference patterns for `requireDoctorProfile`, explicit `*_SELECT_COLUMNS`, `CLINIC_FILES_BUCKET`, `SIGNED_URL_TTL_SECONDS = 300`, and `revalidatePath("/doctor")`.
- `supabase/migrations/0006_appointment_coordination.sql` -- `guard_appointment_update()` enforces `scheduled -> in_progress -> completed` and blocks doctor edits to `reason_for_visit`, `medical_history`, `booked_by`, `slot_id`, `patient_id`, `doctor_id`.

## Tasks & Acceptance

**Execution:**
- [x] `src/lib/doctor/guard.ts` -- Create `requireDoctorProfile()`, `PostgrestLikeError`, and `logDoctorActionFailure` mirroring `src/lib/patient/guard.ts` -- Ensures consistent server-side `doctor` auth and error logging.
- [x] `src/lib/doctor/schemas.ts` -- Create Zod schemas (`startConsultationSchema`, `saveObservationsSchema`, `completeConsultationSchema`, `getDoctorAttachmentSignedUrlSchema`) -- Validates UUIDs and bounded `doctor_observations` (`max 4000` chars).
- [x] `src/lib/doctor/actions.ts` -- Implement `"use server"` actions: `startConsultationAction`, `saveDoctorObservationsAction`, `completeConsultationAction`, `getDoctorAttachmentSignedUrlAction` -- Enforces doctor ownership, valid status transitions, `scheduled`/`in_progress` observation editability, and 300s signed URLs from `clinic-files`.
- [x] `src/app/doctor/page.tsx` -- Replace placeholder with Server Component loading doctor-scoped appointments, slots, patient profiles, and attachments with Zod `.safeParse()` validation -- Delivers SSR clinical context without client-side Supabase queries.
- [x] `src/app/doctor/doctor-consultation-workspace.tsx` -- Build client workspace with date/status filters, appointment queue list, clinical detail pane (patient info, reason, history, signed-URL Rx viewer, observation editor, Start/Complete buttons) -- Delivers Story 4.1 UX in `/doctor`.
- [x] `tests/doctor-consultation.test.ts` -- Add Vitest unit tests covering all I/O & Edge-Case Matrix scenarios with mocked session and Supabase client -- Verifies auth guards, ownership checks, state transitions, and signed URL generation.

**Acceptance Criteria:**
- Given an authenticated `doctor` on `/doctor`, when filtering by date or status (`scheduled`, `in_progress`, `completed`, `cancelled`), then only their own appointments render with patient name, slot window, reason for visit, medical history, and prior Rx attachments.
- Given a `doctor` requesting an attachment signed URL, when the appointment belongs to them, then a 300s signed URL is returned; when it belongs to another doctor, then the request fails cleanly without signing.
- Given a `doctor` advancing a consultation (`scheduled` → `in_progress` → `completed`) or saving `doctor_observations` on a `scheduled`/`in_progress` appointment, then the update persists and `/doctor` refreshes; invalid transitions or edits on `completed`/`cancelled` appointments are rejected.

## Implementation Notes

## Plan Change Log

## Review Triage Log

- Pass 1 (`quick`): 0 high, 0 medium, 0 low, 0 false, 0 maybe-false — no unmet acceptance criteria, broken rules, or bugs found.

## Design Notes

- **Reuse date/hydration helpers directly:** Import `formatSlotDate`, `formatSlotTime`, `formatDurationMinutes`, `getLocalDateKey`, and `useHasMounted` from `@/lib/admin/date-display` and `@/lib/admin/use-has-mounted` instead of duplicating timezone formatting in `src/lib/doctor/`.
- **Action-level guard on `completed`/`cancelled` observations:** `guard_appointment_update()` blocks invalid status transitions at the DB level, so `saveDoctorObservationsAction` explicitly checks `appointment.status === "scheduled" || appointment.status === "in_progress"` before updating `doctor_observations`.
- **Compare-and-set updates:** `startConsultationAction` and `completeConsultationAction` filter `.eq("id", appointmentId).eq("doctor_id", doctor.id).eq("status", expectedCurrentStatus)` and check the returned row so concurrent updates fail cleanly.

## Verification

**Commands:**
- `npm test -- tests/doctor-consultation.test.ts` -- expected: all unit tests pass
- `npm run typecheck` -- expected: 0 TypeScript errors
- `npm run lint` -- expected: 0 lint errors or warnings
