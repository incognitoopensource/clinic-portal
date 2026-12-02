---
title: 'App scaffold, Supabase schema, RLS, private storage and 5-role seed'
type: feature
ticket: '1'
created: '2026-12-02'
status: built
baseline_revision: 'e7c1d64f985a59dcd4be60d535f5f8549fbab81c'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran:
  - quick
review_loop_iteration: 0
context:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
  - _bmad-output/initiative-clinic-portal/tickets/epic-foundation-auth-portals/tickets/story-scaffold-schema-rls-and-seed.md
  - AGENTS.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The repository currently holds only BMAD planning files and no runnable Next.js codebase, PostgreSQL schema, RLS policies, private file storage setup, or 5-role seed script.

**Approach:** Scaffold a strict TypeScript Next.js 16 + Tailwind CSS v4 + `@supabase/ssr` application with `/api/health`, a versioned SQL migration (`supabase/migrations/0001_init.sql`) implementing all 6 clinic tables, RLS, atomic `book_appointment_slot` RPC, and private `clinic-files` storage policies, plus an idempotent `supabase/seed.ts` for all 5 roles.

## Boundaries & Constraints

**Always:**
- Enforce `AD-1`: `handle_new_user` DB trigger always inserts `profiles.role = 'patient'`, ignoring any client-supplied role metadata.
- Enforce `AD-2`: Enable RLS on all 6 tables and `storage.objects`, backed by `public.current_user_role()`.
- Enforce `AD-3`: Create partial unique index `uniq_active_appointment_per_slot` and transactional `book_appointment_slot` RPC (`FOR UPDATE`).
- Enforce `AD-4`: Keep `clinic-files` bucket private (`public = false`) with role/ownership storage policies.
- Enforce `AD-5`: Scope `slots.doctor_id` and `appointments.doctor_id` to `profiles(id)` for multi-doctor support.
- Never expose `SUPABASE_SERVICE_ROLE_KEY` in `NEXT_PUBLIC_*` variables or browser bundles.

**Never:**
- Do not build `/login`, `/signup`, or role portal shells (covered in Story `1.2`).
- Do not build Admin slot UI, Patient booking UI, Doctor consult UI, or Pharmacy/Lab queues (`E02`–`E05`).
- Do not add paid external dependencies (`INV-5`).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Health check (no DB) | `GET /api/health` without `.env.local` | Returns `200` JSON `{ ok: true, supabaseConfigured: false }` | Never crashes on missing env |
| Health check (with DB) | `GET /api/health` with valid Supabase env | Returns `200` JSON `{ ok: true, supabaseConfigured: true, dbReachable: true }` | Returns `503` if DB query errors |
| Public signup trigger | New row in `auth.users` with tampered `role: 'admin'` | `profiles` row created with `role = 'patient'` | Invalid role metadata ignored |
| Concurrent slot booking | Two `book_appointment_slot` calls on same `available` slot | First succeeds (`slot -> booked`); second raises exception / fails cleanly | Unique index prevents double-booking |
| Seed idempotency | Running `npm run seed` twice | Reuses existing users/doctors without duplicate error | Exits non-zero with clear message if env missing |

</frozen-after-approval>

## Code Map

