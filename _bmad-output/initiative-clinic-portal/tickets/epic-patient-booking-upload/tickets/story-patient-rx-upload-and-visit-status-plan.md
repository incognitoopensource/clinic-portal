---
title: "Patient uploads prior prescriptions and views order/lab updates"
type: feature
ticket: '2'
created: '2026-12-03'
status: built
baseline_revision: 'd88179039b8bc6973da085135c67c2979047c751'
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

**Problem:** `/patient` currently only supports slot booking and cancellation, leaving patients unable to upload prior prescriptions to private storage, open their uploaded attachments securely, or view linked pharmacy and lab order/report updates.

**Approach:** Add Zod schemas and role-guarded Server Actions in `src/lib/patient/` for uploading/deleting prior prescriptions (`clinic-files` Storage + `appointment_attachments`) and generating short-lived signed URLs for owned attachments and lab reports, load attachments and orders in `src/app/patient/page.tsx`, and render them inside each appointment card in `PatientPortalWorkspace`.

## Boundaries & Constraints

**Always:**
- Enforce `requireRole(["patient"])` on `/patient` and `requirePatientProfile()` on every patient Server Action (`AD-2`).
- Validate uploaded file presence, non-empty size (`<= MAX_CLINIC_FILE_BYTES`, 10 MB), and MIME type (`ALLOWED_CLINIC_MIME_TYPES`: `application/pdf`, `image/png`, `image/jpeg`, `image/webp`) server-side before Storage upload.
- Store prescriptions in private `clinic-files` under `prescriptions/{appointmentId}/{uuid}-{sanitizedName}` and clean up the Storage object if the `appointment_attachments` insert fails.
- Serve attachment and lab report access exclusively via short-lived server-generated signed URLs (`300` s TTL) after verifying ownership (`patient_id = profile.id`) (`AD-4`).
- Scope all `appointment_attachments`, `pharmacy_orders`, and `lab_orders` queries to `patient_id = profile.id` and return `{ ok: true; data: T } | { ok: false; error: string }` from all Server Actions.

**Never:**
- Never expose public bucket URLs or unverified signed URLs for `clinic-files` objects.
- Never allow patients to upload or delete attachments on `completed` or `cancelled` appointments (only `scheduled` or `in_progress`, matching `0004_review_hardening.sql`).
- Never allow patients to create or mutate `pharmacy_orders` or `lab_orders`.
- Never alter existing `bookPatientSlotAction` / `cancelPatientAppointmentAction` contracts or break existing `tests/patient-booking.test.ts` assertions.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Upload valid prescription | `appointmentId` (UUID) owned with `scheduled`/`in_progress`, valid PDF/image `<= 10MB` | Uploads to `clinic-files` `prescriptions/{id}/...`, inserts `appointment_attachments`, revalidates `/patient` | Cleanup Storage object and return `{ ok: false, error }` if DB insert fails |
| Invalid file or inactive appointment | Wrong MIME type, `> 10MB`, empty file, or `completed`/`cancelled`/unowned appointment | Rejects before/without leaving orphaned file or DB row | Return clear validation or authorization error |
| Delete own attachment | `attachmentId` (UUID) owned on `scheduled`/`in_progress` appointment | Deletes `appointment_attachments` row and removes Storage object | Reject unowned or `completed`/`cancelled` appointment cleanly |
| View attachment or lab report | `attachmentId` or `labOrderId` (UUID) owned by caller (with `report_storage_path` for lab) | Verifies ownership, calls `createSignedUrl(..., 300)`, returns `{ signedUrl }` | Reject unowned, missing, or non-patient caller without leaking paths |
| View pharmacy & lab orders | Patient loads `/patient` with linked `pharmacy_orders` / `lab_orders` | Appointment cards show pharmacy status + medication items and lab test, status, result notes, and report button | Empty/absent orders render cleanly; malformed rows skipped with `loadError` |

</frozen-after-approval>

## Code Map

