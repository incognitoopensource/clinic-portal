---
title: 'Lab staff collect samples, record results, and upload reports'
type: feature
ticket: '2'
created: '2026-12-03'
status: built
baseline_revision: 'b61c2ce82fa6b4a2d5f6def59c60dd09d8d54453'
route: full
route_source: auto
risk: medium
review: thorough
review_source: pinned
lenses_ran: [quick, edge-case-hunter, verification-gap]
review_loop_iteration: 0
context:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `/lab` is a static overview, so Lab staff cannot collect samples, record results, attach a report, or complete an ordered test; nothing a Doctor orders ever becomes a result the Patient or Doctor can read.

**Approach:** Replace the overview with a clinic-wide test queue and Lab-only Server Actions for sample collection, result notes, private report upload, and completion. One new guard trigger makes "results or report before `completed`" and the post-completion freeze database rules; Doctor and Patient portals already render results and sign report URLs, so this story proves that rendering.

## Boundaries & Constraints

**Always:**
- Resolve the actor with an active-`lab` check inside every action (`AD-2`); never trust a role from the request.
- Validate transitions with `canTransitionLabOrderStatus`, and update with `.eq("status", current)` plus `updated_by = profile.id` so races fail closed (`AD-6`, `R4`).
- Refuse completion unless non-blank result notes or a report path exists — in the action and in the new DB trigger.
- Freeze `result_notes` and the report fields once an order is `completed`; the trigger refuses any later change.
- Validate upload type by magic bytes and size (≤ 10 MB), store under `lab-reports/<lab_order_id>/`, and remove the object if the metadata update fails (`AD-4`).
- Zod-parse every row; a failed query renders an error notice, never an empty queue, and one invalid row never hides the valid ones.

**Never:**
- Never edit `src/app/doctor/*`, `src/app/patient/*`, Doctor order creation, appointment/slot logic, the `clinic-files` privacy, or the `prescriptions/` rules — `R3` rendering is verification-only.
- Never let lab change `test_name` or `clinical_notes`; never replace or delete a report after completion; never add an undo for `completed`.
- No realtime, polling, paid service, new table, or new column; `0008` installs a trigger only.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Load queue | Lab session; orders from 2+ doctors in all 3 statuses | Every order once; `ordered` first, newest first within a status; names, test, notes, badge, created + updated stamps | Query failure → load-error notice, never an empty queue; one bad row → non-blocking notice |
| Collect sample | `ordered` test, target `sample_collected` | Row reads `Sample collected`; `updated_by` = actor, fresh `updated_at` | — |
| Save notes | `ordered`/`sample_collected` test | Notes stored and re-rendered; revisable until completion | Blank notes clear the field |
| Upload report | Valid PDF/PNG/JPEG/WebP ≤ 10 MB, not completed | Object under `lab-reports/<id>/`; order records path, file name, MIME | Wrong type/size or bad contents refused; no object, order unchanged |
| Complete empty | `sample_collected`, no notes and no report | Refused, status unchanged, audit untouched | Action and DB both refuse with a readable reason |
| Complete with result | Notes or report present | `completed`; actor stamped; frozen afterwards | — |
| Edit completed | `completed` order | Refused; name, notes, results, report unchanged | DB refuses |
| Wrong role | `doctor`, `pharmacy`, `patient`, or `admin` | Refused; no row changes | `Only active lab staff can perform this action.` |
| Concurrent change | Status moved between read and update | Refused; nothing written | `Order status changed concurrently. Refresh and try again.` |

</frozen-after-approval>

## Code Map

- `supabase/migrations/0007_guard_order_active_appointment.sql` -- Trigger-install pattern (function, `REVOKE EXECUTE`, `DROP/CREATE TRIGGER`, `BEGIN/COMMIT`) for `0008`.
- `supabase/migrations/0004_review_hardening.sql:634-746` -- `clinic-files` insert/update/delete policies already allow lab uploads only while `lo.status <> 'completed'`.
- `src/lib/patient/actions.ts:268-371` -- `sanitizeFileName`, `matchesMagicBytes`, `validateUploadFile`, `rollbackStorageUpload`; extract the first three.
- `src/lib/pharmacy/{guard,schemas,actions}.ts` (new in 5.1) -- Guard, Zod, conditional-update, and error-mapping shape to mirror.
- `src/lib/types/domain.ts` -- `LabOrder`, `labOrderSchema`, `LabOrderStatus`, `canTransitionLabOrderStatus`, `MAX_CLINIC_FILE_BYTES`, `ALLOWED_CLINIC_MIME_TYPES`, `clinicFileMimeTypeSchema`; do not edit.
- `src/app/doctor/doctor-orders-panel.tsx:46-59,548+` -- Existing lab status badge/labels and signed-report button (verify only).
- `src/app/patient/patient-portal-workspace.tsx:1074+` -- Existing patient result/report rendering (verify only).
- `src/app/pharmacy/pharmacy-queue-workspace.tsx` -- Queue card, notice, and feedback patterns to mirror.
- `src/app/lab/page.tsx`, `src/app/lab/layout.tsx` -- Placeholder and nav label to replace.
- `tests/domain-and-migration.test.ts:391` -- Reads migration SQL; extend it to assert `0008`'s gate and freeze.

