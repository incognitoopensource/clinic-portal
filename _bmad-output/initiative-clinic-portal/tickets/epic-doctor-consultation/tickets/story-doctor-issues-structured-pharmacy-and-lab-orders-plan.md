---
title: 'Doctor issues structured pharmacy and lab orders'
type: feature
ticket: '2'
created: '2026-12-03'
status: built
baseline_revision: '7cb7ccd57d3f5f549e8103221b7abafaee5e7a84'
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

**Problem:** `/doctor` lets doctors manage consultation status, Rx attachments, and observations, but doctors cannot issue structured medication (`pharmacy_orders`) or diagnostic test (`lab_orders`) orders or view issued order statuses and completed lab reports.

**Approach:** Extend `src/lib/doctor/*`, `src/app/doctor/page.tsx`, and `DoctorConsultationWorkspace` with doctor-scoped Server Actions and UI for creating `pharmacy_orders` and `lab_orders` on active (`scheduled` or `in_progress`) consultations, listing issued orders per appointment, and opening completed lab reports via 300s signed URLs.

## Boundaries & Constraints

**Always:**
- Enforce `requireDoctorProfile()` (`requireRole(["doctor"])`) on `/doctor` and in every new Server Action, deriving `doctor_id = profile.id` and `patient_id = appointment.patient_id` server-side (`AD-2`, `AD-5`).
- Allow order creation only when the target appointment belongs to the calling doctor and has `status === "scheduled" || status === "in_progress"`.
- Validate all inputs with Zod (reusing `medicationLineItemSchema`), normalize blank optional notes to `null`, and return `ActionResult<T>`.
- Generate short-lived (`300s`) signed URLs from `clinic-files` for `lab_orders.report_storage_path` only after verifying `doctor_id = profile.id` (`AD-4`).

**Never:**
- Never allow a `doctor` to create orders for another doctor's appointment or for `completed` / `cancelled` appointments.
- Never allow a `doctor` to transition `pharmacy_orders` (`preparing`/`delivered`) or `lab_orders` (`sample_collected`/`completed`) statuses (owned by `E05`).
- Never implement Pharmacy or Lab fulfillment queues/updates (owned by `E05`).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Create pharmacy order | Active (`scheduled`/`in_progress`) owned appointment, >=1 valid `MedicationLineItem`, optional `notes` | Inserts `pharmacy_orders` with `status: "pending"`, `doctor_id`, `patient_id`; revalidates `/doctor`; returns `{ ok: true, data }` | Reject empty `items`, blank required item fields, invalid UUID, or DB error |
| Create lab order | Active owned appointment, preset or custom `testName`, optional `clinicalNotes` | Inserts `lab_orders` with `status: "ordered"`, `doctor_id`, `patient_id`; revalidates `/doctor`; returns `{ ok: true, data }` | Reject blank `testName`, >200 chars, or invalid UUID |
| Inactive or unowned appointment | `completed`/`cancelled` appointment or another doctor's `appointmentId` | Rejected before insert | Return `{ ok: false, error }` (`"Appointment not found."` or inactive-status message) |
| Signed lab report URL (owner) | Valid `labOrderId` owned by calling doctor with non-empty `report_storage_path` | Returns `{ ok: true, data: { signedUrl } }` (300s TTL) | Return `{ ok: false, error }` if storage signing fails |
| Signed lab report URL (non-owner / missing report) | `labOrderId` owned by another doctor, unknown ID, or `report_storage_path === null` | Rejected before `createSignedUrl` is called | Return `{ ok: false, error }` (`"Lab order not found."` or `"Lab report is not available yet."`) |

</frozen-after-approval>

## Code Map

