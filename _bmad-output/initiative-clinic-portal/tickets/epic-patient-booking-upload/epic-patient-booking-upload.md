---
id: 3
type: epic
title: "Patient Booking & History / Prescription Upload"
parent: initiative-clinic-portal
covers:
  - R3
sources:
  - _bmad-output/initiative-clinic-portal/initiative-clinic-portal.md
  - _bmad-output/initiative-clinic-portal/prd.md
companions:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
after:
  - epic-foundation-auth-portals
  - epic-admin-slot-management
refined: true
status: done
risk: medium
---

# Patient Booking & History / Prescription Upload

## Description

Allows signed-in patients to browse open slots per doctor, book an appointment atomically, attach prior medical history notes, upload prior prescription files (images/PDF) into private Storage, and view appointment status plus post-visit pharmacy/lab updates.

## Outcome

Patients complete appointment booking with medical history and prescription uploads in `/patient` with zero double-bookings and strict data isolation.

## Requirements

- **R1 (parent R3 / UJ-1, AD-3, AD-5):** Patient slot browser & atomic self-booking under `/patient`: filter available future slots by doctor (`doctor_id`) and date, enter reason for visit and medical history notes, and book atomically via `book_appointment_slot` (rejecting concurrent, occupied, or past slots cleanly).
- **R2 (parent R3 / UJ-1, AD-2, AD-4):** Prior prescription file upload & private attachment access: patient uploads prior prescription files (images/PDF) into the private `clinic-files` Storage bucket (`prescriptions/{appointment_id}/...`) linked via `appointment_attachments`, and views/downloads their own attachments via short-lived server-generated signed URLs.
- **R3 (parent R3 / UJ-1, AD-2, AD-4):** Patient appointment & post-visit visibility: patient views their upcoming and past appointments (doctor, slot time, status, history), cancels their own `scheduled` appointment (returning the slot to `available`), and sees linked `pharmacy_orders` statuses and `lab_orders` statuses, notes, and signed report links.

## Constraints

- **C1 (AD-2, INV-1):** Strict patient data isolation enforced via RLS and server-side checks; a `patient` may only read/write their own appointments, attachments, and order/report links.
- **C2 (AD-3, INV-2):** Slot booking and cancellation must preserve atomic single active appointment per slot at the PostgreSQL level.
- **C3 (AD-4, INV-1):** Clinical files (`clinic-files`) are never public; access is strictly via short-lived signed URLs after server-side ownership verification.

## Boundaries

- Does not include Admin slot creation (owned by `E02`) or Doctor consultation writes (owned by `E04`).

## Done when

1. Patient sees available slots by doctor/date, books atomically via `book_appointment_slot`, and uploads prior prescriptions privately.
2. Concurrent booking attempts on the same slot fail cleanly for the second patient.
3. Patient views their appointments, cancels a scheduled appointment cleanly, and sees linked pharmacy/lab order updates and signed report links.

## References

- parent — `_bmad-output/initiative-clinic-portal/initiative-clinic-portal.md`, section Requirements (R3)
- prd — `_bmad-output/initiative-clinic-portal/prd.md`, sections Journeys (UJ-1), Epic map (E03)
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md`, sections AD-2, AD-3, AD-4, AD-5

## Notes

- Decision (2026-12-03): Refined directly from `prd.md` (`UJ-1`, `E03`) and `arch-spine.md` (`AD-2`, `AD-3`, `AD-4`, `AD-5`) without `prd-epic` or `ux-epic`; sliced into 2 ordered stories sharing the `/patient` UI lane.
