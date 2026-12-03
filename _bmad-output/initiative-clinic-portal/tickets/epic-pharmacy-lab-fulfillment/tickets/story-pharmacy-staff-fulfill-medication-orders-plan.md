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
review: thorough
review_source: pinned
lenses_ran: [quick, edge-case-hunter, verification-gap]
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
- Added `tests/pharmacy-fulfillment.test.ts` (33 tests): schema bounds, role isolation for doctor/patient/lab/admin/inactive pharmacy, both happy paths, all illegal/repeated transitions, unknown order, concurrent change, `42501`/`P0001` mapping on both the read and the write, page loading of multi-doctor orders across all three statuses, order/profile load failures, non-blocking skipped-row and names notices, truncation at the fetch limit, the unreadable-queue error state, the empty queue, workspace rendering with counted statuses and value-checked stamps, and `Delivered` propagation to the Doctor and Patient portals.
- Verified `npm test -- tests/pharmacy-fulfillment.test.ts` (33/33), `npm run typecheck`, `npm run lint` (0 errors/warnings), `npm test` (205 passed, 1 live RLS integration test skipped because `SUPABASE_SERVICE_ROLE_KEY` is unset), and `npm run build`.
- Confirmed on the live Supabase project that `trg_guard_pharmacy_order_update`, `trg_pharmacy_orders_updated_at`, and `trg_guard_pharmacy_order_active_appointment_insert` are deployed on `public.pharmacy_orders`. The project currently has zero pharmacy orders and zero active appointments, so the UI/DB manual transition check could not be exercised live.
- Finishing pass: the action schema returns `Select a valid order status.` instead of Zod's raw enum message for a direct invalid-status call, and the suite covers static rendering of the queue (names, items, notes, badges, stamps, both action labels), the empty state, the load-error notice, and `R3` reflection — a delivered order rendering `Delivered` in `DoctorOrdersPanel` and `PatientPortalWorkspace`.
- Review patches: counters render `Queue unavailable` instead of zeros when the load fails, skipped rows surface as a non-blocking notice while valid rows stay visible, the profile query/props were narrowed to `id, full_name, role`, and the queue read is bounded to 500 rows with an explicit truncation notice plus an `id` tie-break so silent server-side truncation and unstable ordering cannot hide work.
- Thorough-review patches: an all-unreadable result set now raises a load error instead of rendering as an empty queue; profile-row skips and a failed profile lookup are reported separately (orders stay visible with `Unknown` names); a post-write parse failure revalidates and says the order was updated but unverified; a refused action refreshes the queue so a stale row cannot keep a dead button; the next transition is derived from `PHARMACY_ORDER_TRANSITIONS` instead of a duplicated table; the dead `PortalOverview` export was removed; and tests now pin the UPDATE-error branch, counter values, and rendered timestamps.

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

- Pass 2 (`thorough`: quick, edge-case-hunter, verification-gap, 2026-12-03): 0 high, 6 medium, 7 low, 0 false, 1 deferred, 1 carried → 13 patch, 1 defer, 1 carried.
- [medium][patch] `src/app/pharmacy/page.tsx:42` — the query had no limit, so anything past PostgREST's row cap vanished with no notice and could never be advanced. Verified: no `.limit`, no paging, no count check; now bounded to 500 with a truncation notice and an `id` tie-break.
- [low][patch] `src/app/pharmacy/page.tsx:60` — the `.in("id", profileIds)` list grew with every order, so an unlimited queue could exceed request limits. Verified; the 500-row bound now caps it, so no separate chunking is needed.
- [medium][patch] `src/app/pharmacy/page.tsx:69` — a failed `profiles` read set `loadError` and hid orders that had already parsed, contradicting the design note that unresolved ids render `Unknown`. Verified; orders are kept and a names-unavailable notice is shown.
- [low][patch] `src/app/pharmacy/page.tsx:72` — unparseable profile rows used the same "records are hidden" notice as unparseable orders, although those orders still render with placeholder names. Verified; counters and notices are now separate.
- [medium][patch] `src/lib/pharmacy/actions.ts:163` — when the post-commit row failed schema parsing the user was told the update failed although it had succeeded, and no revalidation ran. Verified; it now revalidates and returns an updated-but-unverified message.
- [medium][patch] `src/app/pharmacy/pharmacy-queue-workspace.tsx:125` — a refused action left the stale row and its dead button on screen with no refresh path. Verified: the failure branch returned before `router.refresh()`; it now refreshes on failure too.
- [medium][patch] `src/app/pharmacy/page.tsx:50` + `src/app/pharmacy/pharmacy-queue-workspace.tsx:224` — a result set where every order row was unreadable rendered as "No medication orders in the queue", violating AC6's failure-is-never-empty rule. Verified: nothing escalated `skippedOrders`; an empty parsed set with skips now sets `loadError`.
- [low][patch] `src/app/pharmacy/pharmacy-queue-workspace.tsx:40` — the UI re-declared the transition table instead of deriving it from `PHARMACY_ORDER_TRANSITIONS`, so a domain change could offer impossible buttons. Verified; the next target is now derived from the domain map, with only labels kept locally.
- [low][patch] `src/app/pharmacy/page.tsx:42` — ordering on `created_at` alone had no deterministic tie-break for equal timestamps. Verified; a secondary `id` order was added.
- [low][patch] `src/components/portal-shell.tsx:120` — `PortalOverview`, its props, and its module type had no consumer once the pharmacy placeholder was replaced. Verified by repo-wide grep; deleted.
- [low][patch] `tests/pharmacy-fulfillment.test.ts:408` — the UPDATE-error branch was never executed: the error test failed on the SELECT, so trigger/transport refusals on the write were untested. Verified: the helper's `updateError` option was unused; new cases assert the `P0001` message, `42501` mapping, and no revalidation.
- [low][patch] `tests/pharmacy-fulfillment.test.ts:670` — status counters were asserted only as words, never values, so zeroed or swapped counters shipped green. Verified; an uneven distribution now pins `Pending: 2` / `Preparing: 0` / `Delivered: 1`.
- [low][patch] `tests/pharmacy-fulfillment.test.ts:729` — the stamp assertions checked only the `Ordered:`/`Updated:` labels and the fixture used equal timestamps, so either field could be swapped. Verified; distinct times are now asserted.
- [low][defer] `src/app/pharmacy/pharmacy-queue-workspace.tsx:113` — a server-action promise that never settles leaves every row disabled until reload; no timeout guards it. Verified real but client-side; interaction hardening is `E06` scope — recorded in `deferred-work.md`.
- [carried][defer] `src/app/pharmacy/pharmacy-queue-workspace.tsx:109` — AC2/AC3 still lack an interaction/E2E test of the click path; same finding as pass 1, still `E06` scope.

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