- `src/lib/types/domain.ts` -- Reuse `MAX_CLINIC_FILE_BYTES`, `ALLOWED_CLINIC_MIME_TYPES`, `appointmentAttachmentSchema`, `pharmacyOrderSchema`, `labOrderSchema`, `ActionResult`. Do not modify.
- `src/lib/patient/guard.ts` -- Reuse `requirePatientProfile()`, `PATIENT_AUTH_ERROR`, `logPatientActionFailure()`. Do not modify.
- `src/lib/patient/schemas.ts` -- Add Zod schemas for `uploadPrescriptionInputSchema`, `deleteAttachmentInputSchema`, `signedUrlInputSchema` (attachment/lab order IDs).
- `src/lib/patient/actions.ts` -- Keep `bookPatientSlotAction` and `cancelPatientAppointmentAction` intact; add `uploadPatientPrescriptionAction`, `deletePatientAttachmentAction`, `getPatientAttachmentSignedUrlAction`, and `getPatientLabReportSignedUrlAction`.
- `src/app/patient/page.tsx` -- Keep existing doctor/slot/appointment queries; add `appointment_attachments`, `pharmacy_orders`, and `lab_orders` queries scoped to `patient_id = profile.id` and pass to `PatientPortalWorkspace`.
- `src/app/patient/patient-portal-workspace.tsx` -- Extend `PatientPortalWorkspaceProps` (optional defaults for backward compatibility) and render prescription upload/list + pharmacy/lab order sections per appointment card.
- `supabase/migrations/0001_init.sql`, `supabase/migrations/0004_review_hardening.sql` -- Existing `clinic-files` bucket, `appointment_attachments`, `pharmacy_orders`, `lab_orders`, and RLS policies. Do not modify.
- `tests/patient-booking.test.ts` -- Update `from(table)` mock if needed for new `page.tsx` queries; keep all existing assertions passing.

## Tasks & Acceptance

**Execution:**
- [x] `src/lib/patient/schemas.ts` -- Add `uploadPrescriptionInputSchema`, `deleteAttachmentInputSchema`, `attachmentSignedUrlInputSchema`, and `labReportSignedUrlInputSchema` -- Keeps server action input validation strict and unit-testable.
- [x] `src/lib/patient/actions.ts` -- Implement `uploadPatientPrescriptionAction`, `deletePatientAttachmentAction`, `getPatientAttachmentSignedUrlAction`, and `getPatientLabReportSignedUrlAction` using `requirePatientProfile()`, private `clinic-files` Storage (`prescriptions/{appointmentId}/...`), and `createSignedUrl(..., 300)` -- Enforces `AD-2` and `AD-4` with rollback cleanup on partial failure.
- [x] `src/app/patient/page.tsx` -- Query caller's `appointment_attachments`, `pharmacy_orders`, and `lab_orders` in parallel with existing queries, parse via domain schemas with truncation/skip tracking, and pass to `PatientPortalWorkspace` -- Loads isolated patient attachments and clinical order updates server-side.
- [x] `src/app/patient/patient-portal-workspace.tsx` -- Add prior prescription upload form (for `scheduled`/`in_progress` appointments), attachment list with signed-URL View and Delete buttons, and Pharmacy Orders + Lab Orders status/result/report sections inside each appointment card -- Delivers Story 3.2 UI within existing `teal`/clinical Tailwind styling.
- [x] `tests/patient-rx-orders.test.ts` (and `tests/patient-booking.test.ts` if `page.tsx` mocks need new table stubs) -- Add Vitest unit tests covering schemas, upload validation/rollback/success, attachment deletion, signed-URL ownership checks for attachments & lab reports, and `PatientPortalPage` loading of attachments/orders -- Verifies I/O Matrix and `AD-2`/`AD-4` boundaries.

**Acceptance Criteria:**
- Given an authenticated `patient` with a `scheduled` or `in_progress` appointment on `/patient`, when they upload a valid PDF or image prescription, then it is stored privately in `clinic-files` under `prescriptions/{appointment_id}/...`, listed on that appointment, and rejected for invalid types, oversized files, or other patients' appointments.
- Given an authenticated `patient` viewing their appointment attachments or completed lab order reports, when they click to open a file, then the server verifies ownership and opens a short-lived signed URL (never a public URL).
- Given an authenticated `patient` whose appointment has linked `pharmacy_orders` or `lab_orders`, when they view My Appointments on `/patient`, then they see pharmacy order statuses/items and lab order test names, statuses, result notes, and signed report links.

## Implementation Notes

## Plan Change Log

## Review Triage Log

