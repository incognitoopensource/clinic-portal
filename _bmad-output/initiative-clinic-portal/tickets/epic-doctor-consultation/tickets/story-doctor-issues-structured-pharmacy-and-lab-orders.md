---
id: 2
type: story
title: "Doctor issues structured pharmacy and lab orders"
parent: epic-doctor-consultation
covers: [R3]
after: [1]
refined: true
hitl: false
risk: medium
---

# Doctor issues structured pharmacy and lab orders

## Description

Extends the `/doctor` Consultation Workspace so a signed-in `doctor` can issue structured medication orders (`pharmacy_orders`) and diagnostic test orders (`lab_orders`) during active consultations (`scheduled` or `in_progress`), and view live order statuses and completed lab report signed URLs on each appointment.

## Requirements

1. **Create structured pharmacy medication order** (R3)
   **Given** an authenticated `doctor` on an active (`scheduled` or `in_progress`) appointment assigned to them
   **When** they submit a pharmacy order with one or more medication line items (`medicineName`, `dosage`, `frequency`, `duration`, optional `instructions`) and optional `notes`
   **Then** a `pharmacy_orders` row is created with `status = 'pending'`, `appointment_id`, `patient_id`, and `doctor_id = auth.uid()`
   **And** empty item lists, blank required fields, or orders for another doctor's or `cancelled` appointment are rejected cleanly.

2. **Create lab test order (quick-pick or custom)** (R3)
   **Given** an authenticated `doctor` on an active (`scheduled` or `in_progress`) appointment assigned to them
   **When** they select a common lab test preset or enter a custom `test_name` with optional `clinical_notes` and submit
   **Then** a `lab_orders` row is created with `status = 'ordered'`, `appointment_id`, `patient_id`, and `doctor_id = auth.uid()`
   **And** blank test names or orders for another doctor's or `cancelled` appointment are rejected cleanly.

3. **View issued orders and completed lab reports** (R3)
   **Given** an authenticated `doctor` viewing their appointment in `/doctor`
   **When** linked `pharmacy_orders` or `lab_orders` exist
   **Then** each order is displayed with its current status (`pending`/`preparing`/`delivered` or `ordered`/`sample_collected`/`completed`), items/test details, and `result_notes`
   **And** when a `lab_orders` row has a `report_storage_path`, the doctor can open it via a short-lived server-generated signed URL.

## Boundaries

- Must not allow a `doctor` to create orders for appointments belonging to another `doctor_id`.
- Must not allow a `doctor` to transition `pharmacy_orders` (`preparing`/`delivered`) or `lab_orders` (`sample_collected`/`completed`) statuses (owned by `E05`).
- Must not allow non-`doctor` roles to invoke doctor order creation actions.

## References

- parent — `_bmad-output/initiative-clinic-portal/tickets/epic-doctor-consultation/epic-doctor-consultation.md`
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md` (`AD-2`, `AD-4`, `AD-6`)
