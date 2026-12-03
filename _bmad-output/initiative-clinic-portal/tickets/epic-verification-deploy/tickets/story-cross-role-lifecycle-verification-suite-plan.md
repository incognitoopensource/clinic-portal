---
title: 'Cross-role lifecycle verification suite and build-health gate'
type: feature
ticket: '1'
created: '2026-12-03'
status: done
baseline_revision: '6042ca3f82856cfed7916a25b43fea816ebea7dd'
route: full
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: [quick, verification-gap]
review_loop_iteration: 0
context:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Each epic proves its own slice, but nothing proves the slices agree. A visit that books, consults, dispenses, and reports is never asserted as one chain, and no single command tells a deployer the repo is healthy.

**Approach:** Add `tests/e2e-lifecycle.test.ts` — one suite that drives a visit through all five roles with the real schemas, transitions, guards, and rendered components — plus a `npm run verify` script that chains typecheck, lint, tests, and build.

## Boundaries & Constraints

**Always:**
- Use the real `domain.ts` schemas and `canTransition*` helpers, not re-declared copies.
- Call the real action modules with a mocked session/Supabase; assert a refused caller never reaches `.from()`.
- Render the real `DoctorOrdersPanel`, `PatientPortalWorkspace`, `PharmacyQueueWorkspace`, `LabQueueWorkspace`, and the admin appointment view with one shared visit.
- Keep the live RLS suite opt-in: skip cleanly without a service-role key.
- `npm run verify` fails fast; no new dependency.

**Never:**
- Never edit application source, routes, actions, schemas, or migrations in this story.
- Never weaken or delete an existing test to make the chain pass.
- Never add Playwright, a browser runner, or a network call in the default suite.
- Never let a refused role reach Supabase; that is the failure the matrix exists to catch.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Full chain | Slot → booking → consult → orders → delivered/completed | Each row parses with its schema; orders share the appointment ids | — |
| Skipped/reversed stage | `scheduled→completed`, `pending→delivered`, `ordered→completed`, any terminal move | `canTransition*` returns false | — |
| Wrong role | Each of 5 roles + anonymous against each module | Only the owning role proceeds | Module auth error; `.from()` never called |
| Inactive owner | Owning role with `status: 'inactive'` | Refused like a wrong role | Module auth error |
| One visit, five views | Completed visit with orders/results/report | Each view shows its own values; no foreign action controls | — |
| Live suite without creds | No service key | Suite skips | No failure |
| A step fails | Any verify step non-zero | Chain stops, later steps skipped | Non-zero exit |

</frozen-after-approval>

## Code Map

- `src/lib/types/domain.ts` -- `slotSchema`, `appointmentSchema`, `pharmacyOrderSchema`, `labOrderSchema`, `canTransition*`, `APPOINTMENT_TRANSITIONS`, `PHARMACY_ORDER_TRANSITIONS`, `LAB_ORDER_TRANSITIONS`; read only.
- `src/lib/{admin,patient,doctor,pharmacy,lab}/guard.ts` -- auth error strings and guards the matrix asserts.
- `src/lib/{admin,patient,doctor,pharmacy,lab}/actions.ts` -- representative mutating action per module.
- `tests/doctor-consultation.test.ts:398-495` -- `vi.doMock` session/Supabase/`next/cache` pattern.
- `tests/lab-fulfillment.test.ts:1420-1699` -- render harness for the four portal workspaces.
- `src/app/admin/appointments/page.tsx`, `src/components/admin/appointment-manager.tsx` -- admin view of a completed appointment.
- `tests/supabase-rls.integration.test.ts` -- live suite to extend.
- `package.json` -- scripts; add `verify`.

## Tasks & Acceptance

