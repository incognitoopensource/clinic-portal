---
id: 4
type: epic
title: "Doctor Consultation Workspace"
parent: initiative-clinic-portal
covers:
  - R4
sources:
  - _bmad-output/initiative-clinic-portal/initiative-clinic-portal.md
  - _bmad-output/initiative-clinic-portal/prd.md
companions:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
after:
  - epic-patient-booking-upload
refined: true
status: done
risk: low
---

# Doctor Consultation Workspace

## Description

Provides Doctors with `/doctor` to review today's scheduled appointments, inspect patient medical history and signed-URL prescription attachments, record clinical observations, and create Pharmacy medication orders and Lab test orders.

## Outcome

Doctors handle entire consultations digitally from `/doctor` and dispatch structured orders to Pharmacy and Lab in one workflow.

## Requirements

- **R1 (parent R4 / UJ-3, AD-2, AD-4, AD-5):** Doctor appointment queue & patient clinical context under `/doctor`: list appointments scoped strictly to `doctor_id = auth.uid()` (filterable by date and status), inspect `reason_for_visit` and `medical_history`, and view/download patient-uploaded `appointment_attachments` from private `clinic-files` via short-lived server-generated signed URLs.
- **R2 (parent R4 / UJ-3, AD-2, AD-6):** Consultation lifecycle & clinical observations: transition `scheduled` → `in_progress` → `completed` and save `doctor_observations` on active appointments, enforced by `guard_appointment_update()` and server-side doctor ownership checks.
- **R3 (parent R4 / UJ-3, AD-2, AD-4, AD-6):** Structured Pharmacy & Lab order creation: create `pharmacy_orders` (one or more medication line items: `medicineName`, `dosage`, `frequency`, `duration`, optional `instructions`, plus `notes`) and `lab_orders` (quick-pick common tests or custom `test_name`, plus `clinical_notes`) on active consultations, and view issued order statuses and signed lab report links.

## Constraints

- **C1 (AD-2, AD-5, INV-1, INV-3):** Strict doctor scoping enforced via RLS and server-side checks; a `doctor` may only read/update appointments, attachments, and orders where `doctor_id = auth.uid()`.
- **C2 (AD-6, INV-3):** Appointment status transitions must follow `scheduled` → `in_progress` → `completed` (doctors cannot revert completed/cancelled appointments or edit `reason_for_visit` / `medical_history`).
- **C3 (AD-4, INV-1):** Clinical files (`clinic-files`) are never public; signed URLs are generated server-side only after verifying the appointment belongs to the calling doctor.

## Boundaries

- Does not include Pharmacy dispensing updates or Lab result uploads (owned by `E05`).

## Done when

1. Doctor opens a patient appointment, views uploaded Rx files via signed URL, saves observations, and creates medication and lab test orders.
2. Consultation status advances cleanly and orders appear immediately in `/pharmacy` and `/lab`.

## References

- parent — `_bmad-output/initiative-clinic-portal/initiative-clinic-portal.md`, section Requirements (R4)
- prd — `_bmad-output/initiative-clinic-portal/prd.md`, sections Journeys (UJ-3), Epic map (E04)
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md`, sections AD-2, AD-4, AD-5, AD-6

## Notes

- Decision (2026-12-03): Refined directly from `prd.md` (`UJ-3`, `E04`), `arch-spine.md` (`AD-2`, `AD-4`, `AD-5`, `AD-6`), and live schema/types without `prd-epic`, `ux-epic`, or `arch-epic`; sliced into 2 ordered stories sharing the `/doctor` UI lane.
