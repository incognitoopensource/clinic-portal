---
id: 5
type: epic
title: "Pharmacy & Lab Fulfillment Workflows"
parent: initiative-clinic-portal
covers:
  - R5
sources:
  - _bmad-output/initiative-clinic-portal/initiative-clinic-portal.md
  - _bmad-output/initiative-clinic-portal/prd.md
companions:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
after:
  - epic-doctor-consultation
refined: false
risk: low
---

# Pharmacy & Lab Fulfillment Workflows

## Description

Implements the Pharmacy portal (`/pharmacy`) to track and mark prescribed medications as `pending` → `preparing` → `delivered`, and the Lab portal (`/lab`) to track blood/liquid test orders (`ordered` → `sample_collected` → `completed`) with text result notes and optional PDF/image report uploads.

## Outcome

Pharmacy and Lab close the post-consultation loop digitally so Doctors and Patients immediately see medicine delivery and lab results.

## Boundaries

- Does not include billing/payments or pharmacy inventory stock tracking (parked post-v1).

## Done when

1. Pharmacy updates medication order statuses to `delivered` and Patient/Doctor views reflect it.
2. Lab records text results and uploads a PDF/image report stored privately and viewable via signed URL by Patient and Doctor.

## References

- parent — `_bmad-output/initiative-clinic-portal/initiative-clinic-portal.md`, section Requirements (R5)
- prd — `_bmad-output/initiative-clinic-portal/prd.md`, sections Journeys (UJ-4, UJ-5), Epic map (E05)
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md`, sections AD-2, AD-4, AD-6
