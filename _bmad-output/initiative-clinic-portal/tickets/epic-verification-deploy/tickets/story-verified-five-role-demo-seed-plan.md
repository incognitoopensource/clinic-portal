---
title: 'Verified five-role demo seed with a bookable visit'
type: feature
ticket: '2'
created: '2026-12-03'
status: done
baseline_revision: '6042ca3f82856cfed7916a25b43fea816ebea7dd'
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

**Problem:** The seed stops at accounts and empty slots, so a reviewer must hand-build a visit before Doctor, Pharmacy, or Lab has anything to do, and nothing tells a deployer whether a project is actually ready.

**Approach:** Extend `supabase/seed.ts` with an idempotent demo visit — one booked slot, one `scheduled` appointment with history, one `pending` pharmacy order, one `ordered` lab test — plus `npm run seed:check` that verifies accounts, roles, future slots, the visit, and bucket privacy with a failing exit code.

## Boundaries & Constraints

**Always:**
- Reuse the existing `.env.local` loader, `createAdminClient`, demo account list, password behaviour, and slot window builder.
- Key idempotency on the demo patient plus a fixed visit reason; never on slot time, which changes daily.
- Leave an existing visit untouched, including after Pharmacy or Lab advanced its orders.
- Keep pure builders exported and unit-tested; keep network work inside `main()`.
- Read with the service-role client in the check so RLS cannot hide a gap.
- Exit `1` with one actionable message on any configuration or query failure.

**Never:**
- Never reset, delete, or roll back clinical rows.
- Never add storage uploads, attachments, a second patient, or a reset command.
- Never seed a completed visit or a delivered order; the point is open work in each queue.
- Never import the seed from portal code or expose the service key to the client.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Fresh seed | Empty project | 6 accounts, slots per doctor, demo visit with 3 rows | Query failure → exit 1 naming it |
| Re-seed | Seeded, orders still pending | Accounts reused; no new slots or visit rows; report says already present | — |
| Re-seed after progress | Demo order delivered, lab completed | Existing rows untouched; no reset | — |
| Opt out | `--no-demo-visit` | Accounts + slots only; log says skipped | — |
| No available slot to book | All doctor slots booked/blocked | Create one extra visit slot, then use it | Never book a second appointment onto a booked slot |
| Check, all good | Seeded project | One line per check; exit 0 | — |
| Check, gaps | Missing role, no future slot, missing order, public bucket | Exit 1; each gap named | — |
| Bad credentials | Missing/placeholder key | Exit 1 with the variable name | — |

</frozen-after-approval>

## Code Map

- `supabase/seed.ts` -- `.env.local` loader, `DEMO_ACCOUNTS`, `buildSampleSlotWindows`, `main()`.
- `src/lib/supabase/admin.ts` -- `createAdminClient` (service role, server-only).
- `src/lib/types/domain.ts` -- `medicationLineItemSchema`, statuses; the seeded items must satisfy it.
- `supabase/migrations/0001_init.sql:12-110` -- profiles/slots/appointments/orders columns and checks.
- `tests/domain-and-migration.test.ts:354-395` -- existing seed helper tests to extend.
- `package.json` -- add `seed:check`.
- `README.md` -- (story 6.3 owns the file) document both commands and demo logins.

## Tasks & Acceptance

