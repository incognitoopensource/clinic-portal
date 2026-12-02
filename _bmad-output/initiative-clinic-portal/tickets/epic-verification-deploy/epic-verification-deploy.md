---
id: 6
type: epic
title: "Verification, Seed Tooling & Free-Tier Deployment"
parent: initiative-clinic-portal
covers:
  - R6
sources:
  - _bmad-output/initiative-clinic-portal/initiative-clinic-portal.md
  - _bmad-output/initiative-clinic-portal/prd.md
companions:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
after:
  - epic-pharmacy-lab-fulfillment
refined: false
risk: low
---

# Verification, Seed Tooling & Free-Tier Deployment

## Description

Delivers end-to-end verification tests covering the 5-role clinic visit lifecycle, mobile UX polish, verified demo seed tooling, and step-by-step free-tier deployment guides for Vercel + Supabase (`$0/mo`).

## Outcome

The clinic prototype runs reliably across desktop and mobile browsers, passes automated verification, and deploys cleanly on Vercel + Supabase Free Tiers.

## Boundaries

- Does not add new clinical features outside `E01`–`E05`.

## Done when

1. Automated tests verify core flows, role boundaries, and type/lint/build health.
2. `README.md` and deployment setup allow a developer to launch locally or on Vercel + Supabase Free Tier in under 15 minutes.

## References

- parent — `_bmad-output/initiative-clinic-portal/initiative-clinic-portal.md`, section Requirements (R6)
- prd — `_bmad-output/initiative-clinic-portal/prd.md`, sections OKRs (OKR-2), Epic map (E06)
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md`, sections Structural seed and operations
