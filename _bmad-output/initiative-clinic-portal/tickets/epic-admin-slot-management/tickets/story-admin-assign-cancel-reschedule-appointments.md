---
id: 2
type: story
title: "Admin assigns patients to slots and manages cancellations"
parent: epic-admin-slot-management
covers:
  - R3
sources:
  - _bmad-output/initiative-clinic-portal/tickets/epic-admin-slot-management/epic-admin-slot-management.md
companions:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
after:
  - 1
refined: true
hitl: false
risk: medium
---

# Admin assigns patients to slots and manages cancellations

## Description

Adds the Appointment Coordination console inside `/admin` enabling an Admin to inspect all appointments filtered by doctor, date, and status, assign a patient to an available slot via the atomic `book_appointment_slot` RPC, and cancel or reschedule appointments safely.

## Requirements

1. **Filterable clinic appointment list** (R3)
   **Given** appointments across multiple doctors in the database
   **When** an `admin` opens `/admin` appointments and filters by doctor, date, or status
   **Then** matching appointments render with patient name, doctor name, slot time, and status.

2. **Atomic patient assignment by Admin** (R3)
   **Given** an `available` slot and a selected `patient`
   **When** the `admin` assigns the patient to that slot (with optional reception note)
   **Then** `book_appointment_slot` creates a `scheduled` appointment and marks the slot `booked` in one transaction
   **And** attempting to assign into an already booked or blocked slot returns a clear validation error.

3. **Cancel and reschedule appointments** (R3)
   **Given** a `scheduled` appointment
   **When** the `admin` cancels it (or reschedules it to another `available` slot)
   **Then** the cancelled appointment status becomes `cancelled` and its original slot returns to `available`.

## Boundaries

- Must use the atomic `book_appointment_slot` RPC (never non-transactional check-then-insert).
- Must not allow cancelling already `completed` consultations from reception without preserving clinical history.

## References

- parent — `_bmad-output/initiative-clinic-portal/tickets/epic-admin-slot-management/epic-admin-slot-management.md`
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md` (`AD-2`, `AD-3`, `AD-5`)