**Execution:**
- [x] `package.json` -- Add `"verify": "npm run typecheck && npm run lint && npm test && npm run build"` -- One pre-deploy gate.
- [x] `tests/e2e-lifecycle.test.ts` -- Add chain assertions (slot → appointment → orders → fulfillment) with schema parsing and shared ids -- Proves `R6`/OKR-1 at the seam.
- [x] `tests/e2e-lifecycle.test.ts` -- Add skipped/reversed transition refusals and the lab completion gate -- Proves the chain cannot be shortcut.
- [x] `tests/e2e-lifecycle.test.ts` -- Add the role matrix across the five action modules (five roles + anonymous + inactive) -- Proves guards are not forgotten.
- [x] `tests/e2e-lifecycle.test.ts` -- Render the one visit in all five portal views -- Proves the visit is the same row everywhere.
- [x] `tests/supabase-rls.integration.test.ts` -- Extend the live suite with order-table isolation and bucket privacy; keep the skip guard -- Closes the `E05` live-test deferral.
- [x] `README.md` -- (story 6.3 owns the file) the verification section names `npm run verify` -- Documents the gate.

**Acceptance Criteria:**
- Given a clean checkout, when `npm run verify` runs, then typecheck, lint, the full suite, and build run in order and the first failure stops the chain.
- Given the demo identities, when the lifecycle suite drives a visit, then the slot, appointment, pharmacy order, and lab order move through their full chains, every row parses with its schema, and the orders carry the appointment's ids.
- Given any skipped or reversed transition, including completion without results, when it is attempted, then the transition helper refuses it.
- Given a signed-in session for each role and an anonymous session, when a representative action from each module is invoked, then only the owning role proceeds, the rest get the module's auth error, and no table is touched.
- Given one completed visit, when all five portal views render, then each shows its role's values and none exposes another role's actions.
- Given no service-role key, when the suite runs, then the live RLS tests skip instead of failing.

## Implementation Notes

- `package.json` gained `verify`: `npm run typecheck && npm run lint && npm test && npm run build`, a plain `&&` chain so the first failure stops it without a new dependency.
- `tests/e2e-lifecycle.test.ts` (9 tests): the full chain (`available` → `booked`, `scheduled` → `in_progress` → `completed`, `pending` → `preparing` → `delivered`, `ordered` → `sample_collected` → `completed`) parses every produced row with its domain schema and asserts both orders carry the appointment's ids; every skipped, reversed, and terminal transition is refused; the role matrix invokes one representative action from each of the five modules under all five roles, anonymous, and an inactive owner, asserting exactly one database call for the owning active role and zero for everyone else; and one completed visit renders in the Doctor, Patient, Pharmacy, Lab, and Admin views without leaking another role's actions.
- Extended `tests/supabase-rls.integration.test.ts` with a second live test: seed a booked slot, appointment, pharmacy order, and lab order; assert the owning patient sees both orders, an unrelated patient sees neither, `clinic-files` is not public, and a foreign upload is refused. It keeps the existing `skipIf` credential guard, so the default suite still skips cleanly.
- Verified: `npm run verify` — typecheck clean, lint clean, 230 tests passed (2 live tests skipped), production build succeeded.
- Verified live (2026-12-03) against project `qpaglrpaalgfcfjqvlwi`: `RUN_LIVE_DB_TESTS=1 npx vitest run tests/supabase-rls.integration.test.ts` → 2 passed. That covers anon profile isolation, signup always landing as `patient`, atomic booking and the second-booking refusal, cancel releasing the slot, patient-scoped order rows, a non-public `clinic-files` bucket, and a refused foreign upload. The booked-slot setup was corrected before this run (migration `0004` refuses a direct `booked` insert).

## Verification

**Commands:**
- `npm run verify` -- expected: typecheck, lint, tests, and build all pass
- `npx vitest run tests/e2e-lifecycle.test.ts` -- expected: all pass

**Manual checks (if no CLI):**
- Delete a guard call from a module temporarily and confirm the matrix fails; restore it.

### Review patches (2026-12-03)

- `tests/supabase-rls.integration.test.ts` inserts the slot as `available` and books it in a second statement (migration 0004 refuses a direct `booked` insert), so the live suite can pass on its first credentialed run.
- The live suite requires `RUN_LIVE_DB_TESTS=1` in addition to the three credentials, so `npm test`/`npm run verify` cannot write to a live project by accident. README documents the opt-in and all three variables (Vitest does not load `.env.local`).
- The role matrix builds a permissive client for the owning role's path and asserts `ok: true`, so a broken owner action fails instead of passing as "not the auth error".
- Wording narrowed to what the suite proves: it parses one visit's rows across the five role surfaces and checks each transition; the README no longer says it walks a visit through the roles, and the transition test says "representative" rather than "every".
- `tests/mobile-and-deploy.test.ts` pins `scripts.verify` to the four-step `&&` chain.

