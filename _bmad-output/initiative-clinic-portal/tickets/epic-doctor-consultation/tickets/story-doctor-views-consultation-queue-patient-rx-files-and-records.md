---
id: 1
type: story
title: "Doctor views consultation queue, patient Rx files, and records observations"
parent: epic-doctor-consultation
covers: [R1, R2]
after: ['3.2']
refined: true
hitl: false
risk: medium
---

# Doctor views consultation queue, patient Rx files, and records observations

## Description

Replaces the `/doctor` placeholder with the Doctor Consultation Workspace so a signed-in `doctor` can browse appointments scoped strictly to their own `doctor_id`, review patient reason for visit and medical history, open patient-uploaded prior prescription files (`appointment_attachments`) via short-lived signed URLs, advance consultation status (`scheduled` → `in_progress` → `completed`), and save `doctor_observations`.

## Requirements

1. **Doctor-scoped appointment queue & filtering** (R1)
   **Given** an authenticated `doctor` on `/doctor`
   **When** they load `/doctor` or filter by date and/or status (`scheduled`, `in_progress`, `completed`, `cancelled`)
   **Then** only appointments where `doctor_id = auth.uid()` are displayed with patient name, slot window, status, reason for visit, and medical history
   **And** appointments belonging to other doctors are never exposed.

2. **Private prior prescription viewing via signed URLs** (R1)
   **Given** an authenticated `doctor` viewing one of their own appointments that has `appointment_attachments`
   **When** they request to view or download an attached prescription file
   **Then** the server verifies `doctor_id = auth.uid()` on the appointment and generates a short-lived signed URL from the private `clinic-files` bucket
   **And** requests for attachments belonging to another doctor's appointment are rejected cleanly.

3. **Consultation status transitions & clinical observations** (R2)
   **Given** an authenticated `doctor` viewing one of their own appointments
   **When** they start a `scheduled` consultation (`scheduled` → `in_progress`), save/update `doctor_observations` on a `scheduled` or `in_progress` consultation, or complete an `in_progress` consultation (`in_progress` → `completed`)
   **Then** the server updates the appointment via `guard_appointment_update()` and refreshes `/doctor`
   **And** invalid transitions (such as `completed` → `in_progress`, `cancelled` → `in_progress`, or editing another doctor's appointment) are rejected cleanly.

## Boundaries

- Must not allow a `doctor` to read or mutate appointments or attachments belonging to another `doctor_id`.
- Must not allow non-`doctor` roles to invoke doctor consultation actions.
- Must not allow doctors to modify `reason_for_visit`, `medical_history`, `slot_id`, or `patient_id`.
- Structured `pharmacy_orders` and `lab_orders` creation and display are handled in Story 2.

## References

- parent — `_bmad-output/initiative-clinic-portal/tickets/epic-doctor-consultation/epic-doctor-consultation.md`
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md` (`AD-2`, `AD-4`, `AD-5`, `AD-6`)
