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
refined: false
risk: medium
---

# Patient Booking & History / Prescription Upload

## Description

Allows signed-in patients to browse open slots per doctor, book an appointment atomically, attach prior medical history notes, upload prior prescription files (images/PDF) into private Storage, and view appointment status plus post-visit pharmacy/lab updates.

## Outcome

Patients complete appointment booking with medical history and prescription uploads in `/patient` with zero double-bookings and strict data isolation.

## Boundaries

- Does not include Admin slot creation (owned by `E02`) or Doctor consultation writes (owned by `E04`).

## Done when

1. Patient sees available slots by doctor/date, books atomically via `book_appointment_slot`, and uploads prior prescriptions privately.
2. Concurrent booking attempts on the same slot fail cleanly for the second patient.

## References

- parent — `_bmad-output/initiative-clinic-portal/initiative-clinic-portal.md`, section Requirements (R3)
- prd — `_bmad-output/initiative-clinic-portal/prd.md`, sections Journeys (UJ-1), Epic map (E03)
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md`, sections AD-2, AD-3, AD-4, AD-5
