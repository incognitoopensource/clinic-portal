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
refined: false
risk: low
---

# Doctor Consultation Workspace

## Description

Provides Doctors with `/doctor` to review today's scheduled appointments, inspect patient medical history and signed-URL prescription attachments, record clinical observations, and create Pharmacy medication orders and Lab test orders.

## Outcome

Doctors handle entire consultations digitally from `/doctor` and dispatch structured orders to Pharmacy and Lab in one workflow.

## Boundaries

- Does not include Pharmacy dispensing updates or Lab result uploads (owned by `E05`).

## Done when

1. Doctor opens a patient appointment, views uploaded Rx files via signed URL, saves observations, and creates medication and lab test orders.
2. Consultation status advances cleanly and orders appear immediately in `/pharmacy` and `/lab`.

## References

- parent — `_bmad-output/initiative-clinic-portal/initiative-clinic-portal.md`, section Requirements (R4)
- prd — `_bmad-output/initiative-clinic-portal/prd.md`, sections Journeys (UJ-3), Epic map (E04)
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md`, sections AD-2, AD-4, AD-5, AD-6
