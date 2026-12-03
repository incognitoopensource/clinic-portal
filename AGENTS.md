# AGENTS.md — doctor_site (Soul Care Clinic Portal)

<!-- managed by bmad-project-context | updated: 2026-12-02 -->

## What this project is

Soul Care Clinic appointment, consultation, pharmacy & lab portal — a 5-role web application (`patient`, `admin`, `doctor`, `pharmacy`, `lab`) built with **Next.js (TypeScript) + Tailwind CSS + Supabase (PostgreSQL + Auth + Storage)**.

## Where things are

- **BMAD Planning & Ticket Tree:** `_bmad-output/initiative-clinic-portal/`
  - Initiative PRD: `_bmad-output/initiative-clinic-portal/prd.md`
  - Architecture Spine: `_bmad-output/initiative-clinic-portal/arch-spine.md`
  - Epics & Sprint Stories: `_bmad-output/initiative-clinic-portal/tickets/`
- **Application Source:**
  - Next.js App Router source: `src/` (`src/app/`, `src/lib/`)
  - Supabase SQL migrations & demo seed: `supabase/migrations/`, `supabase/seed.ts`
  - Tests: `tests/`

## Non-negotiable architectural rules

1. **No client-side role trust (`AD-1`, `AD-2`):** Public signup always creates a `patient` profile via DB trigger. Never trust a `role` field from request payloads during signup. Every table and Storage bucket must enforce Supabase RLS, and Next.js Server Actions/Components must verify the user's role server-side.
2. **Atomic slot booking (`AD-3`):** Bookings and admin slot assignments must run through the transactional Postgres RPC (`book_appointment_slot`) backed by a partial unique index on active appointments per slot. Never check-then-insert from client code.
3. **Private clinical files (`AD-4`):** Prior prescriptions and lab reports must live in the private `clinic-files` bucket and only be served via short-lived signed URLs after server-side ownership/role verification.
4. **Multi-doctor schema (`AD-5`):** Always scope slots and appointments to `doctor_id` (referencing `profiles.id`), never assume a single global doctor.
5. **Free-tier constraint (`INV-5`):** Do not introduce paid external dependencies (SMS gateways, paid queues, separate servers) without user approval.

## Running and verifying

- **BMAD Ticket Status:** `uv run _bmad/method/scripts/tickets.py status`
- **Typecheck / Lint / Test / Build / Dev / Seed:** `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run dev`, `npm run seed`
- **CI:** `.github/workflows/ci.yml` runs `npm run verify` on PRs and on `main`; the `verify` check is required, so a local green run is what reviewers will see

## Workflow rules

- Every implementation unit maps to a BMAD Story under `_bmad-output/initiative-clinic-portal/tickets/epic-*/tickets/`.
- Update the story's plan file status (`in-progress` → `review` → `done`) as work progresses via BMAD conventions.
- Never commit `.env.local` or expose `SUPABASE_SERVICE_ROLE_KEY` to `NEXT_PUBLIC_*` variables or client bundles.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
