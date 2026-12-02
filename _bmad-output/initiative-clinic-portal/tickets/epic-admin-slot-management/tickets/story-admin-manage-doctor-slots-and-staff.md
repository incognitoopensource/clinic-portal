---
id: 1
type: story
title: "Admin manages doctor slots and staff role provisioning"
parent: epic-admin-slot-management
covers:
  - R1
  - R2
sources:
  - _bmad-output/initiative-clinic-portal/tickets/epic-admin-slot-management/epic-admin-slot-management.md
companions:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
after:
  - 1.2
refined: true
hitl: false
risk: low
---

# Admin manages doctor slots and staff role provisioning

## Description

Adds the Staff Role Management and Doctor Slot Management views inside `/admin` so an Admin can promote/assign staff roles (`doctor`, `pharmacy`, `lab`, `admin`, `patient`) and create single or interval-based availability slots per doctor, plus block/unblock or delete unbooked slots.

## Requirements

1. **Staff role provisioning by Admin** (R1)
   **Given** an authenticated `admin` on `/admin`
   **When** they change a user's role (e.g., `patient` → `doctor`, `pharmacy`, or `lab`)
   **Then** `profiles.role` updates in Supabase and the user is routed to the new role portal on next navigation
   **And** non-admin callers invoking the role-update Server Action fail with an authorization error.

2. **Create single or interval slots for a selected doctor** (R2)
   **Given** an authenticated `admin` selecting a `doctor_id`, date, start/end times, and slot duration (e.g., 15 or 30 minutes)
   **When** they submit slot generation
   **Then** non-overlapping `available` slots are created in `slots` for that doctor and shown in the schedule table.

3. **Block, unblock, or delete unbooked slots** (R2)
   **Given** an existing `available` or `blocked` slot
   **When** the admin toggles block/unblock or deletes an unbooked slot
   **Then** the slot updates or deletes cleanly, while already `booked` slots cannot be deleted without cancelling the appointment first.

## Boundaries

- Must not allow creating slots for users whose role is not `doctor`.
- Must not allow non-admin roles to mutate staff roles or other doctors' slots.

## References

- parent — `_bmad-output/initiative-clinic-portal/tickets/epic-admin-slot-management/epic-admin-slot-management.md`
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md` (`AD-1`, `AD-2`, `AD-5`)