**Execution:**
- [x] `supabase/seed.ts` -- Export `DEMO_VISIT` constants (reason, history, test name, clinical notes, medication items) and a pure `buildDemoVisitPlan({ slotStartsAt, ... })` returning the appointment, slot update, pharmacy order, and lab order drafts with shared ids -- Plan is unit-testable and timestamp-correct.
- [x] `supabase/seed.ts` -- Add `seedDemoVisit()`: find an existing demo appointment by patient + reason; if absent, pick a future available slot for the first doctor (creating one if none), mark it booked, insert the appointment, then the pharmacy and lab orders; log created/reused/skipped -- Idempotent walkable visit.
- [x] `supabase/seed.ts` -- Parse `--no-demo-visit` from argv; keep the default on; print an accurate summary -- Explicit opt-out and honest logging.
- [x] `supabase/seed.ts` -- Add `checkReadiness()` behind `--check`: verify each demo account (exists, active, role), two doctors with a future available slot, the demo appointment + both orders, and `clinic-files` private; print per-check lines and exit 0/1 -- Readiness proof.
- [x] `supabase/seed.ts` -- Fail with a single actionable message on config/query errors, and report a partially written visit as an error -- Honest failures.
- [x] `package.json` -- Add `"seed:check": "tsx --conditions=react-server supabase/seed.ts --check"` -- One command.
- [x] `tests/domain-and-migration.test.ts` -- Cover the visit plan builders (ids, timestamps, item shape, statuses, no mutation of inputs) and the argv parser -- Pure logic is proven.

**Acceptance Criteria:**
- Given a fresh project, when the seed runs, then six accounts, future slots, and one demo visit (booked slot, scheduled appointment with history, pending pharmacy order, ordered lab test) exist and share ids.
- Given a seeded project, when the seed runs again, then no duplicate appointments, orders, or slots appear and progressed rows are untouched.
- Given `--no-demo-visit`, when the seed runs, then accounts and slots are provisioned and no appointment or order is written.
- Given a seeded project, when `npm run seed:check` runs, then every check prints and the exit code is 0; with any gap it is 1 and the gap is named.
- Given missing credentials, when either command runs, then it exits 1 with one actionable message.

## Implementation Notes

