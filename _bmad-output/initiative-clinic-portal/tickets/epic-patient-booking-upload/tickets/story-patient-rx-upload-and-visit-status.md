---
id: 2
type: story
title: "Patient uploads prior prescriptions and views order/lab updates"
parent: epic-patient-booking-upload
covers:
  - R2
  - R3
sources:
  - _bmad-output/initiative-clinic-portal/tickets/epic-patient-booking-upload/epic-patient-booking-upload.md
companions:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
after:
  - 1
refined: true
hitl: false
risk: medium
---

# Patient uploads prior prescriptions and views order/lab updates

## Description

Adds prior prescription file upload (images/PDF) to private `clinic-files` Storage, server-generated short-lived signed URL viewing for `appointment_attachments`, and post-visit `pharmacy_orders` and `lab_orders` status/result/report visibility on the patient's appointments in `/patient`.

## Requirements

1. **Upload prior prescription files to private storage** (R2)
   **Given** an authenticated `patient` with an active (`scheduled` or `in_progress`) appointment
   **When** they upload a valid prior prescription file (image or PDF within allowed size/type limits)
   **Then** the file is stored in the private `clinic-files` bucket under `prescriptions/{appointment_id}/...` and recorded in `appointment_attachments`
   **And** unsupported file types, oversized files, or uploads to another patient's appointment are rejected.

2. **Private signed-URL access for own attachments** (R2)
   **Given** an authenticated `patient` viewing their own appointment attachments
   **When** they open or download a prior prescription file
   **Then** the server verifies ownership and issues a short-lived signed URL (never a public URL)
   **And** another `patient` requesting a signed URL or Storage object for that appointment is denied.

3. **View linked pharmacy and lab order updates** (R3)
   **Given** an authenticated `patient` whose appointment has linked `pharmacy_orders` or `lab_orders`
   **When** they view their appointment details in `/patient`
   **Then** they see each pharmacy order's status (`pending`, `preparing`, `delivered`) and items
   **And** they see each lab order's test name, status (`ordered`, `sample_collected`, `completed`), result notes, and a short-lived signed URL link to any uploaded lab report file.

## Boundaries

- Must not expose public bucket URLs for `clinic-files` objects.
- Must not allow patients to create or mutate `pharmacy_orders` or `lab_orders`.

## References

- parent — `_bmad-output/initiative-clinic-portal/tickets/epic-patient-booking-upload/epic-patient-booking-upload.md`
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md` (`AD-2`, `AD-4`)
