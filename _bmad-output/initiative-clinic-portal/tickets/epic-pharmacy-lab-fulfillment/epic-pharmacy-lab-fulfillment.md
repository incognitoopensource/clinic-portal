---
id: 5
type: epic
status: done
title: "Pharmacy & Lab Fulfillment Workflows"
parent: initiative-clinic-portal
covers:
  - R5
sources:
  - _bmad-output/initiative-clinic-portal/initiative-clinic-portal.md
  - _bmad-output/initiative-clinic-portal/prd.md
companions:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
after:
  - epic-doctor-consultation
refined: true
risk: medium
---

# Pharmacy & Lab Fulfillment Workflows

## Description

Implements the Pharmacy portal (`/pharmacy`) to track and mark prescribed medications as `pending` → `preparing` → `delivered`, and the Lab portal (`/lab`) to track blood/liquid test orders (`ordered` → `sample_collected` → `completed`) with text result notes and optional PDF/image report uploads.

## Outcome

Pharmacy and Lab close the post-consultation loop digitally so Doctors and Patients immediately see medicine delivery and lab results.

## Requirements

- **R1 (parent R5; PRD UJ-4; AD-6):** Pharmacy staff see every incoming medication order in one `/pharmacy` queue with the patient's name, doctor's name, structured medicine line items, order notes, status, and timestamps, and can advance an order only `pending` → `preparing` → `delivered`.
- **R2 (parent R5; PRD UJ-5; AD-6):** Lab staff see every incoming test order in one `/lab` queue with the patient's name, doctor's name, test name, clinical notes, status, and timestamps, advance it `ordered` → `sample_collected`, record free-text result notes and attach a PDF/image report to private storage, and advance it to `completed` once result notes or a report file exist.
- **R3 (parent R5; PRD E05 outcome, UJ-4, UJ-5):** Doctor and Patient portals reflect fulfillment: a delivered medication order reads as delivered, and a completed lab order shows its result notes with the report opened through a short-lived signed URL.
- **R4 (OKR-3 Good band):** Every fulfillment transition persists `updated_by` (the acting staff profile) and a fresh `updated_at`, so each order's latest state change is attributable and dated.

## Constraints

- **C1 (INV-1, INV-3, AD-2):** Fulfillment mutations are role-gated server-side and by RLS: only `pharmacy` advances pharmacy order status; only `lab` writes lab status, results, and reports. Patients and admins have no fulfillment write path, and doctors keep only their `E04` order-authoring path with no fulfillment-field writes.
- **C2 (AD-6):** Status changes follow the deterministic chains above; skipped, repeated, or reversed transitions are refused, and medicine line items and test names are immutable to fulfillment roles.
- **C3 (AD-4):** Lab reports live in the private `clinic-files` bucket under `lab-reports/<lab_order_id>/`, are never public, and are opened only through signed URLs issued after role and ownership checks.
- **C4 (INV-5):** No paid service, background worker, or external queue is introduced; fulfillment runs inside the existing Next.js + Supabase free tier.

## Done when

1. **(OKR-1)** A pharmacy user moves a pending order through `preparing` to `delivered` in `/pharmacy`; the Doctor and Patient portals show that order as delivered after refresh.
2. **(OKR-1)** A lab user marks an ordered test `sample_collected`, records result notes, attaches a PDF report, and completes it; the Doctor and Patient portals show the results and open that report through a signed URL.
3. **(OKR-3)** A pharmacy account cannot modify lab orders or medicine line items, a lab account cannot modify pharmacy orders, and skipped or reversed transitions are refused by both the Server Action and the database trigger.
4. **(OKR-3, Good band)** Every transition persists `updated_by` equal to the acting staff profile and a fresh `updated_at`.
5. **(OKR-2)** No new paid dependency or hosting component is added; the epic ships on the existing Vercel + Supabase free-tier setup.

## Boundaries

- Touch point: appointment and slot context (visit date, visit reason) — not displayed in the pharmacy or lab queues; owned by `epic-admin-slot-management` and `epic-patient-booking-upload`. Showing it would require new RLS access for staff roles.
- Local non-goals: no admin order-management screen, no realtime push or polling, no dispensing stock/inventory tracking, no prescription printing or billing.
- Reporting scope: only the order's own fields and the patient/doctor names are shown; clinical history and prior prescription files stay in the Doctor portal.

## References

- parent — `_bmad-output/initiative-clinic-portal/initiative-clinic-portal.md`, section Requirements (R5)
- prd — `_bmad-output/initiative-clinic-portal/prd.md`, sections Journeys (UJ-4, UJ-5), Epic map (E05)
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md`, sections AD-2, AD-4, AD-6

## Notes

- Decision (2026-12-03): Split into two parallel stories — pharmacy fulfillment and lab fulfillment — after `E04`; the two touch separate routes and libs, so no ordering dependency exists between them.
- Decision (2026-12-03): No `arch-epic` run. The `pharmacy_orders`/`lab_orders` tables, status guard triggers, fulfillment RLS policies, and the private `lab-reports/` storage policies already shipped in `E01`, so the epic adds Server Actions and UI. No new tables or columns; the only migration is the lab completion guard trigger.
- Decision (2026-12-03): UX for this epic is declined as a separate companion; `/pharmacy` and `/lab` reuse the portal shell, card, and status-badge patterns shipped in `E01`–`E04`, and the builder must not invent a new visual language.
- Decision (2026-12-03): R3's Doctor and Patient rendering is verification-only — the delivered badge, result notes, and signed report URL already shipped in `E04` (`doctor-orders-panel.tsx`, `patient-portal-workspace.tsx`). Neither E05 story edits those files, which is why the two stories run in parallel.
- Decision (2026-12-03): Queues show order fields plus patient and doctor names, not appointment date or reason — the existing RLS does not let `pharmacy` or `lab` read `appointments`/`slots`, and granting that is out of v1 scope.
- Decision (2026-12-03): No realtime updates. Doctor and Patient portals reflect fulfillment on their next page load or refresh, matching `E03`/`E04`; the `E04` review already deferred realtime.
- Decision (2026-12-03): A lab order may be marked `completed` only after result notes or a report file exists; the rule is enforced by a new guard trigger (one migration, no new tables or columns) as well as by the Lab Server Action, matching the `E04` order-creation trigger pattern. The same trigger freezes result notes and report fields once an order is `completed`, so a completed order is a fixed clinical record.
