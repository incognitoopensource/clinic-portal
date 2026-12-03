---
id: 1
type: story
title: "Patient browses doctor slots and books appointments atomically"
parent: epic-patient-booking-upload
covers:
  - R1
  - R3
sources:
  - _bmad-output/initiative-clinic-portal/tickets/epic-patient-booking-upload/epic-patient-booking-upload.md
companions:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
after:
  - 2.2
refined: true
hitl: false
risk: medium
---

# Patient browses doctor slots and books appointments atomically

## Description

Replaces the `/patient` booking placeholder with the Patient Slot Browser and My Appointments views so a signed-in `patient` can filter available future doctor slots by doctor and date, submit reason for visit and medical history to book atomically via `book_appointment_slot`, and view or cancel their own scheduled appointments.

## Requirements

1. **Browse available slots by doctor and date** (R1)
   **Given** an authenticated `patient` on `/patient`
   **When** they filter available future slots by doctor (`doctor_id`) and/or date
   **Then** only `available` future slots matching the filters are displayed with doctor name and time window, and `blocked`, `booked`, or past slots are excluded.

2. **Atomic self-booking with visit reason and medical history** (R1)
   **Given** an authenticated `patient` selecting an `available` future slot
   **When** they enter reason for visit and optional medical history notes and submit
   **Then** `book_appointment_slot` creates a `scheduled` appointment for that patient and marks the slot `booked` in one transaction
   **And** if two patients attempt to book the same slot concurrently, only one succeeds and the second receives a clean conflict error without creating a duplicate appointment.

3. **View own appointments and cancel scheduled bookings** (R3)
   **Given** an authenticated `patient` with existing appointments
   **When** they view their appointment list or cancel one of their own `scheduled` appointments
   **Then** only their own appointments are visible (never another patient's)
   **And** cancelling a `scheduled` appointment updates its status to `cancelled` and returns the associated slot to `available`.

## Boundaries

- Must not allow a `patient` to book or cancel an appointment on behalf of another `patient`.
- Must not allow non-`patient` roles to use patient self-booking actions without authorization failure.
- Prior prescription uploads and pharmacy/lab order displays are handled in Story 2.

## References

- parent — `_bmad-output/initiative-clinic-portal/tickets/epic-patient-booking-upload/epic-patient-booking-upload.md`
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md` (`AD-2`, `AD-3`, `AD-5`)
