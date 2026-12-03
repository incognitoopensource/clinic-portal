---
id: 2
type: epic
title: "Admin Slot & Appointment Management"
parent: initiative-clinic-portal
covers:
  - R2
sources:
  - _bmad-output/initiative-clinic-portal/initiative-clinic-portal.md
  - _bmad-output/initiative-clinic-portal/prd.md
companions:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
after:
  - epic-foundation-auth-portals
refined: true
status: done
risk: low
---

# Admin Slot & Appointment Management

## Description

Equips the Clinic Admin with a mobile-friendly dashboard to manage staff roles (`doctor`, `pharmacy`, `lab`, `admin`), create and manage multi-doctor availability slots, and assign, reschedule, or cancel patient appointments.

## Outcome

An Admin manages all doctor schedules, staff role assignments, and reception bookings entirely through `/admin` without touching the database.

## Requirements

- **R1 (parent R2 / OQ-5, AD-1):** Admin staff directory under `/admin` to view users and update/promote user roles (`patient`, `doctor`, `pharmacy`, `lab`, `admin`) via protected Server Action.
- **R2 (parent R2 / OQ-2, AD-5):** Admin slot builder to create individual or interval-generated slots for a selected doctor (`doctor_id`), block/unblock available slots, and delete unbooked slots.
- **R3 (parent R2 / INV-2, AD-3):** Admin appointment console to view all appointments (filterable by doctor, date, status), assign a patient atomically to an available slot (`book_appointment_slot`), reschedule to another open slot, or cancel an appointment (returning slot to `available`).

## Constraints

- **C1 (AD-2, INV-3):** Only `admin` role may access `/admin` mutations; non-admin attempts are rejected server-side and by RLS.
- **C2 (AD-3, INV-2):** Slot assignment and rescheduling must preserve single active appointment per slot atomically.

## Done when

1. Admin promotes a registered user to `doctor` and creates slots for that doctor.
2. Admin assigns a patient to a slot, reschedules or cancels it, and slot availability updates atomically.
3. Non-admin users attempting admin actions receive authorization failure.

## Boundaries

- Does not include Patient self-booking or Rx upload UI (owned by `E03`).
- Does not include Doctor clinical observations or Pharmacy/Lab orders (owned by `E04`–`E05`).

## References

- parent — `_bmad-output/initiative-clinic-portal/initiative-clinic-portal.md`, section Requirements (R2)
- prd — `_bmad-output/initiative-clinic-portal/prd.md`, sections Journeys (UJ-2), Epic map (E02)
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md`, sections AD-1, AD-2, AD-3, AD-5

## Notes

- Decision (2026-12-02): Refined for Sprint 1 execution; sliced into 2 end-to-end stories.