- `src/lib/types/domain.ts` -- Reuse `medicationLineItemSchema`, `pharmacyOrderSchema`, `labOrderSchema`, `PharmacyOrder`, `LabOrder`, `MedicationLineItem`, `ActionResult`.
- `src/lib/doctor/guard.ts` -- Reuse `requireDoctorProfile()`, `DOCTOR_AUTH_ERROR`, `logDoctorActionFailure`, `PostgrestLikeError`.
- `src/lib/doctor/schemas.ts` -- Extend with `createPharmacyOrderSchema`, `createLabOrderSchema`, `getDoctorLabReportSignedUrlSchema`, and `COMMON_LAB_TEST_PRESETS`.
- `src/lib/doctor/actions.ts` -- Extend with `createPharmacyOrderAction`, `createLabOrderAction`, `getDoctorLabReportSignedUrlAction` (reusing `CLINIC_FILES_BUCKET`, `SIGNED_URL_TTL_SECONDS`, `mapDoctorMutationError`).
- `src/app/doctor/page.tsx` -- Extend SSR fetch to load doctor-scoped `pharmacy_orders` and `lab_orders` (`.eq("doctor_id", profile.id).in("appointment_id", appointmentIds)`) parsed via `pharmacyOrderSchema` / `labOrderSchema`.
- `src/app/doctor/doctor-consultation-workspace.tsx` -- Render issued orders list, pharmacy order builder (multi-item), and lab order form (presets + custom) in the appointment detail pane (or extract order panel component `src/app/doctor/doctor-orders-panel.tsx` to keep files concise).
- `src/lib/patient/actions.ts` -- Reference `getPatientLabReportSignedUrlAction` pattern for lab report signed URLs; do not modify.
- `tests/doctor-consultation.test.ts` -- Extend unit tests for all new actions, schemas, `DoctorPortalPage` order loading, and edge cases.

## Tasks & Acceptance

**Execution:**
- [x] `src/lib/doctor/schemas.ts` -- Add `COMMON_LAB_TEST_PRESETS`, `createPharmacyOrderSchema`, `createLabOrderSchema`, and `getDoctorLabReportSignedUrlSchema` -- Validates structured medication line items, bounded test names/notes, and UUIDs.
- [x] `src/lib/doctor/actions.ts` -- Implement `createPharmacyOrderAction`, `createLabOrderAction`, and `getDoctorLabReportSignedUrlAction` -- Enforces doctor auth, owned active-appointment checks, `pending`/`ordered` defaults, and 300s `clinic-files` signed URLs.
- [x] `src/app/doctor/page.tsx` -- Load `pharmacy_orders` and `lab_orders` scoped to `doctor_id = profile.id` and `appointmentIds`, validate with Zod `.safeParse()`, and pass to `DoctorConsultationWorkspace` -- Supplies live order status and report paths via SSR.
- [x] `src/app/doctor/doctor-orders-panel.tsx` & `src/app/doctor/doctor-consultation-workspace.tsx` -- Build order creation forms (multi-row pharmacy items + lab quick-pick presets/custom input) and issued order cards (statuses, items, `result_notes`, signed-URL report button) -- Delivers Story 4.2 UI without bloating the workspace file.
- [x] `tests/doctor-consultation.test.ts` -- Add Vitest coverage for `createPharmacyOrderAction`, `createLabOrderAction`, `getDoctorLabReportSignedUrlAction`, and `DoctorPortalPage` order loading -- Verifies all I/O & Edge-Case Matrix scenarios.

**Acceptance Criteria:**
- Given an authenticated `doctor` viewing an active (`scheduled` or `in_progress`) appointment in `/doctor`, when they add one or more medication line items and submit, then a `pending` `pharmacy_orders` row is created and displayed under that appointment.
- Given an authenticated `doctor` viewing an active appointment in `/doctor`, when they pick a common lab test preset or enter a custom test name and submit, then an `ordered` `lab_orders` row is created and displayed under that appointment.
- Given an appointment in `completed` or `cancelled` status, when viewed in `/doctor`, then order creation forms are hidden/disabled and server actions reject order creation; existing issued orders, `result_notes`, and signed-URL lab report buttons remain viewable.

## Implementation Notes

## Plan Change Log

## Review Triage Log

- Pass 1 (`quick`): 0 high, 0 medium, 0 low, 0 false, 0 maybe-false — no unmet acceptance criteria, broken rules, or bugs found.

## Design Notes