## Tasks & Acceptance

**Execution:**
- [x] `supabase/migrations/0008_guard_lab_order_completion.sql` -- Add a `BEFORE INSERT OR UPDATE` trigger: refuse `→ completed` when result notes are blank and no report path exists; refuse any change to result/report fields once `completed` -- Makes the completion rule and freeze database truth.
- [x] `src/lib/clinic-files.ts` -- Move `sanitizeFileName`, `matchesMagicBytes`, and a label-parameterised `validateClinicFileUpload` out of `patient/actions.ts` -- One validator serves prescriptions and lab reports.
- [x] `src/lib/patient/actions.ts` -- Import the extracted helpers, passing `"prescription"` so existing messages and behaviour are unchanged -- No duplicated security logic.
- [x] `src/lib/lab/guard.ts` -- Add `requireLabProfile`, `LAB_AUTH_ERROR`, `logLabActionFailure`, `PostgrestLikeError` -- Role gate outside `"use server"`.
- [x] `src/lib/lab/schemas.ts` -- Add `updateLabOrderStatusSchema`, `saveLabResultNotesSchema` (trimmed, bounded, blank → null), `uploadLabReportSchema`, and input types -- Validate direct invocations.
- [x] `src/lib/lab/actions.ts` -- Add `updateLabOrderStatusAction`, `saveLabResultNotesAction`, `uploadLabReportAction`: guard → parse → fetch `{id, status, result_notes, report_storage_path}` → refuse illegal/repeated transitions, completed edits, and empty completion → conditional update with `updated_by` → parse row → `revalidatePath("/lab")`; upload validates, stores under `lab-reports/<id>/`, writes metadata, rolls back the object on failure, and removes the superseded object when replacing a pre-completion report -- Single write paths for status, results, and report.
- [x] `src/app/lab/page.tsx` -- SSR-load every order and the patient/doctor `id, full_name, role` rows they reference, `safeParse` both, pass queue + `loadError` + skipped notice -- Supplies the queue under existing RLS.
- [x] `src/app/lab/lab-queue-workspace.tsx` -- Client queue sorted `ordered` → `sample_collected` → `completed`, newest first within a status; cards with names, test, clinical notes, badge, stamps; collect button, results editor with save, report file input with 10 MB client check, complete button; read-only completed cards; feedback and empty/error states -- Delivers `R2`/`R4` UI.
- [x] `src/app/lab/layout.tsx` -- Rename nav item to `Test queue` -- Nav matches the page.
- [x] `tests/lab-fulfillment.test.ts` -- Cover the matrix, both upload failure paths, and page loading/error paths -- Proves the criteria.
- [x] `tests/domain-and-migration.test.ts` -- Assert `0008` installs the completion-gate and freeze trigger with its `REVOKE` -- Keeps the SQL invariants tested.

**Acceptance Criteria:**
- Given test orders from more than one doctor in `ordered`, `sample_collected`, and `completed`, when a lab user opens `/lab`, then every order appears once, `ordered` first and newest first within a status, with patient, doctor, test name, clinical notes, badge, and created/updated timestamps.
- Given an `ordered` test, when the lab user marks the sample collected, then the row reads `Sample collected` in the same view and `updated_by`/`updated_at` record that user.
- Given an `ordered` or `sample_collected` test, when the lab user saves result notes, then they persist and re-render, and stay editable until completion.
- Given an `ordered` or `sample_collected` test, when the lab user attaches an allowed PDF/PNG/JPEG/WebP file of ≤ 10 MB, then it lands under that test's folder and the order records its path, name, and type; another type or a larger file is refused with a reason and nothing changes.
- Given a `sample_collected` test with no notes and no report, when completion is attempted from the action or directly from a lab session, then both refuse, the status stays, and audit fields do not move; completion succeeds once either exists and stamps the lab user.
- Given a completed test with notes and a report, when the patient opens `/patient` and the ordering doctor opens `/doctor`, then both read `Completed` with the notes and can open the report only through a short-lived signed URL.
- Given a signed-in `doctor`, `pharmacy`, `patient`, or `admin`, when any lab action is invoked, then it is refused and no order changes; moving `ordered` straight to `completed`, or editing a completed order's name, clinical notes, results, or report, is refused and leaves the row unchanged.
- Given no orders or a failing query, when the lab user opens `/lab`, then an explicit empty state or load-error notice appears and a failure is never shown as an empty queue.

