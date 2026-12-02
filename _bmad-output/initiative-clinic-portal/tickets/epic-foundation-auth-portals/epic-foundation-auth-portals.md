---
id: 1
type: epic
title: "Foundation, Auth & Role-Based Portals"
parent: initiative-clinic-portal
covers:
  - R1
sources:
  - _bmad-output/initiative-clinic-portal/initiative-clinic-portal.md
  - _bmad-output/initiative-clinic-portal/prd.md
companions:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
after: []
refined: true
status: done
risk: medium
---

# Foundation, Auth & Role-Based Portals

## Description

Sets up the Next.js (TypeScript) + Tailwind CSS + Supabase foundation, PostgreSQL schema with Row-Level Security and atomic booking RPC, private `clinic-files` Storage bucket, 5-role seed script, Email+Password auth, and dedicated portal layouts for `patient`, `admin`, `doctor`, `pharmacy`, and `lab`.

## Outcome

Every user role can register or sign in via Email + Password and land inside their strictly isolated portal backed by enforced PostgreSQL RLS and verified schema.

## Requirements

- **R1 (parent R1 / AD-1..AD-5):** Scaffold Next.js 16 App Router + TypeScript + Tailwind CSS v4 + `@supabase/ssr` + `@supabase/supabase-js` + Zod + Vitest, plus `/api/health`.
- **R2 (parent R1 / C1..C4):** Author idempotent SQL migration `supabase/migrations/0001_init.sql` creating `profiles`, `slots`, `appointments`, `appointment_attachments`, `pharmacy_orders`, `lab_orders`, `book_appointment_slot` RPC, partial unique index `uniq_active_appointment_per_slot`, RLS policies for all 5 roles, and private `clinic-files` storage bucket policies.
- **R3 (parent R1 / OQ-5):** Provide `supabase/seed.ts` creating demo accounts for `admin`, 2 `doctor` accounts, `pharmacy`, `lab`, and sample `patient` + slots for immediate testing.
- **R4 (parent R1 / OQ-3, AD-1):** Provide `/signup` (always creates `patient` profile via DB trigger), `/login`, logout, middleware session refresh, and server-side `requireRole()` routing to `/patient`, `/admin`, `/doctor`, `/pharmacy`, `/lab`.

## Constraints

- **C1 (AD-1):** Public signup must never accept a client-supplied role; DB trigger always sets `patient`.
- **C2 (AD-2):** All tables must have `ENABLE ROW LEVEL SECURITY` with explicit role policies.
- **C3 (INV-5):** Zero paid third-party services; works on local or free-tier Supabase + Vercel.

## Done when

1. `npm run typecheck`, `npm run lint`, and unit/schema tests pass.
2. Applying `0001_init.sql` and running `seed.ts` provisions all 5 role accounts without error.
3. Users signing in for each role are routed only to their matching portal and blocked from other role routes.

## Boundaries

- Does not include Admin slot creation UI or appointment assignment (owned by `E02`).
- Does not include Patient booking flow or Doctor/Pharmacy/Lab domain forms (owned by `E03`–`E05`).

## References

- parent — `_bmad-output/initiative-clinic-portal/initiative-clinic-portal.md`, section Requirements (R1)
- prd — `_bmad-output/initiative-clinic-portal/prd.md`, sections Epic map (E01), Invariants
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md`, sections AD-1, AD-2, AD-3, AD-4, AD-5, Stack

## Notes

- Decision (2026-12-02): Refined for Sprint 1 execution; sliced into 2 end-to-end stories.
