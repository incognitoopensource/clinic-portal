---
id: 2
type: story
title: "Verified five-role demo seed with a bookable visit"
parent: epic-verification-deploy
covers: [R6]
after: ['5.2']
refined: true
hitl: false
risk: medium
---

# Verified five-role demo seed with a bookable visit

## Description

Makes `npm run seed` produce a clinic a reviewer can walk into: five active demo accounts, future slots for both doctors, and one ready-to-work visit — a booked appointment with history, a pending pharmacy order, and an ordered lab test. Adds `npm run seed:check` to prove a project is actually ready and to name exactly what is missing.

Today the seed creates accounts and three slots per doctor. A reviewer still lands in an empty Doctor, Pharmacy, and Lab queue and has to hand-build a visit before any workflow can be seen. This story seeds that visit and verifies the result.

## Requirements

1. **Accounts and slots stay idempotent** (R6)
   **Given** a project that was already seeded
   **When** `npm run seed` runs again
   **Then** existing auth users are reused, profiles are upserted, and no duplicate slot rows are created
   **And** the run prints how many accounts were created or reused and how many slots were inserted

2. **One ready-to-work demo visit** (R6, OKR-1)
   **Given** the demo patient, the first demo doctor, and the admin account
   **When** the seed runs with the demo visit enabled
   **Then** one future slot for that doctor is marked `booked` and an appointment for the demo patient references it with status `scheduled`, a visit reason, and a medical history
   **And** one pharmacy order for that appointment is `pending` with at least one structured medication line item
   **And** one lab order for that appointment is `ordered` with a test name and clinical notes
   **And** all three rows share the appointment, patient, and doctor ids

3. **Re-runs never duplicate the visit** (R6)
   **Given** a demo visit that already exists
   **When** the seed runs again, including after Pharmacy or Lab advanced the orders
   **Then** no second appointment, pharmacy order, or lab order is created
   **And** the existing rows are left exactly as they are, so progressed work is not reset
   **And** the run reports that the demo visit was already present

4. **Opting out is explicit** (R6)
   **Given** a project where fake clinical rows are not wanted
   **When** the seed runs with the demo visit disabled
   **Then** accounts and slots are still provisioned and no appointment or order is written
   **And** the run says the demo visit was skipped on request

5. **Readiness is checkable** (R6)
   **Given** a seeded project
   **When** a developer runs `npm run seed:check`
   **Then** it verifies every demo account exists, is active, and holds its intended role; that both doctors have at least one future `available` slot; that the demo appointment, its pharmacy order, and its lab order exist
   **And** it verifies the `clinic-files` Storage bucket exists and is private
   **And** it prints one line per check and exits `0` only when every check passes, otherwise exits `1`, naming each gap

6. **Failures are readable** (R6)
   **Given** missing or invalid Supabase credentials, or a query that fails mid-seed
   **When** `npm run seed` or `npm run seed:check` runs
   **Then** it exits `1` with a single actionable message naming the variable or query that failed
   **And** a partially written demo visit is reported honestly rather than logged as success

## Boundaries

- Must not change: the demo account emails, the `SEED_DEMO_PASSWORD` behaviour, the slot window shape, the schema, the migrations, or any portal code.
- Must not add: a reset/teardown command, a second demo patient, storage uploads for demo attachments, or paid dependencies.
- Not in this story: seeding appointments for the second doctor, seeding completed visits, or generating report files. The seeded visit deliberately starts at `scheduled`, `pending`, and `ordered` so each staff portal has work to do.
- The seed stays a demo tool. It runs with the service-role key and is never imported by portal code.

## References

- parent — `_bmad-output/initiative-clinic-portal/tickets/epic-verification-deploy/epic-verification-deploy.md`, section Requirements (R6)
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md` (structural seed and operations; operational caveat)
- prd — `_bmad-output/initiative-clinic-portal/prd.md`, sections Scope and non-goals (OQ-5), Epic map (E06)

## Notes

- Decision (2026-12-03): The demo visit is created by default because `npm run seed` is already an explicitly demo-only script and the epic's outcome is a walkable prototype; `--no-demo-visit` exists for anyone who wants only accounts and slots.
- Decision (2026-12-03): Idempotency keys on a fixed demo visit reason plus the demo patient's id, not on slot time, because slots are regenerated per day. A visit that exists is reused and never rewritten, so a delivered order or completed test survives a re-seed.
- Decision (2026-12-03): `seed:check` verifies rather than repairs. Repairing would need destructive decisions (which slot to unbook, which order to reset) that a seed tool must not make silently.
- Decision (2026-12-03): The check reads with the service-role client, because RLS would hide exactly the rows a readiness report must see.