## Implementation Notes

- Added `supabase/migrations/0008_guard_lab_order_completion.sql`: a `BEFORE INSERT OR UPDATE` trigger on `public.lab_orders` that raises `P0001` when `→ completed` has neither non-blank `result_notes` nor a report that lives under `lab-reports/<order id>/` with a file name and MIME type, and when any status, test-name, clinical-notes, `updated_by`, result, or report field changes on an already-completed row. Installed with the `0007` pattern (`REVOKE EXECUTE`, `BEGIN/COMMIT`).
- Extracted `sanitizeFileName`, `matchesMagicBytes`, and a label-parameterised `validateClinicFileUpload` into `src/lib/clinic-files.ts`; `uploadPatientPrescriptionAction` now passes `"prescription"`, so its messages and behaviour are byte-for-byte unchanged.
- Added `src/lib/lab/{guard,schemas,actions}.ts`: active-lab guard; Zod input for status, result notes (trimmed ≤ 4000, blank → null), and report upload; three actions — status (conditional `.eq("status")` + `updated_by`, completion gate before the write), notes (conditional update, completed refusal), and report (validate → `lab-reports/<id>/…` storage upload → metadata update → object rollback on failure → superseded-object cleanup after success). Every action re-`safeParse`s the returned row and revalidates `/lab`.
- Replaced the `/lab` placeholder: `src/app/lab/page.tsx` SSR-loads every order plus the patient/doctor `id, full_name, role` rows, `safeParse`s both with per-row skip counting, and passes `loadError`/`skippedNotice`; `src/app/lab/lab-queue-workspace.tsx` sorts `ordered → sample_collected → completed` (newest first within a status), renders names/test/clinical notes/badge/stamps plus collect, save-results, report-upload (10 MB client check), and complete controls, and renders completed cards read-only. Nav item renamed to `Test queue`.
- Added `tests/lab-fulfillment.test.ts` (56 tests): schema bounds; role isolation for doctor/pharmacy/patient/admin/inactive lab/anonymous across all three actions; collect, all illegal/repeated/completed transitions; empty-completion refusal and completion with notes or a report; notes save/clear/completed/concurrent/bounds; report success, replacement cleanup, unsupported type, magic-byte mismatch, oversize, empty and missing files, storage failure, metadata failure rollback, thrown-write rollback, concurrent status; the `lab_orders` projection matching `labOrderSchema`; page loading (multi-doctor, all statuses), load failures, skipped-row and profile notices, truncation, the unreadable-queue error state, empty state; workspace ordering, read-only completed rendering, and the named file input; and `R3` Completed/notes/report rendering in `DoctorOrdersPanel` and `PatientPortalWorkspace`. Extended `tests/domain-and-migration.test.ts` to assert `0008`'s trigger events, gate conjunction, freeze columns, report-path shape, `P0001`, `RETURN NEW`, `REVOKE`, and transaction wrapper.
- Verified: `npm test -- tests/lab-fulfillment.test.ts tests/domain-and-migration.test.ts` (74/74), `npm run typecheck`, `npm run lint` (0 errors/warnings), `npm test` (205 passed, 1 live RLS integration test skipped because `SUPABASE_SERVICE_ROLE_KEY` is unset), `npm run build`.
- Review patches: the completion trigger also fires on INSERT (a direct doctor insert cannot create a frozen empty `completed` order), the DB gate tests for any non-whitespace character, the report metadata update matches the row it is replacing, and `resultNotes` is nullable-but-required so an omitted field is rejected instead of clearing stored notes.
- Thorough-review patches: the freeze now also covers status, test name, clinical notes, and `updated_by`, so a doctor cannot rewrite notes and a lab user cannot restamp attribution on a completed order; a report only counts when its path is under `lab-reports/<id>/` and its name and MIME are present; the upload lock matches `report_storage_path` (so a concurrent notes save cannot fail an upload) while a thrown metadata write now rolls the object back; result-notes saves are `updated_at`-conditional; every post-write parse failure revalidates and reports updated-but-unverified; the file input no longer remounts on `updated_at` and has an accessible name; and the queue is bounded to 500 rows with truncation/names notices and an all-unreadable error state. The projection constant moved to `src/lib/lab/select-columns.ts` because a non-async export in a `"use server"` module silently emptied the module and failed the build — a failure the typechecker did not catch.
- Not verified live: no Supabase project was queried and no migration was applied, so the `0008` trigger, the storage policies, and the click-through manual flow remain unexercised against PostgreSQL/Storage.
- Known residual risk: in the rare race where the order completes between the upload read and its metadata write, the action tries to delete the just-uploaded object, but the `clinic_files_delete` policy requires `lo.status <> 'completed'`, so that rollback delete can be refused and leave one orphaned object (logged, never surfaced).

