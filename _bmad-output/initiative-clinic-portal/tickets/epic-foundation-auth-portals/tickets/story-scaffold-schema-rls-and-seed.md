---
id: 1
type: story
title: "App scaffold, Supabase schema, RLS, private storage and 5-role seed"
parent: epic-foundation-auth-portals
covers:
  - R1
  - R2
  - R3
sources:
  - _bmad-output/initiative-clinic-portal/tickets/epic-foundation-auth-portals/epic-foundation-auth-portals.md
companions:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
after: []
refined: true
hitl: true
risk: medium
---

# App scaffold, Supabase schema, RLS, private storage and 5-role seed

## Description

Sets up the Next.js 16 (TypeScript + Tailwind CSS v4 + `@supabase/ssr` + `@supabase/supabase-js` + Zod + Vitest) codebase, versioned PostgreSQL migration `supabase/migrations/0001_init.sql`, private `clinic-files` storage policies, `/api/health`, and `supabase/seed.ts` for all 5 clinic roles. A person provides Supabase URL/keys in `.env.local` (or starts local Supabase via Docker) to run against a live database.

## Requirements

1. **Project scaffold & health endpoint** (R1)
   **Given** an empty application workspace
   **When** Next.js App Router, Tailwind v4, TypeScript strict mode, Supabase SSR clients, and `/api/health` are configured
   **Then** `npm run typecheck`, `npm run lint`, and `npm test` execute cleanly with zero errors
   **And** `.env.example` documents `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.

2. **Core schema, atomic booking RPC, and RLS policies** (R2)
   **Given** `supabase/migrations/0001_init.sql`
   **When** applied to PostgreSQL
   **Then** `profiles`, `slots`, `appointments`, `appointment_attachments`, `pharmacy_orders`, and `lab_orders` exist with UUID PKs and foreign keys (`doctor_id` referencing `profiles`)
   **And** `on_auth_user_created` trigger always creates `profiles.role = 'patient'` on signup
   **And** partial unique index `uniq_active_appointment_per_slot` + `book_appointment_slot` RPC prevent double-booking atomically
   **And** RLS is enabled on all 6 tables plus private storage bucket `clinic-files`.

3. **5-role demo seed script** (R3)
   **Given** valid Supabase service-role credentials in `.env.local`
   **When** `npm run seed` (`supabase/seed.ts`) runs
   **Then** idempotent demo accounts are created for `admin`, 2 `doctor` accounts, `pharmacy`, `lab`, and `patient`, along with sample open doctor slots.

## Boundaries

- Must not hardcode Supabase secrets in source files or expose `SUPABASE_SERVICE_ROLE_KEY` via `NEXT_PUBLIC_*`.
- Must not include Admin slot UI or Patient booking UI (handled in `E02` and `E03`).

## References

- parent — `_bmad-output/initiative-clinic-portal/tickets/epic-foundation-auth-portals/epic-foundation-auth-portals.md`
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md` (`AD-1`, `AD-2`, `AD-3`, `AD-4`, `AD-5`, `Stack`)
