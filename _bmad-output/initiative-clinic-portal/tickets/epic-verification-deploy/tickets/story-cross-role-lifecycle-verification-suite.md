---
id: 1
type: story
title: "Cross-role lifecycle verification suite and build-health gate"
parent: epic-verification-deploy
covers: [R6]
after: ['5.2']
refined: true
hitl: false
risk: low
---

# Cross-role lifecycle verification suite and build-health gate

## Description

Gives the initiative one place to prove the whole clinic works: a single suite walks one appointment through all five roles, and `npm run verify` runs typecheck, lint, the test suite, and a production build in order.

`E01`–`E05` each proved their own slice. Nothing yet proves the slices fit together: that a slot created by Admin becomes a booking a Doctor can consult, that the Doctor's orders are the same rows Pharmacy and Lab fulfill, and that the fulfilled rows are what Patient and Doctor read back. This story adds that chain-level proof plus the one command a deploy check can call.

## Requirements

1. **One verification command** (R6)
   **Given** a clean checkout with dependencies installed
   **When** a developer runs `npm run verify`
   **Then** typecheck, lint, the full Vitest suite, and a production build run in that order
   **And** the first failing step stops the command with a non-zero exit and the later steps do not run
   **And** `README.md` names it as the pre-deploy gate

2. **One visit, five roles** (R6, OKR-1)
   **Given** the demo slot, patient, doctor, pharmacy, and lab identities
   **When** the lifecycle suite drives a visit from booking to fulfillment
   **Then** the slot is `available` → `booked`, the appointment is `scheduled` → `in_progress` → `completed`, the pharmacy order is `pending` → `preparing` → `delivered`, and the lab order is `ordered` → `sample_collected` → `completed`
   **And** every row produced at each stage parses with its domain schema (`slotSchema`, `appointmentSchema`, `pharmacyOrderSchema`, `labOrderSchema`)
   **And** every order row carries the same `appointment_id`, `patient_id`, and `doctor_id` as the appointment it came from

3. **Skipped stages are refused** (R6, OKR-3)
   **Given** the same visit at each stage
   **When** a stage is skipped or reversed (`scheduled` → `completed`, `pending` → `delivered`, `ordered` → `completed`, or any move out of a terminal state)
   **Then** `canTransition*` refuses it and the stored row would be unchanged
   **And** a lab order cannot reach `completed` without result notes or a report, and a delivery cannot be undone

4. **Role boundaries hold at the module level** (R6, OKR-3)
   **Given** a signed-in session for each of the five roles, plus an anonymous session
   **When** a representative mutating action from each of the five action modules is invoked
   **Then** only the owning role proceeds and the other five callers receive that module's auth error
   **And** no Supabase table is touched for a refused caller
   **And** inactive users of the owning role are refused the same way

5. **The same visit is visible in every portal** (R6, OKR-1)
   **Given** one completed visit with a delivered pharmacy order and a completed lab order that has notes and a report
   **When** the Doctor, Patient, Pharmacy, Lab, and Admin views render that visit
   **Then** each shows the values its role needs — Doctor and Patient see the orders, results, and report names; Pharmacy sees `Delivered`; Lab sees `Completed` with the notes and locked report; Admin sees the appointment in its completed state
   **And** no view shows a role's private action controls to another role

6. **Live RLS coverage reaches orders and private storage** (R6, OKR-3)
   **Given** a project configured with `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`
   **When** the optional live suite runs
   **Then** it still proves patient signup and atomic booking, and additionally proves an unrelated patient cannot read another patient's pharmacy or lab order rows and that the `clinic-files` bucket is not public
   **And** without those credentials it skips cleanly instead of failing

## Boundaries

- Must not change: any application behaviour, route, Server Action, schema, or migration. This story adds tests, a script, and documentation only.
- Must not weaken: the existing per-epic suites; the lifecycle suite asserts the chain without loosening any assertion it does not own.
- Not in this story: browser automation (no Playwright), load testing, visual regression, or applying migrations to a live database.
- The live suite stays opt-in and skipped by default, because CI has no service-role key.

## References

- parent — `_bmad-output/initiative-clinic-portal/tickets/epic-verification-deploy/epic-verification-deploy.md`, section Requirements (R6)
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md` (AD-1, AD-2, AD-3, AD-4, AD-6; structural seed and operations)
- prd — `_bmad-output/initiative-clinic-portal/prd.md`, section OKRs (OKR-1, OKR-3)

## Notes

- Decision (2026-12-03): Verification is chain-level assertions over the real domain schemas, transitions, guards, and rendered components rather than a second mock of every action. The per-epic suites already prove each action's write path; this suite proves they agree with each other.
- Decision (2026-12-03): The role matrix calls one representative action per module and asserts the database is never reached. It exists to catch a module that forgets its guard, not to duplicate the per-action role tests.
- Decision (2026-12-03): `npm run verify` is a plain npm script chain (`&&`), not a custom runner, so it needs no new dependency and fails fast on the first bad step.