### Pass 1 (quick)
- Counts: 0 high, 1 medium, 0 low, 0 false, 0 maybe-false
- `next.config.ts` (`nextConfig`): **medium** -> **patch** — `next.config.ts` is `{}` so Next.js 16's default `1mb` Server Action `bodySizeLimit` rejects valid 1–10 MB `FormData` prescription uploads before `uploadPatientPrescriptionAction` runs; set `experimental.serverActions.bodySizeLimit` to `"12mb"` so 10 MB files + multipart overhead reach server-side `MAX_CLINIC_FILE_BYTES` validation.

## Design Notes

- **On-demand signed URLs (300s TTL):** Generate signed URLs via Server Actions on click rather than pre-signing all files during SSR, preventing expired URLs in idle browser tabs and avoiding unnecessary Storage API calls.
- **Unique collision-safe Storage keys:** Build keys as `prescriptions/${appointmentId}/${crypto.randomUUID()}-${safeFilename}` (sanitizing to `[a-zA-Z0-9._-]`) so re-uploading a file with the same name never hits the `appointment_attachments.storage_path` unique constraint.
- **Backward-compatible workspace props:** Give new props on `PatientPortalWorkspaceProps` (`attachments`, `pharmacyOrders`, `labOrders`) optional defaults (`= []`) so existing callers or tests remain valid.

## Verification

**Commands:**
- `npm test -- tests/patient-rx-orders.test.ts tests/patient-booking.test.ts` -- expected: all patient booking, attachment upload, signed URL, and order loading tests pass
- `npm run typecheck` -- expected: exits 0 with no TypeScript errors
- `npm run lint` -- expected: exits 0 with no ESLint errors
- `npm run build` -- expected: Next.js production build succeeds

## Code Review

### 2026-12-03
> **Code review complete.** 0 `decision-needed`, 11 `patch`, 0 `defer`, 5 rejected.

- [x] [Review][Patch] Infinite re-render loop when `attachments` prop is omitted [src/app/patient/patient-portal-workspace.tsx:105]
- [x] [Review][Patch] Client-supplied MIME type trusted without magic-byte validation [src/lib/patient/actions.ts:288]
- [x] [Review][Patch] Orphaned DB row if `appointmentAttachmentSchema.safeParse` fails after insert [src/lib/patient/actions.ts:445]
- [x] [Review][Patch] Missing client-side file size check before Server Action upload [src/app/patient/patient-portal-workspace.tsx:355]
- [x] [Review][Patch] Popup-blocker failure ignored when opening signed URL [src/app/patient/patient-portal-workspace.tsx:447]
- [x] [Review][Patch] Non-patient caller rejection untested for delete and signed-URL actions [tests/patient-rx-orders.test.ts:283]
- [x] [Review][Patch] `PatientPortalPage` error propagation untested for new queries [tests/patient-rx-orders.test.ts:468]
- [x] [Review][Patch] Storage upload failure and DB delete failure guards untested [tests/patient-rx-orders.test.ts:207]
- [x] [Review][Patch] Storage rollback `remove()` error not logged [src/lib/patient/actions.ts:435]
- [x] [Review][Patch] Unsanitized `file_name` stored in `appointment_attachments` [src/lib/patient/actions.ts:421]
- [x] [Review][Patch] Missing upload format/size hint and lab `report_file_name` label in UI [src/app/patient/patient-portal-workspace.tsx:976]

#### Rejected
- `R5` (`false`, rejected): `supabase/migrations/0004_review_hardening.sql` already enforces `status IN ('scheduled', 'in_progress')` atomically in RLS policies (`clinic_files_insert`, `clinic_files_delete`, `attachments_insert_patient`, `attachments_delete_patient`).
- `R6` (`false`, rejected): `PatientPortalPage` already tracks `truncatedResults` at `ATTACHMENT_FETCH_LIMIT = 500`, and no per-appointment cap is specified in the story or schema.
- `R8` (`low`, rejected): Minor internal duplication across 2–3 small functions; adding shared abstraction here is purely stylistic and not user-facing.
- `R14` (`false`, rejected): Same as `R5`: Postgres RLS policies in `0004_review_hardening.sql` enforce `status IN ('scheduled', 'in_progress')` atomically.
- `R19` (`false`, rejected): `deletePatientAttachmentAction` was explicitly approved in the Story 3.2 plan; live Supabase RLS/E2E is owned by `E06` and `jsdom`/`@testing-library/react` is not installed in `package.json`.