## Code Review

### 2026-12-03

8 `patch`, 1 deferred, 10 rejected (all patches applied).

- [x] [Review][Patch] Live RLS suite runs inside `npm run verify` — `tests/supabase-rls.integration.test.ts:5-9` and `package.json:12`: gating on secret presence turns the pre-deploy gate into real writes on a live clinic project. Options: (a) require `RUN_LIVE_DB_TESTS=1` on top of the credentials; (b) move the live file to its own `test:live` script and exclude it from `npm test`; (c) keep as-is and document the risk. Recommended: (a) — smallest change, keeps one command, and the flag is easy to document. — resolved: (a) require RUN_LIVE_DB_TESTS=1 on top of the credentials.
- [x] [Review][Patch] The lifecycle suite asserts transition tables, not cross-role execution — `tests/e2e-lifecycle.test.ts:159-260` and `README.md:132-136`: the README and epic claim the suite walks one visit through all five roles, but the chain is hand-built fixtures plus `canTransition*`, so a divergence between helpers and actions cannot fail it. Options: (a) drive the real Server Actions in the chain; (b) keep the table-level chain and correct the README/epic wording to "one visit's rows across all five role surfaces". Recommended: (b) — E01–E05 already prove each write path and the epic records chain-level as the deliberate scope. — resolved: (b) keep the table-level chain and correct the README/test wording.
- [x] [Review][Patch] The role matrix never lets the owning role succeed — `tests/e2e-lifecycle.test.ts:306-312` and `:411-418`: the mocked client throws on `from()` and the owner assertion is only "not the auth error". Options: (a) give each module a happy-path stub so the owner asserts `ok: true`; (b) keep the guard-only matrix and rename it to say it proves admission, not function. Recommended: (a) — closes the gap that a broken owner action would pass, if the stubs stay small. — resolved: (a) happy-path stubs so the owner asserts ok: true.
- [x] [Review][Patch] The live RLS test inserts a `booked` slot the trigger refuses [tests/supabase-rls.integration.test.ts:189-199]
- [x] [Review][Patch] README's live-suite prerequisites omit the anon key and env loading [README.md:138-146]
- [x] [Review][Patch] Nothing pins the `npm run verify` chain [package.json:12]
- [x] [Review][Patch] "Refuses every skipped/reversed transition" is a representative sample [tests/e2e-lifecycle.test.ts:268-297]
- [x] [Review][Patch] Portal-render assertions include checks that cannot fail [tests/e2e-lifecycle.test.ts:487-600]
- [x] [Review][Defer] Story 6.1 credits itself with the lab completion gate [story-cross-role-lifecycle-verification-suite.md AC3] — deferred: the fix edits a ticket file; the gate itself is proven by E05 and migration `0008`.

#### Rejected

- `false` — "two active demo doctors" is vacuous: `DEMO_ACCOUNTS` has exactly two doctors, so `readyDoctors.length` is compared with a constant 2; the check fails when either is inactive.
- `false` — `1rem` does not guarantee 16px: no rule sets the root font size, so `1rem` is the browser default 16px.
- `false` — the review-process observation (intent text authored alongside the implementation) describes how the epic was written, not a defect.
- `low` — demo visit on by default with no marker: the epic records this as a deliberate decision and the README discloses what is created.
- `low` — "five demo accounts" vs six users: real wording drift whose only fix is editing intent text.
- `low` — no CI enforcing `npm run verify`: the README presents it as a command, not automation; adding CI is new infrastructure.
- `low` — "every form control" narrowed to non-checkbox/radio/range: those controls do not trigger iOS focus zoom, so the functional reading is right; changing the sentence is an intent edit.
- `low` — manifest tested as a module, not a served route: `npm run build` lists `/manifest.webmanifest` as a static route.
- `low` — README substring matching and the 15-minute claim: human timing is not testable; the substring checks do catch removed sections.
