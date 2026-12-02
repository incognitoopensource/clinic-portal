---
title: "Small Clinic Portal — Architecture Spine"
template: arch-spine
label: "Architecture Spine"
version: 1.0.0
category: delivery
status: approved
created: "2026-12-02"
updated: "2026-12-02"
---

# Small Clinic Portal — Architecture Spine

## Table of Contents

- [Context and inherited invariants](#context-and-inherited-invariants)
- [Design paradigm and boundaries](#design-paradigm-and-boundaries)
- [Invariants and decisions](#invariants-and-decisions)
- [Consistency conventions](#consistency-conventions)
- [Stack](#stack)
- [Structural seed and operations](#structural-seed-and-operations)
- [Capability map](#capability-map)
- [Explicitly deferred decisions](#explicitly-deferred-decisions)

---

## Context and inherited invariants

- **Driving artifacts:** [initiative-clinic-portal.md](./initiative-clinic-portal.md) and [prd.md](./prd.md)
- **Target OKRs:**
  - **OKR-1 (End-to-end 5-role workflow):** Passable = all 5 roles complete one full visit flow in UI; Good = multi-doctor dry run with zero lost orders.
  - **OKR-2 (Free-tier deployability):** Passable = runs locally and deploys at `\$0/mo` on Vercel + Supabase Free Tier; Good = mobile + desktop HTTPS URL.
  - **OKR-3 (Role isolation & booking integrity):** Passable = patients only see own records, zero double-bookings; Good = backend Supabase RLS enforced on every table & bucket.
- **Inherited PRD Invariants:**
  - **INV-1 (Patient Data Isolation):** Backend RLS limits patient read/write to own records.
  - **INV-2 (Atomic Single-Booking Per Slot):** Database enforces at most one active appointment per slot.
  - **INV-3 (Strict Role-Gated Mutations):** Role-specific transitions enforced server-side and in Postgres RLS.
  - **INV-4 (Multi-Doctor Ready Schema):** Every slot and appointment links to a `doctor_id`.
  - **INV-5 (Zero-Cost Free-Tier Compatibility):** No paid external dependencies in v1.
- **Shared Nouns:** `Profile`, `Doctor Slot`, `Appointment`, `Patient Attachment`, `Pharmacy Order`, `Lab Order`.

---

## Design paradigm and boundaries

A **modular monolith** built on **Next.js App Router** (server components + server actions / route handlers) backed directly by **Supabase** (Auth, PostgreSQL with RLS, Private Storage). No separate microservice or custom Express/GraphQL server is needed for ~100 users, eliminating idle server costs and deployment complexity.

```mermaid
flowchart TB
    UI["Next.js App Router UI<br/>(/patient, /admin, /doctor, /pharmacy, /lab)"] --> SA["Next.js Server Actions & Middleware<br/>(Session Guard + Role Routing)"]
    SA --> SB_AUTH["Supabase Auth (Email + Password)"]
    SA --> SB_DB["Supabase PostgreSQL + RLS + RPCs"]
    SA --> SB_ST["Supabase Private Storage<br/>(Signed URLs for Rx & Lab PDFs)"]
```

**Module Boundaries:**
- `src/lib/supabase/`: Browser client, SSR server client (`@supabase/ssr`), and service-role admin client (server-only, used strictly in seed scripts or admin staff-provisioning actions).
- `src/lib/auth/`: Session helper, role guard (`requireRole([...])`), and post-login role redirect mapping.
- `src/app/(auth)/`: Login & Patient Signup pages.
- `src/app/admin/`, `src/app/patient/`, `src/app/doctor/`, `src/app/pharmacy/`, `src/app/lab/`: Role-isolated portal routes.
- `supabase/migrations/`: Versioned SQL schema, triggers, RLS policies, and atomic RPCs.
- `supabase/seed.ts`: Idempotent demo seed creating accounts for all 5 roles (including 2 doctors) + sample slots.

---

## Invariants and decisions

### AD-1 — Role-Isolated Auth & Admin-Controlled Staff Provisioning [ADOPTED]
- **Binds:** `all` (`E01`–`E06`)
- **Prevents:** Self-registered patients escalating themselves to `doctor`, `admin`, `pharmacy`, or `lab`.
- **Rule:** Public `/signup` always assigns role `patient` in `profiles` via a database trigger on `auth.users` insert (ignoring any client-supplied role). Only an authenticated `admin` (via a protected Server Action using `SUPABASE_SERVICE_ROLE_KEY` or an admin-only RLS/RPC path) may promote or create staff profiles (`doctor`, `pharmacy`, `lab`, `admin`).
- **Why:** Satisfies `INV-1`, `INV-3`, and `OQ-5` cleanly while keeping Email+Password signup frictionless.

### AD-2 — PostgreSQL RLS + Server-Side Role Checks (Defense in Depth)
- **Binds:** `all` (`E01`–`E06`)
- **Prevents:** Client-side tampering or direct Supabase REST API calls leaking patient records across users.
- **Rule:** Every table (`profiles`, `slots`, `appointments`, `appointment_attachments`, `pharmacy_orders`, `lab_orders`) enables Row-Level Security (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`). Helper SQL function `public.current_user_role()` reads `profiles.role` for `auth.uid()`. Next.js Server Components/Actions also verify role before rendering or mutating.
- **Why:** Meets `OKR-3` and `INV-1` even if someone calls Supabase directly with the anon key.

### AD-3 — Atomic Slot Booking & Reassignment via PostgreSQL Transaction / Unique Partial Index
- **Binds:** `E02`, `E03`
- **Prevents:** Race-condition double-bookings when two patients (or patient + admin) book the same slot concurrently.
- **Rule:** Enforce a partial unique index `CREATE UNIQUE INDEX uniq_active_appointment_per_slot ON appointments (slot_id) WHERE status IN ('scheduled', 'in_progress');` AND perform booking through a PostgreSQL RPC (`book_appointment_slot`) that locks the `slots` row (`FOR UPDATE`), confirms `status = 'available'`, sets `slots.status = 'booked'`, and inserts the `appointments` row in one transaction. Cancelling an appointment resets the slot to `'available'` (unless blocked).
- **Why:** Enforces `INV-2` at the database engine level, not just UI state.

### AD-4 — Private Storage Bucket + Short-Lived Signed URLs for Clinical Files (`OQ-6` Resolved)
- **Binds:** `E01`, `E03`, `E04`, `E05`
- **Prevents:** Public URLs exposing patient prior prescriptions or lab test reports.
- **Rule:** Store all patient prescription uploads and lab reports in a single **private** Supabase Storage bucket (`clinic-files`) partitioned by folder (`prescriptions/{appointment_id}/...` and `lab-reports/{lab_order_id}/...`). Files are never public; UI renders links using short-lived signed URLs (e.g., 5–15 min TTL) generated server-side after verifying the viewer is either the owning `patient` or authorized clinical staff (`doctor`, `admin`, `lab`).
- **Why:** Resolves `OQ-6` and enforces `INV-1` for binary files within Supabase Free Tier.

### AD-5 — Multi-Doctor First-Class Data Model [ADOPTED]
- **Binds:** `E01`–`E04`
- **Prevents:** Refactoring tables when adding a second or third doctor.
- **Rule:** `slots.doctor_id` and `appointments.doctor_id` both reference `profiles(id)` where `role = 'doctor'`. Doctor UI queries filter by `doctor_id = auth.uid()` (while `admin` views all doctors with a doctor filter).
- **Why:** Satisfies `OQ-2` and `INV-4` with zero extra complexity.

### AD-6 — Deterministic Order State Machines (`pharmacy_orders` & `lab_orders`)
- **Binds:** `E04`, `E05`
- **Prevents:** Invalid status jumps or lost clinical orders.
- **Rule:**
  - `appointments.status`: `scheduled` → `in_progress` → `completed` (or `scheduled` → `cancelled`).
  - `pharmacy_orders.status`: `pending` → `preparing` → `delivered`.
  - `lab_orders.status`: `ordered` → `sample_collected` → `completed`.
  - Transitions validated server-side and recorded with `updated_at` timestamps.
- **Why:** Proves `OKR-1` cleanly and prevents out-of-sync handoffs.

---

## Consistency conventions

| Concern | Convention |
| :--- | :--- |
| **Language & Typing** | TypeScript strict mode (`strict: true`), Zod for server action input validation |
| **IDs & Timestamps** | UUID v4 (`gen_random_uuid()`) primary keys; `timestamptz` stored in UTC, formatted to clinic/local display in UI |
| **Server Action Return Shape** | `{ ok: true; data: T } | { ok: false; error: string }` |
| **Styling & Responsiveness** | Tailwind CSS v4 mobile-first responsive layouts; clean high-contrast clinical palette (slate/teal/emerald/amber status badges) |
| **Auth Middleware** | Next.js `proxy.ts` / `middleware.ts` refreshes Supabase SSR cookies and protects `/admin`, `/patient`, `/doctor`, `/pharmacy`, `/lab` |
| **Testing & Quality Gates** | `npm run typecheck`, `npm run lint`, Vitest unit/integration tests for validation & state rules, Playwright/E2E smoke script for flow verification |

---

## Stack

| Name | Version / Target | Notes |
| :--- | :--- | :--- |
| **Node.js** | `24.18.0` (verified local) | Required (`>=22` LTS) by latest `@supabase/supabase-js` |
| **Next.js** | `16.x` (App Router, TypeScript) | Hosted on Vercel Free Tier (`\$0/mo`) |
| **Tailwind CSS** | `4.x` | Utility-first responsive styling |
| **`@supabase/supabase-js`** | `2.x` | Postgres, Auth, Storage client |
| **`@supabase/ssr`** | `0.12.x` | Cookie-based SSR session management |
| **Zod** | `3.x` / `4.x` | Schema validation for forms & Server Actions |
| **Supabase Free Tier** | Hosted Postgres + Auth + 1GB Storage | `\$0/mo` (or local Supabase CLI / Docker for dev) |

---

## Structural seed and operations

- **Environments:**
  - **Local Dev:** Next.js dev server (`localhost:3000`) connected to either local Supabase (`supabase start` via Docker) or a free Supabase Cloud dev project via `.env.local`.
  - **Production Prototype:** Vercel Free Tier (`git push` auto-deploy) connected to Supabase Free Tier project (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` in Vercel env vars).
- **Cost Envelope:** `\$0/month` within Vercel Hobby & Supabase Free Tier limits (50,000 MAUs, 500 MB Postgres, 1 GB file storage — orders of magnitude above ~100 clinic users).
- **Operational Caveat:** Supabase Free Tier pauses projects after 7 days of inactivity; during clinic use this stays awake automatically, and a simple `/api/health` route can verify DB connectivity.

```mermaid
erDiagram
    PROFILES ||--o{ SLOTS : "doctor owns"
    PROFILES ||--o{ APPOINTMENTS : "patient books"
    PROFILES ||--o{ APPOINTMENTS : "doctor consults"
    SLOTS ||--o| APPOINTMENTS : "active slot lock"
    APPOINTMENTS ||--o{ APPOINTMENT_ATTACHMENTS : "prior Rx files"
    APPOINTMENTS ||--o{ PHARMACY_ORDERS : "medications"
    APPOINTMENTS ||--o{ LAB_ORDERS : "lab tests"
```

---

## Capability map

| Epic | Module / Route Ownership | Governing Decisions |
| :--- | :--- | :--- |
| **E01 — Foundation, Auth & Portals** | `src/lib/supabase/*`, `src/lib/auth/*`, `supabase/migrations/0001_init.sql`, `/login`, `/signup`, role shells | `AD-1`, `AD-2`, `AD-4`, `AD-5` |
| **E02 — Admin Slots & Assignments** | `src/app/admin/*`, slot CRUD, staff role manager, admin patient-to-slot assignment | `AD-1`, `AD-2`, `AD-3`, `AD-5` |
| **E03 — Patient Booking & Rx Upload** | `src/app/patient/*`, slot browser, `book_appointment_slot` RPC, Storage upload | `AD-2`, `AD-3`, `AD-4`, `AD-5` |
| **E04 — Doctor Consultation** | `src/app/doctor/*`, queue, Rx viewer, observations, Med & Lab order creation | `AD-2`, `AD-4`, `AD-5`, `AD-6` |
| **E05 — Pharmacy & Lab Fulfillment** | `src/app/pharmacy/*`, `src/app/lab/*`, status transitions, lab PDF/image upload | `AD-2`, `AD-4`, `AD-6` |
| **E06 — Verification, Seed & Deploy** | `supabase/seed.ts`, tests, `/api/health`, `README.md` deploy guide | `AD-1`–`AD-6` |

---

## Explicitly deferred decisions

- **Exact table columns, SQL migration DDL, and RPC signatures:** Owned by **E01** (`arch-epic` or Sprint 1 story specs) before executing migration `0001_init.sql`.
- **Medication catalog autocomplete vs. free-text line items:** Owned by **E04** (start with structured line items: medicine name, dosage, frequency, duration, instructions).
- **Lab test preset list (e.g., CBC, Lipid Panel, Urinalysis, Blood Sugar) vs. custom input:** Owned by **E04** (provide quick-pick common tests + custom text input).