## Plan Change Log

- Status moved `in-progress` → `review` after implementation and local verification.

## Review Triage Log

- Pass 1 (`quick`, 2026-12-03): 0 high, 1 medium, 3 low, 0 false, 0 deferred → 4 patch.
- [medium][patch] `supabase/migrations/0008_guard_lab_order_completion.sql:50` — the trigger was `BEFORE UPDATE` only, so a direct doctor INSERT of a `completed` order with no results bypassed the gate and was then frozen. Verified: the insert policy constrains role and appointment, never `status`, and the only insert guard checks appointment status; trigger now fires `BEFORE INSERT OR UPDATE`.
- [low][patch] `supabase/migrations/0008_guard_lab_order_completion.sql:35` — `btrim()` treats tabs/newlines/NBSP as content while the action's `trim()` rejects them, so a direct lab update could complete a visually empty order. Verified against the action gate; the DB gate now tests for any non-whitespace character.
- [low][patch] `src/lib/lab/actions.ts:413` — the report metadata update was conditional on status only, so two concurrent replacements both matched and the losing upload was orphaned. Verified: `.eq("status", existing.status)` alone cannot order the writers; the update now also matches the row's `updated_at`, sending the loser through the existing rollback.
- [low][patch] `src/lib/lab/schemas.ts:25` — `resultNotes` was `.nullish()`, so an omitted field transformed to `null` and `saveLabResultNotesAction({ orderId })` silently cleared stored notes. Verified against the action's unconditional write; the field is now nullable but required.

