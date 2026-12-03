---
title: 'Pharmacy staff fulfill medication orders'
type: feature
ticket: '1'
created: '2026-12-03'
status: built
baseline_revision: 'e093188e36e7e803ee3a92493be87aa2b468d697'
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

**Problem:** `/pharmacy` is a static overview, so Pharmacy staff cannot see the medication orders Doctors issue or advance them; every prescription stops at `pending` and the visit loop never reaches `delivered`.

**Approach:** Replace the overview with a clinic-wide queue that reads `pharmacy_orders` through existing RLS, and add a role-gated Server Action that moves each order `pending` → `preparing` → `delivered` while stamping `updated_by` and `updated_at`. Doctor and Patient portals already render the resulting status, so this story only needs to prove that rendering still reflects it.

## Boundaries & Constraints

**Always:**
- Resolve the actor with an active-`pharmacy` check inside every action (`AD-2`); never trust a role from the request.
- Validate the transition with `canTransitionPharmacyOrderStatus`, and update with `.eq("status", current)` so a concurrent change fails closed (`AD-6`).
- Persist `updated_by = profile.id` in the same UPDATE; the existing `guard_pharmacy_order_update` trigger stays the final authority.
- Zod-parse every row before render; a failed query renders an error notice, never an empty queue.
- Fetch patient and doctor names through `profiles_select_clinical_staff`; the queue is clinic-wide, not scoped to one doctor.

**Never:**
- Never edit `src/app/doctor/*`, `src/app/patient/*`, Doctor order creation, or appointment/slot logic — `R3` rendering is verification-only.
- Never let pharmacy change items, notes, patient, doctor, or appointment; never add an undo/reopen for `delivered`.
- No realtime, polling, external service, new table, column, or migration for this story; the lab workflow belongs to `5.2`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Load queue | Pharmacy session; orders from 2+ doctors in all 3 statuses | Every order once, newest first; patient/doctor names, items, notes, badge, created + updated stamps | Query failure → load-error notice; never an empty queue |
| Start preparing | `pending` order, target `preparing` | Row reads `Preparing`; `updated_by` = actor, `updated_at` later | — |
| Deliver | `preparing` order, target `delivered` | Row reads `Delivered`; audit stamps record delivery; Doctor/Patient read `Delivered` after reload | — |
| Skip or reverse | `pending`→`delivered`, `preparing`→`pending`, or same→same | Refused before any write; status and audit fields unchanged | Readable reason naming both statuses |
| Unknown order | Id that RLS does not return | Refused | `Medication order not found.` |
| Concurrent change | Status moved between read and update | Refused, nothing written | `Order status changed concurrently. Refresh and try again.` |
| Wrong role | `doctor`, `patient`, `lab`, or `admin` session | Refused; no row changes | `Only active pharmacy staff can perform this action.` |
| Empty queue | No orders exist | Explicit empty state with guidance | — |

</frozen-after-approval>

## Code Map

- `src/lib/types/domain.ts` -- Reuse `PharmacyOrder`, `pharmacyOrderSchema`, `PharmacyOrderStatus`, `canTransitionPharmacyOrderStatus`, `ActionResult`, `Profile`; do not edit.
- `src/lib/doctor/guard.ts` -- Copy the guard shape: `require…Profile()`, `*_AUTH_ERROR`, `log…ActionFailure`, local `PostgrestLikeError`.
- `src/lib/doctor/actions.ts:165` -- `mapDoctorMutationError` maps `42501`/`P0001`; reuse the mapping shape.
- `src/lib/doctor/actions.ts:236` -- Conditional-update + `maybeSingle` concurrency pattern to mirror.
- `src/lib/supabase/server.ts` -- `createClient()`; the only DB/Storage access point.
- `src/app/doctor/page.tsx:43-191` -- SSR load and `safeParse` shape to mirror for `/pharmacy` (do not copy its truncation/skipped-row escalation; the queue must keep valid rows).
- `src/app/doctor/doctor-orders-panel.tsx:30-59` -- Pharmacy status style/label maps to reuse verbatim (copy, do not import from `/doctor`).
- `src/app/doctor/doctor-orders-panel.tsx:382-425` -- Order card markup: badge, items list, notes.
- `src/lib/admin/date-display.ts` + `src/lib/admin/use-has-mounted.ts` -- Deterministic UTC render then local timestamps.
- `src/app/pharmacy/page.tsx` -- Placeholder to replace; `src/app/pharmacy/layout.tsx` nav label.
- `tests/doctor-consultation.test.ts:1025` -- Page-loading test shape to mirror.

## Tasks & Acceptance