- `package.json` -- Dependencies (`next`, `react`, `react-dom`, `@supabase/supabase-js`, `@supabase/ssr`, `zod`, `tsx`, `vitest`, `typescript`, `tailwindcss`, `@tailwindcss/postcss`) and scripts (`dev`, `build`, `start`, `typecheck`, `lint`, `test`, `seed`)
- `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `postcss.config.mjs`, `vitest.config.ts` -- Build, strict TS, Tailwind v4, and test tooling configs
- `.env.example`, `.gitignore` -- Env template (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) and secret exclusions
- `src/lib/env.ts` -- Typed env reader distinguishing public client config vs server-only service-role config
- `src/lib/types/domain.ts` -- Shared TypeScript types and Zod schemas for the 5 roles and order/appointment state machines
- `src/lib/supabase/client.ts`, `src/lib/supabase/server.ts`, `src/lib/supabase/admin.ts` -- Browser, SSR cookie, and server-only service-role Supabase clients
- `src/app/layout.tsx`, `src/app/globals.css`, `src/app/page.tsx` -- Minimal landing shell with Tailwind v4 setup
- `src/app/api/health/route.ts` -- Health endpoint verifying server & optional Supabase reachability
- `supabase/migrations/0001_init.sql` -- Complete PostgreSQL schema, trigger, atomic RPC, RLS, and `clinic-files` private bucket policies
- `supabase/seed.ts` -- Idempotent 5-role + 2-doctor demo seed script
- `tests/domain-and-migration.test.ts` -- Vitest tests for Zod schemas, env guards, `/api/health`, and `0001_init.sql` structural/invariant assertions

## Tasks & Acceptance

**Execution:**
- [x] `package.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `eslint.config.mjs`, `vitest.config.ts`, `.gitignore`, `.env.example` -- Initialize Next.js 16 + Tailwind v4 + Supabase + Vitest project config -- Establishes build, lint, typecheck, and test baseline
- [x] `src/lib/env.ts`, `src/lib/types/domain.ts`, `src/lib/supabase/client.ts`, `src/lib/supabase/server.ts`, `src/lib/supabase/admin.ts` -- Implement env parsing, shared domain/state schemas, and Supabase SSR/admin clients -- Enforces strict role enums and server-only service-role boundary
- [x] `src/app/layout.tsx`, `src/app/globals.css`, `src/app/page.tsx`, `src/app/api/health/route.ts` -- Create minimal app shell and `/api/health` route -- Proves app boots and reports Supabase connectivity safely
- [x] `supabase/migrations/0001_init.sql` -- Author 6-table schema, `handle_new_user` patient trigger, `current_user_role()`, `book_appointment_slot` RPC, partial unique index, RLS policies, and private `clinic-files` storage bucket policies -- Satisfies `AD-1`..`AD-5` at database level
- [x] `supabase/seed.ts` -- Create idempotent seed creating `admin`, 2 `doctor` accounts, `pharmacy`, `lab`, `patient`, and sample open slots -- Enables immediate 5-role testing once `.env.local` is supplied
- [x] `tests/domain-and-migration.test.ts` -- Write unit tests covering domain schemas, `/api/health` behavior, and `0001_init.sql` invariant checks -- Verifies Story 1.1 offline and guards against regressions

**Acceptance Criteria:**
- Given the scaffolded codebase, when `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` run, then all four exit `0` with zero errors.
- Given `supabase/migrations/0001_init.sql`, when inspected or applied to PostgreSQL, then all 6 tables have RLS enabled, `handle_new_user` forces `patient`, `uniq_active_appointment_per_slot` + `book_appointment_slot` lock slots atomically, and `clinic-files` is private.
- Given valid Supabase credentials in `.env.local` with `0001_init.sql` applied, when `npm run seed` runs, then demo accounts for all 5 roles (including 2 doctors) and sample slots are provisioned idempotently.

## Implementation Notes

- Scaffolded Next.js 16.4.6 + React 19.3.1 + Tailwind v4 + `@supabase/ssr` `0.12.7` + `@supabase/supabase-js` `2.120.0` + Zod + Vitest.
- Applied schema, RLS, atomic booking RPC, private `clinic-files` storage bucket, and follow-up security hardening migrations (`0002_harden_function_grants.sql`, `0003_rls_and_trigger_guards.sql`) to Supabase project `clinic-portal` (`qpaglrpaalgfcfjqvlwi`, `ap-south-1`) via MCP; verified all 6 tables have RLS enabled and `/api/health` returns `{"ok":true,"supabaseConfigured":true,"dbReachable":true}`.
- Verified `npm run typecheck`, `npm run lint`, `npm test` (14/14), and `npm run build` pass after review patches. Live execution of `npm run seed` awaits `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` (HITL).

## Plan Change Log

## Review Triage Log

### Pass 1 (`quick` lens — 2 high, 3 medium, 0 low, 0 false, 0 maybe-false)

| Finding | Verdict | Route | Evidence & Action |
| :--- | :--- | :--- | :--- |
| `0001_init.sql` `appointments_cancel_patient` + `release_slot_on_appointment_cancel()` | `high` | `patch` | Verified: `appointments_cancel_patient` did not lock immutable columns and trigger used `NEW.slot_id` instead of `OLD.slot_id`. Patch: add `guard_appointment_update` trigger for patient updates and switch trigger to `OLD.slot_id`. |
| `0001_init.sql` `pharmacy_orders_insert_doctor` / `lab_orders_insert_doctor` | `high` | `patch` | Verified: `INSERT` policies only checked `doctor_id = auth.uid()`, not appointment ownership/patient match. Patch: require `EXISTS` matching `appointments` row (`id`, `doctor_id`, `patient_id`). |
| `0001_init.sql` `pharmacy_orders_update_pharmacy` / `lab_orders_update_lab` | `medium` | `patch` | Verified: table-wide `UPDATE` allowed pharmacy/lab to mutate clinical/foreign-key columns. Patch: add `BEFORE UPDATE` guard triggers restricting pharmacy/lab to fulfillment/result fields. |
| `0001_init.sql` `slots_update_admin` / `slots_update_doctor` | `medium` | `patch` | Verified: direct update on `slots` could clear `'booked'` while an active appointment exists. Patch: add `BEFORE UPDATE` trigger blocking status change away from `'booked'` while active appointment exists. |
| `0001_init.sql` vs `0002_harden_function_grants.sql` | `medium` | `patch` | Verified: trigger `REVOKE EXECUTE` lived only in `0002_harden_function_grants.sql`. Patch: fold `REVOKE EXECUTE` into `0001_init.sql` and add `0003_rls_and_trigger_guards.sql` for incremental upgrades. |