- **Extract `DoctorOrdersPanel` component:** `doctor-consultation-workspace.tsx` is already 733 lines; placing the pharmacy/lab order forms and issued order lists in `src/app/doctor/doctor-orders-panel.tsx` keeps both components focused and maintainable.
- **Accept typed objects in order actions:** `createPharmacyOrderAction` takes `{ appointmentId, items, notes? }` (matching `MedicationLineItem[]` structured input) and `createLabOrderAction` takes `FormData | CreateLabOrderInput`; both return `ActionResult<PharmacyOrder | LabOrder>` and call `revalidatePath("/doctor")`.
- **Single-query appointment ownership & status guard:** Order creation actions fetch `appointments` with `.eq("id", appointmentId).eq("doctor_id", doctor.id).maybeSingle()`, reject missing rows as `"Appointment not found."`, reject `completed`/`cancelled` as `"Orders can only be issued for scheduled or in-progress consultations."`, and pass `appointment.patient_id` into the insert.

## Verification

**Commands:**
- `npm test -- tests/doctor-consultation.test.ts` -- expected: all unit tests pass
- `npm run typecheck` -- expected: 0 TypeScript errors
- `npm run lint` -- expected: 0 lint errors or warnings

**Manual checks (if no CLI):**
- Inspect `/doctor` in dev mode with a seeded doctor account: create a pharmacy order with 2 items, create a lab order via preset and custom input, verify status badges and order details render immediately.


## Code Review

### 2026-12-03
> **Code review complete.** 1 `decision-needed`, 6 `patch`, 1 `defer`, 7 rejected.

- [x] [Review][Patch] Add DB `BEFORE INSERT` trigger in `supabase/migrations/0007_guard_order_active_appointment.sql` enforcing `appointments.status IN ('scheduled', 'in_progress')` for `pharmacy_orders` and `lab_orders` [src/lib/doctor/actions.ts:576]
- [x] [Review][Patch] Missing unit test coverage for auth guards, non-empty notes, order query errors, DB/storage errors, and cancelled lab order case [tests/doctor-consultation.test.ts:1]
- [x] [Review][Patch] Unlogged/un-revalidated state if `parseOrderRow` fails after insert [src/lib/doctor/actions.ts:682]
- [x] [Review][Patch] Unbounded `items` array in `createPharmacyOrderSchema` [src/lib/doctor/schemas.ts:57]
- [x] [Review][Patch] Array index used as React `key` for dynamic medication rows [src/app/doctor/doctor-orders-panel.tsx:239]
- [x] [Review][Patch] Missing `aria-pressed` on lab test preset buttons [src/app/doctor/doctor-orders-panel.tsx:433]
- [x] [Review][Patch] Concurrent `View Lab Report` clicks overwrite `openingLabOrderId` [src/app/doctor/doctor-orders-panel.tsx:190]
- [x] [Review][Defer] Client UI and live Postgres RLS are not exercised by automated tests [tests/doctor-consultation.test.ts:1] — deferred: E2E and live Supabase RLS verification is scoped to `E06` (`epic-verification-deploy`), and jsdom/React Testing Library is not configured in the current Vitest setup.

#### Rejected
- `R4` (`low`): Whitespace-only inputs pass HTML `required` — server-side Zod already rejects cleanly; adding regex patterns across 5 inputs adds unnecessary complexity.
- `R6` (`false`): Async `window.open` after `await` — `handleOpenLabReport` already checks `if (!opened)` and shows a clear popup-blocked error banner, matching `handleOpenAttachment`.
- `R8` (`false`): Order query errors discard already-loaded appointment context — intentional fail-closed behavior matching Story 4.1.
- `R9` (`low`): Unbounded order queries in `DoctorPortalPage` — already scoped to <=200 appointments; adding an arbitrary `.limit()` without pagination would silently drop orders.
- `R10` (`low`): Redundant `router.refresh()` and cross-appointment feedback — `router.refresh()` is required to refresh SSR props; cross-appointment pending feedback is rare.
- `R11` (`false`): Missing `report_storage_path` prefix validation — `report_storage_path` is a server-stored column on a doctor-owned `lab_orders` row, Storage RLS enforces `lab-reports/`, and this matches `getPatientLabReportSignedUrlAction`.
- `R19` (`false`): No Realtime/polling for external status updates — `arch-spine.md` and Story 4.2 specify SSR + refresh on load/mutation, matching `/patient` and Story 4.1.