**Execution:**
- [x] `src/lib/pharmacy/guard.ts` -- Add `requirePharmacyProfile`, `PHARMACY_AUTH_ERROR`, `logPharmacyActionFailure`, `PostgrestLikeError` -- Server Actions need a role gate outside `"use server"`.
- [x] `src/lib/pharmacy/schemas.ts` -- Add `advancePharmacyOrderStatusSchema` (`orderId` uuid, `status` `pharmacyOrderStatusSchema`) and its input type -- Validate direct invocations.
- [x] `src/lib/pharmacy/actions.ts` -- Add `advancePharmacyOrderStatusAction`: guard → parse → fetch `{id, status}` by id → reject unknown/illegal transition with a status-naming message → conditional update `{status, updated_by}` matching the current status → parse row → `revalidatePath("/pharmacy")` -- Single atomic advancement path.
- [x] `src/app/pharmacy/page.tsx` -- SSR-load every order, newest first, plus the patient/doctor `id, full_name, role` rows they reference, `safeParse` both, pass the queue, `loadError`, and a non-blocking skipped-row notice to the workspace -- Supplies the queue without new RLS or a silent cap.
- [x] `src/app/pharmacy/pharmacy-queue-workspace.tsx` -- Client queue: counts (replaced by `Queue unavailable` when the load fails), error/empty states, feedback banner, order cards with names/items/notes/badges/stamps, per-row `Start preparing` / `Mark delivered`, local row update from the action result then `router.refresh()` -- Delivers `R1`/`R4` UI.
- [x] `src/app/pharmacy/layout.tsx` -- Rename nav item to `Fulfillment queue` -- Nav matches the page.
- [x] `tests/pharmacy-fulfillment.test.ts` -- Cover the I/O matrix, role isolation, and page loading/error paths -- Proves every criterion.

**Acceptance Criteria:**
- Given pharmacy orders from more than one doctor in `pending`, `preparing`, and `delivered`, when a pharmacy user opens `/pharmacy`, then each order appears once, newest first, with patient name, prescribing doctor name, medicine line items, notes, status badge, and created/updated timestamps.
- Given a `pending` order, when the pharmacy user starts preparing it, then the row reads `Preparing` without a page reload and `updated_by`/`updated_at` record that user.
- Given a `preparing` order, when the pharmacy user marks it delivered and the patient and prescribing doctor reload `/patient` and `/doctor`, then all three portals read `Delivered`.
- Given a `pending` order and a `preparing` order, when `delivered` is submitted for the pending one or the preparing one is moved back to `pending`, then the action refuses with a readable reason and the database refuses the same transition from a pharmacy session.
- Given a signed-in `doctor`, `patient`, `lab`, or `admin`, when the fulfillment action is invoked, then it is refused as unauthorized and no order row changes.
- Given no orders, or a failing order query, when the pharmacy user opens `/pharmacy`, then an explicit empty state or load-error notice appears and a failure is never shown as an empty queue.

## Implementation Notes

- Implemented `src/lib/pharmacy/{guard,schemas,actions}.ts`, replaced the `/pharmacy` placeholder with a server-loaded queue (`src/app/pharmacy/page.tsx`) and `PharmacyQueueWorkspace`, and renamed the nav item to `Fulfillment queue`.
- `advancePharmacyOrderStatusAction` resolves the actor with `requirePharmacyProfile`, validates input with Zod, reads `{id, status}`, rejects unknown/illegal transitions with a status-naming message, then performs one conditional UPDATE (`status` + `updated_by`, `.eq("status", current)`) so a lost race returns `Order status changed concurrently. Refresh and try again.` and the `guard_pharmacy_order_update` trigger remains the final authority.
- Added `tests/pharmacy-fulfillment.test.ts` (24 tests): schema bounds, role isolation for doctor/patient/lab/admin/inactive pharmacy, both happy paths, all illegal/repeated transitions, unknown order, concurrent change, `42501`/`P0001` mapping, page loading of multi-doctor orders across all three statuses, order/profile load failures, non-blocking skipped-row notice, the empty queue, workspace rendering, and `Delivered` propagation to the Doctor and Patient portals.
- Verified `npm test -- tests/pharmacy-fulfillment.test.ts` (24/24), `npm run typecheck`, `npm run lint` (0 errors/warnings), `npm test` (139 passed, 1 live RLS integration test skipped because `SUPABASE_SERVICE_ROLE_KEY` is unset), and `npm run build`.
- Confirmed on the live Supabase project that `trg_guard_pharmacy_order_update`, `trg_pharmacy_orders_updated_at`, and `trg_guard_pharmacy_order_active_appointment_insert` are deployed on `public.pharmacy_orders`. The project currently has zero pharmacy orders and zero active appointments, so the UI/DB manual transition check could not be exercised live.
- Finishing pass: the action schema returns `Select a valid order status.` instead of Zod's raw enum message for a direct invalid-status call, and the suite covers static rendering of the queue (names, items, notes, badges, stamps, both action labels), the empty state, the load-error notice, and `R3` reflection — a delivered order rendering `Delivered` in `DoctorOrdersPanel` and `PatientPortalWorkspace`.
- Review patches: counters render `Queue unavailable` instead of zeros when the load fails, skipped rows surface as a non-blocking notice while valid rows stay visible, the 200-order cap and truncation notice were removed so every order loads once, and the profile query/props were narrowed to `id, full_name, role`.