## Design Notes

- Keep `src/lib/supabase/admin.ts` guarded so importing it in client components fails clearly (`typeof window !== 'undefined'` check + server-only usage).
- Because `supabase` CLI and Docker are not active locally, `0001_init.sql` is written cleanly so it can be pasted directly into the Supabase Cloud SQL Editor or applied with `npx supabase db push`.

## Verification

**Commands:**
- `npm run typecheck` -- expected: exits 0 with zero TypeScript errors
- `npm run lint` -- expected: exits 0 with zero ESLint errors
- `npm test` -- expected: all Vitest suites in `tests/` pass
- `npm run build` -- expected: Next.js production build completes cleanly

**Manual checks (HITL when connecting live Supabase):**
- Copy `.env.example` to `.env.local` with Supabase Cloud project credentials, run `supabase/migrations/0001_init.sql` in Supabase SQL Editor, run `npm run seed`, and verify `GET /api/health` returns `dbReachable: true`.


## Code Review

### 2026-12-02

**Code review complete.** 0 `decision-needed`, 13 `patch`, 0 `defer`, 1 rejected.

- [x] [Review][Patch] Missing DB-level state machine enforcement (`AD-6`) across `appointments`, `pharmacy_orders`, `lab_orders` and cancellation trigger mismatch [supabase/migrations/0001_init.sql:391]
- [x] [Review][Patch] Missing role-scoped column immutability guards on `appointments`, `pharmacy_orders`, and `lab_orders` [supabase/migrations/0001_init.sql:448]
- [x] [Review][Patch] `slots` and `appointments` role, overlap, booked-slot mutation, and past-slot integrity gaps [supabase/migrations/0001_init.sql:626]
- [x] [Review][Patch] Inactive (`status = 'inactive'`) patients retain read/delete/storage access [supabase/migrations/0001_init.sql:664]
- [x] [Review][Patch] `profiles_update_own` lacks immutability guard for `email`, `created_at`, and non-doctor `specialty` [supabase/migrations/0001_init.sql:580]
- [x] [Review][Patch] `appointment_attachments` and `clinic-files` storage omit `uploaded_by`, `storage_path` prefix, lifecycle status, and Zod size/MIME validation [supabase/migrations/0001_init.sql:737]
- [x] [Review][Patch] `book_appointment_slot` rejects `service_role` calls when `auth.uid()` is NULL [supabase/migrations/0001_init.sql:289]
- [x] [Review][Patch] `handle_new_user()` coalesces `NULL` email to `''`, causing unique index collision on second null-email signup [supabase/migrations/0001_init.sql:230]
- [x] [Review][Patch] Deleting an active appointment row bypasses slot release trigger [supabase/migrations/0001_init.sql:391]
- [x] [Review][Patch] Missing compile-time `import "server-only"` boundary separating service-role env/admin client from client bundles [src/lib/supabase/admin.ts:1]
- [x] [Review][Patch] `/api/health` exposes raw `error.message`, lacks timeout, and `<Link href="/api/health">` lacks `prefetch={false}` [src/app/api/health/route.ts:28]
- [x] [Review][Patch] Empty `pharmacy_orders.items` DB mismatch, day-dependent `seed.ts` slot dates + empty-env check, and missing schema/client unit tests [supabase/seed.ts:81]
- [x] [Review][Patch] Add missing `/api/health` catch-branch & `admin.ts` browser-guard unit tests plus gated Supabase DB/RLS integration tests [tests/domain-and-migration.test.ts:128]

#### Rejected

- **R9 / F14 (`low`) — Redundant/duplicated SQL migrations (`0002`, `0003` vs `0001`):** Rejected because `0001`–`0003` are already recorded in the live Supabase `schema_migrations` table; deleting or rewriting applied migration files would desync live migration history.