- `supabase/seed.ts` now exports `DEMO_VISIT`, `buildDemoAppointment`, `buildDemoPharmacyOrder`, `buildDemoLabOrder`, `buildDemoVisitSlot`, `parseSeedArgs`, and `summarizeReadiness`, all pure and unit-tested.
- `npm run seed` keeps the idempotent account/slot provisioning and adds `seedDemoVisit`: it looks up the demo appointment by the demo patient plus the fixed visit reason, reuses it untouched when present (repairing only a missing order row), otherwise takes the earliest future `available` slot, inserts the `scheduled` appointment, books the slot with a conditional update (deleting the appointment if the slot was taken), then inserts one `pending` pharmacy order and one `ordered` lab test. If no slot is open it inserts a dedicated future window and retries up to 8 offsets with `23505` conflict handling.
- `--no-demo-visit` skips only the visit; `--check` collects readiness checks (each demo account's role/status, two active doctors, a future open slot per doctor, the demo appointment and both orders, and a private `clinic-files` bucket), prints `ok`/`FAIL` lines, and exits `1` on any gap. `npm run seed:check` wires it up.
- `tests/domain-and-migration.test.ts` gained six tests: appointment/order plan shapes and shared ids, medication items satisfying `medicationLineItemSchema`, no shared array mutation between builds, distinct future demo-slot offsets, flag parsing (demo visit on by default), the readiness summary format, and the five-role account set.
- Verified: `npx vitest run tests/domain-and-migration.test.ts` (24 passed) and `npm run verify` (230 passed, build green).
- Verified live (2026-12-03) against project `qpaglrpaalgfcfjqvlwi`: `npm run seed:check` first reported the demo visit missing, `npm run seed` created it (booked through `book_appointment_slot`), and `seed:check` then passed every line including `demo visit is not cancelled`, `slot is booked`, `slot is in the future`, order items, and a private bucket. A second `npm run seed` logged "Demo visit already present; left untouched", and a row count afterwards showed exactly 1 demo appointment, 1 pharmacy order, and 1 lab order — live evidence for the idempotency promise.
- Known residual risk: a failure between the appointment insert and the order inserts leaves the appointment in place. Re-running the seed repairs the missing orders; `seed:check` reports the gap until it does. The seed never deletes clinical rows.

## Verification

**Commands:**
- `npx vitest run tests/domain-and-migration.test.ts` -- expected: all pass
- `npm run seed:check` -- expected: exit 1 without credentials, with a clear message (documented as the no-project path)
- `npm run verify` -- expected: all pass

**Manual checks (if no CLI):**
- On a free project: seed twice, then confirm one appointment, one pharmacy order, one lab order, and `seed:check` exit 0.

## Plan Change Log

## Review Triage Log

## Design Notes

- The demo visit is one transaction-shaped sequence with no rollback; a failure between rows is left visible and reported so the next run can complete it (appointment reuse), rather than deleted.
- Slot choice prefers a future `available` slot for the first doctor; if none exists it inserts one extra window through the existing builder, so the seed never books over a booked slot.

### Review patches (2026-12-03)

- `seedDemoVisit` books through `book_appointment_slot` (service role, with `p_patient_id`), removing the insert/flip/compensating-delete window and restoring AD-3 for the seed.
- A re-run reads the appointment status first: `completed`/`cancelled` visits are left untouched with a warning instead of tripping `guard_order_active_appointment_insert`; new orders reuse the appointment's `doctor_id`.
- The fallback demo window moved to 11:00 UTC, and the retry treats `23P01` (overlap) like `23505`, so an occupied window moves to the next offset.
- `parseSeedArgs` rejects unknown flags with a usage message; a typo can no longer silently seed the demo visit.
- `seed:check` inspects the appointment status, a booked future slot, and order content (items, test name) rather than row counts.
- `seedDemoVisit`, `ensureDemoOrders`, and `collectReadinessChecks` are exported and covered by stub-client tests: reuse, single-order repair, progressed-visit no-op, RPC booking, ready project, public bucket, no slot, missing order, cancelled visit, inactive doctor.
- The concurrent-run caveat is documented in code and README (no unique index behind the patient-plus-reason key).

## Code Review

### 2026-12-03

9 `patch`, 1 deferred (all patches applied).

- [x] [Review][Patch] Demo-visit idempotency has no database constraint — `supabase/seed.ts:453-465` and `0001_init.sql:141-170`: read-then-insert keyed on patient + reason with no unique index, so concurrent seeds duplicate appointments and order rows. Options: (a) add migration `0009` with `unique (appointment_id)` on `pharmacy_orders` and `lab_orders` if one order per visit is the domain rule; (b) leave the schema and make the seed tolerate duplicates; (c) keep read-then-insert and document the concurrent-run caveat. Recommended: (a) only after confirming the doctor UI issues at most one order of each kind per visit; otherwise (c). — resolved: (c) document the concurrent-run caveat.
- [x] [Review][Patch] The seed books directly instead of `book_appointment_slot`, breaking AD-3 atomicity [supabase/seed.ts:483-520]
- [x] [Review][Patch] The repair path fails on a progressed appointment and writes into it [supabase/seed.ts:467-474]
- [x] [Review][Patch] `seed:check` proves row existence, not readiness [supabase/seed.ts:614-658]
- [x] [Review][Patch] Readiness-condition logic has no automated coverage [supabase/seed.ts:531-676]
- [x] [Review][Patch] Re-seed idempotency is never executed by a test [supabase/seed.ts:392-529]
- [x] [Review][Patch] The demo-slot fallback can collide and its retry ignores the overlap error [supabase/seed.ts:376-383]
- [x] [Review][Patch] Unknown seed flags are silently ignored [supabase/seed.ts:203-207]
- [x] [Review][Patch] Reuse path rebuilds orders from the seed's doctor, not the appointment's [supabase/seed.ts:522-526]
- [x] [Review][Defer] Story 6.2's plan records a `buildDemoVisitPlan` that does not exist [story-verified-five-role-demo-seed-plan.md:71] — deferred: the fix edits a plan file in the ticket tree; record as a doc correction in the next planning pass.