## Plan Change Log

## Review Triage Log

- Pass 1 (`quick`, 2026-12-03): 0 high, 1 medium, 3 low, 2 false, 2 deferred → 4 patch, 2 defer, 2 false.
- [low][patch] `src/app/pharmacy/pharmacy-queue-workspace.tsx` — status counters rendered `Pending: 0 / Preparing: 0 / Delivered: 0` under `loadError`, so a failed load looked like an empty queue. Verified: counters rendered unconditionally while only the list was gated; counters are now hidden on load failure.
- [medium][patch] `src/app/pharmacy/page.tsx` — one unparseable order or profile row set the global `loadError`, hiding every valid order in a clinic-wide queue. Verified: `skippedRows` escalated straight to `loadError`; skipped rows now surface as a non-blocking notice while valid rows stay visible.
- [low][patch] `src/app/pharmacy/page.tsx` — the 200-order limit silently hid older orders, so a `pending` order past the limit could never be advanced. Verified: single `.limit(200)` query with no paging; the limit and truncation notice were removed so every order loads once.
- [low][patch] `src/app/pharmacy/page.tsx` — the profile query shipped `email`, `phone`, `specialty`, and `status` to the client although only `id`, `full_name`, and `role` are used. Verified against the component's reads; select, validation, and prop type narrowed.
- [defer] `supabase/migrations/0004_review_hardening.sql:404` — a pharmacy session can still rewrite `notes` through PostgREST because `guard_pharmacy_order_update`'s pharmacy branch compares only `items`, identity fields, and `updated_by`. Verified true and pre-existing in `0001`/`0004`; the new action never sends `notes`, and closing the gap needs a migration outside this story — recorded in `deferred-work.md`.
- [defer] `src/app/pharmacy/pharmacy-queue-workspace.tsx:109` — no test exercises the click path (local row replacement, success banner, `router.refresh()`, in-flight disabled state); the suite static-renders the workspace and unit-tests the action. Verified real; client interaction/E2E coverage is `E06` scope by the `E04` review precedent — recorded in `deferred-work.md`.
- [false] `src/lib/pharmacy/actions.ts:54` — mapping every `42501` to the role error was said to hide trigger refusals. Refuted: the action sends only `status` and `updated_by`, and `updated_by` equals `auth.uid()`, so the guard trigger's 42501 branches cannot fire on this path; an RLS denial is exactly the role error.
- [false] Plan Notes test-count mismatch — documentation-only, names no defect or deviation in the code.

## Design Notes

- Set `updated_by` in the same UPDATE: `guard_pharmacy_order_update` rejects a pharmacy write whose `updated_by` ≠ `auth.uid()`, so a separate stamp step would fail.
- The conditional `.eq("status", currentStatus)` turns a lost race into `Order status changed concurrently…` instead of double-applying a transition.
- Illegal and repeated transitions are refused before writing, with `Cannot move a Pending order to Delivered. Orders move Pending → Preparing → Delivered.`
- Update local state from the returned row, then `router.refresh()`; no optimistic guess, matching `E04`.
- Duplicate the two status maps in the pharmacy module instead of importing from `src/app/doctor` — that file must stay untouched, and the duplication is 12 lines.
- One `profiles` query for the combined patient+doctor id set; an unresolved id renders `Unknown patient` / `Unknown doctor` rather than hiding the order.

## Verification

**Commands:**
- `npm test -- tests/pharmacy-fulfillment.test.ts` -- expected: all new tests pass
- `npm run typecheck` -- expected: 0 TypeScript errors
- `npm run lint` -- expected: 0 lint errors or warnings
- `npm test` -- expected: full suite green
- `npm run build` -- expected: production build succeeds

**Manual checks (if no CLI):**
- With seeded orders from two doctors, open `/pharmacy` as pharmacy: counts and rows match, advance one order to `Preparing` then `Delivered`, and confirm `/doctor` and `/patient` show `Delivered` after refresh.