- Pass 2 (`thorough`: quick, edge-case-hunter, verification-gap, 2026-12-03): 0 high, 5 medium, 5 low, 2 false, 2 deferred → 12 patch, 2 defer, 2 false.
- [false] `supabase/migrations/0008_guard_lab_order_completion.sql:21` — a completed order could allegedly be reopened to `sample_collected` to unfreeze results. Refuted: `guard_lab_order_update` (`0004_review_hardening.sql:443-450`) runs before `0008` and already refuses any transition out of `completed`.
- [false] `supabase/migrations/0008_guard_lab_order_completion.sql:34` — an `ordered` row could allegedly be completed directly. Refuted: the same `0004` transition guard only permits `ordered → sample_collected` and `sample_collected → completed`, so the direct path is already refused.
- [medium][patch] `src/app/lab/page.tsx:42` — an unbounded read lets PostgREST's row cap silently drop the oldest orders. Verified: no `.limit`; now bounded to 500 with a truncation notice and an `id` tie-break.
- [medium][patch] `src/app/lab/page.tsx:60` + `src/app/lab/lab-queue-workspace.tsx` — a failed `profiles` read hid parsed orders, and skipped profiles were reported as hidden records. Verified; orders are kept with a names notice and the counters are separate.
- [medium][patch] `src/app/lab/page.tsx:50` — a set where every order row failed parsing rendered as an empty queue. Verified; an empty parsed set with skips now sets `loadError` (AC6).
- [medium][patch] `src/lib/lab/actions.ts:470` — a thrown metadata write left the just-uploaded report behind, breaking the AD-4 rollback promise. Verified: only the `updateError || !updated` path removed the object; the write is now wrapped and removes it on throw too.
- [medium][patch] `supabase/migrations/0008_guard_lab_order_completion.sql:21` — the freeze did not cover `test_name`, `clinical_notes`, `updated_by`, or `status`, so a doctor could rewrite notes and a lab user could restamp attribution on a completed order. Verified against the `0004` branches; all four are now frozen at this layer.
- [low][patch] `supabase/migrations/0008_guard_lab_order_completion.sql:36` — any non-blank string counted as a report, so a lab user could complete with `report_storage_path = 'x'` and the portals would sign a non-existent object. Verified: no CHECK on the column and no shape test; the gate now requires the `lab-reports/<id>/` prefix plus a file name and MIME.
- [low][patch] `src/lib/lab/actions.ts:423` — the `updated_at` lock was too broad: any concurrent notes save bumped it and failed an unrelated upload with a "status changed" message. Verified; the lock now matches `report_storage_path` (null-aware) and still orders concurrent replacements.
- [low][patch] `src/lib/lab/actions.ts:271` — concurrent result-notes saves were last-writer-wins. Verified: the update matched only `status`; it now also matches `updated_at`.
- [low][patch] `src/lib/lab/actions.ts:446` — a post-commit parse failure reported the write as failed and skipped revalidation. Verified; all three actions now revalidate and return updated-but-unverified messages.
- [low][patch] `src/app/lab/lab-queue-workspace.tsx:529` — the file input was keyed by `updated_at`, so saving notes remounted it and hid a staged file the button still sent. Verified; the key is now `order.id`.
- [low][patch] `src/app/lab/lab-queue-workspace.tsx:535` — the file input had no accessible name; the caption was a sibling paragraph. Verified; it now has `aria-label="Lab report file"`.
- [low][patch] `tests/domain-and-migration.test.ts:494` — the gate conjunction and `RETURN NEW` were unpinned, so an `AND`→`OR` or a missing return would ship green. Verified; both are now asserted, along with the new freeze and shape clauses.
- [low][patch] `tests/lab-fulfillment.test.ts` + `src/lib/lab/actions.ts:30` — the `lab_orders` projection was never compared with `labOrderSchema`, so a dropped column would empty the queue or report a false failure. Verified; a set-equality test now covers both projections. The constant moved to `src/lib/lab/select-columns.ts` because exporting it from the `"use server"` module emptied that module and broke `npm run build` (typecheck alone passed).
- [low][defer] `supabase/migrations/0008_guard_lab_order_completion.sql` — the gate, freeze, and `lab-reports` storage policies are still only asserted as source text; no test executes SQL. Verified: the live RLS suite is skipped without a service key and never touches `lab_orders`. Live execution is `E06` scope.
- [low][defer] `src/lib/lab/actions.ts:426` — a completion that lands between the upload read and its metadata write can still leave one orphaned object, because the delete policy requires `status <> 'completed'`. Verified; closing it needs a storage-policy change (E06). Already recorded as residual risk.
- [low][patch] Plan Execution task — said `BEFORE UPDATE` while the implementation, notes, and tests say `BEFORE INSERT OR UPDATE`. Corrected.

## Design Notes

- `0008` raises `P0001` for both the gate and the freeze so the action can surface the database message; the existing guard keeps `42501` for role/identity violations.
- Upload order is storage first, metadata second: the storage policy already refuses uploads once the order is `completed`, and a failed metadata update removes the object.
- Replacing a report before completion is allowed: after the metadata update succeeds, the superseded object is removed so storage does not accumulate orphans; a removal failure is logged, not surfaced.
- Extract the file validator rather than copy it: magic-byte checking is security logic and must not fork between prescriptions and lab reports. The label parameter reproduces the existing prescription messages exactly.
- Sort in the client so a status change re-orders rows (`ordered` first) without refetching; the server query stays `created_at desc`.
- Lab never needs a signed URL for its own report; it shows the stored file name, while Doctor/Patient continue to sign on read.
- `report_file_name` stores the sanitized display name, `report_mime_type` the validated MIME, `report_storage_path` the `lab-reports/<id>/…` key.

## Verification

**Commands:**
- `npm test -- tests/lab-fulfillment.test.ts tests/domain-and-migration.test.ts` -- expected: all pass
- `npm run typecheck` -- expected: 0 TypeScript errors
- `npm run lint` -- expected: 0 lint errors or warnings
- `npm test` -- expected: full suite green
- `npm run build` -- expected: production build succeeds

**Manual checks (if no CLI):**
- With seeded orders, open `/lab` as lab: collect a sample, save notes, upload a PDF, complete; confirm `/doctor` and `/patient` show `Completed` with notes and open the report by signed URL; attempt to edit the completed row directly and see the DB refusal.
