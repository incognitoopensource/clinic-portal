# Soul Care Clinic Portal

A zero-cost clinic portal for Soul Care Clinic, a small family practice: patients book open
doctor slots and upload prior prescriptions, reception manages slots and
appointments, doctors record consultations and issue pharmacy/lab orders, and
the in-house pharmacy and lab fulfil those orders. Built with **Next.js
(TypeScript) + Tailwind CSS + Supabase** and sized to run on the **Vercel Hobby**
and **Supabase Free** tiers at **$0/month**.

[![CI](https://github.com/incognitoopensource/clinic-portal/actions/workflows/ci.yml/badge.svg)](https://github.com/incognitoopensource/clinic-portal/actions/workflows/ci.yml)

Live at **https://soulcareclinic.vercel.app**.

> **Free-tier scope.** Vercel Hobby is licensed for personal, non-commercial
> use. Treat this deployment as a demo or evaluation: a paying clinic needs a
> Vercel Pro plan (or self-hosting) and, for the database, the Supabase plan
> that matches its backup and uptime requirements.

| Role | Portal | What they do |
| --- | --- | --- |
| Patient | `/patient` | Browse slots across doctors, book atomically, add history and prior prescriptions, follow visit status |
| Admin | `/admin` | Create/block/delete slots per doctor, provision staff roles, assign and reschedule appointments |
| Doctor | `/doctor` | Review history and prescriptions, record observations, issue medication and lab orders |
| Pharmacy | `/pharmacy` | Move medication orders `pending → preparing → delivered` |
| Lab | `/lab` | Collect samples, record results, attach a private report, complete `ordered → sample_collected → completed` |

Role isolation is enforced by PostgreSQL RLS and private Storage signed URLs, not
by the UI. Booking runs through a transactional Postgres RPC, so a slot can
never be double-booked.

---

## 15-minute quickstart

### 0. Prerequisites

- Node.js 24.x and npm (the repo pins this with `engines` and `.nvmrc`)
- A free [Supabase](https://supabase.com) account
- A free [Vercel](https://vercel.com) account (for deployment)
- Optional: the [Supabase CLI](https://supabase.com/docs/guides/cli) for
  `supabase db push`

### 1. Install

```bash
git clone <your-repo-url> clinic-portal
cd clinic-portal
npm install
```

### 2. Create the Supabase project

Create a project in the Supabase dashboard and wait for provisioning. From
**Project Settings → API** copy:

- **Project URL** → `NEXT_PUBLIC_SUPABASE_URL`
- **anon / publishable key** → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- **service_role / secret key** → `SUPABASE_SERVICE_ROLE_KEY` (server-only)

### 3. Apply the migrations

Apply `supabase/migrations/` **in filename order**. Every file is idempotent, so
re-running is safe.

With the CLI:

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

Without the CLI, open **SQL Editor** in the dashboard and run each file in order:

| # | File | Adds |
| --- | --- | --- |
| 1 | `0001_init.sql` | Profiles, slots, appointments, attachments, orders, RLS, atomic booking RPC, private `clinic-files` bucket |
| 2 | `0002_harden_function_grants.sql` | Function execute grants |
| 3 | `0003_rls_and_trigger_guards.sql` | Role-scoped update guards |
| 4 | `0004_review_hardening.sql` | Review hardening and storage policies |
| 5 | `0005_review_patches.sql` | Follow-up policy patches |
| 6 | `0006_appointment_coordination.sql` | Reschedule RPC and slot release |
| 7 | `0007_guard_order_active_appointment.sql` | Orders only for active appointments |
| 8 | `0008_guard_lab_order_completion.sql` | Lab completion gate and result freeze |

### 4. Configure the environment

```bash
cp .env.example .env.local
```

Fill in the three values from step 2. Never commit `.env.local`, and never put
the service-role key in a `NEXT_PUBLIC_*` variable or a client component.

### 5. Seed the demo clinic

```bash
npm run seed
npm run seed:check
```

`npm run seed` is idempotent. It creates the demo accounts, future slots for both
doctors, and one ready-to-work visit: a booked slot, a `scheduled` appointment
with history, a `pending` pharmacy order, and an `ordered` lab test. Re-running
never duplicates or resets anything, and the visit is booked through the
transactional `book_appointment_slot` RPC. Run it once at a time: the
patient-plus-reason check has no unique index behind it, so two seeds running
together could create two visits. Once staff have worked the visit, a re-run
leaves it untouched and says so.

```bash
npm run seed -- --no-demo-visit   # accounts and slots only
```

`npm run seed:check` prints one line per readiness check — roles, future slots,
the visit and its slot/orders, and private bucket — and exits `1` naming any gap.

### 6. Run

```bash
npm run dev
```

Open <http://localhost:3000/login>. Demo accounts (seeded, email already
confirmed):

| Email | Role |
| --- | --- |
| `admin@clinic.local` | Admin |
| `doctor1@clinic.local` | Doctor — General Medicine |
| `doctor2@clinic.local` | Doctor — Pediatrics |
| `pharmacy@clinic.local` | Pharmacy |
| `lab@clinic.local` | Lab |
| `patient@clinic.local` | Patient |

Password: **`ClinicPass123!`** unless you set `SEED_DEMO_PASSWORD` before
seeding.

---

## Verify before you deploy

```bash
npm run verify
```

That runs, in order and stopping at the first failure:

1. `npm run typecheck`
2. `npm run lint`
3. `npm test` — unit, action, render, and lifecycle suites
4. `npm run build`

CI runs the same command on every pull request and every push to `main`
(`.github/workflows/ci.yml`), using the Node version from `.nvmrc`. The `verify`
check is required on `main`, so a red run blocks the merge even when Vercel's
build would still pass.

`tests/e2e-lifecycle.test.ts` parses one visit's rows across the five role
surfaces, checks every transition in the chain, and proves each role module
refuses the other four while its own role's action succeeds. The phone rules —
16px controls, 44px phone targets, long-token wrapping — are pinned as a CSS
contract in `tests/mobile-and-deploy.test.ts`; they are not verified in a real
browser.

The optional live suite in `tests/supabase-rls.integration.test.ts` checks RLS
and Storage against a real project. It needs all three variables —
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and
`SUPABASE_SERVICE_ROLE_KEY` — exported in the shell (Vitest does not load
`.env.local` for you), plus an explicit opt-in, so `npm run verify` cannot
write to a live project by accident:

```bash
NEXT_PUBLIC_SUPABASE_URL=... \
NEXT_PUBLIC_SUPABASE_ANON_KEY=... \
SUPABASE_SERVICE_ROLE_KEY=... \
RUN_LIVE_DB_TESTS=1 npm test -- tests/supabase-rls.integration.test.ts
```

---

## Deploy to Vercel ($0/month)

1. Push the repository to GitHub.
2. In Vercel, **Add New → Project** and import the repository. Framework preset
   **Next.js** is detected; leave the build command as `npm run build`.
3. Add the same three environment variables under **Project → Settings →
   Environment Variables**, scoped to **Production only**. `SUPABASE_SERVICE_ROLE_KEY`
   bypasses RLS, so a preview deployment must never receive it: leaving Preview
   unset makes previews build but fail at runtime, which is the safe default
   with a single live database. Working previews need a separate Supabase
   project seeded with demo data.
4. Apply migrations `0001`–`0008` to the Supabase project the variables point
   at (step 3), then seed it once with `npm run seed` from your machine.
5. Deploy. Open the HTTPS URL on a phone and a desktop browser.
6. Run `npm run seed:check` once against the deployed project's credentials and
   confirm every line starts with `ok`.

### Before you expose the URL

`npm run seed` creates a fixed set of demo logins, and their password is printed
above (and lives in this repository). Do not run a clinic on them:

- Change or disable every `@clinic.local` account in the Supabase dashboard
  (**Authentication → Users**), starting with `admin@clinic.local`, or seed with
  `SEED_DEMO_PASSWORD` and delete the demo users once real staff exist.
- Treat the seeded appointment and orders as synthetic data. Delete them before
  real patients arrive; they are not marked and will appear in staff queues.
- The Free tier has no automated backups or point-in-time recovery. Export the
  database before go-live and on a schedule you can live with.

Verify the deployment with:

```bash
curl https://<your-app>.vercel.app/api/health
# {"ok":true,"supabaseConfigured":true,"dbReachable":true}
```

`/api/health` returns `503` with `dbReachable: false` when the database is
unreachable, so it doubles as a uptime check and as the free-tier keep-alive.

---

## Free-tier limits and the 7-day pause

- **Supabase Free:** 500 MB database, 1 GB file storage, 50,000 monthly active
  users. Storage is the limit you will hit first: with the 10 MB per-file cap,
  roughly 100 full-size uploads fill the bucket. Archive or export old reports
  instead of assuming "a few hundred megabytes for ~100 users".
- **Vercel Hobby:** personal, non-commercial use with generous function and
  bandwidth limits; no paid add-ons are required for a demo. A clinic that
  charges for care is commercial use and needs a paid Vercel plan or
  self-hosting.
- **Pause caveat:** a free Supabase project pauses after **7 days with no
  activity**. `.github/workflows/keep-alive.yml` pings `/api/health` every
  Monday and Thursday, which runs a real query and keeps the project awake.
  GitHub disables scheduled workflows after 60 days without repository
  activity, so re-enable it from the Actions tab after a long quiet period.
- **Uploads:** prior prescriptions and lab reports are capped at 10 MB each and
  live only in the private `clinic-files` bucket, opened through short-lived
  signed URLs.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Build fails with “Missing or invalid server Supabase env” | Add all three variables to Vercel (and `.env.local` locally); the service-role key must not be a `NEXT_PUBLIC_*` name |
| `npm run seed` exits with a configuration error | `.env.local` is missing or still has the example placeholders |
| `seed:check` reports `FAIL ... profile missing` | Migrations were not applied, or the seed was run against another project |
| Login says invalid credentials for a demo account | Run `npm run seed` again; demo users are created with a confirmed email |
| Signed-in user lands on the wrong portal | The profile role drives the redirect; fix the role under `/admin/staff` |
| “Row level security” error on a write | The caller's role or ownership does not match the policy — use the portal for that role |
| Free project is slow on the first request | It was paused; wait for the wake-up. The scheduled keep-alive workflow prevents this after it runs once |

---

## Project layout

```
src/app/                 Routes: (auth), admin, doctor, patient, pharmacy, lab, api/health; manifest.ts + layout metadata for the installable shell
src/proxy.ts             Session refresh and role-aware request handling for Next.js
.github/workflows/       CI verify gate (`ci.yml`) and Supabase keep-alive (`keep-alive.yml`)
src/components/          Portal shell and shared UI
src/lib/                 Auth guards, Server Actions, Zod schemas, domain types
supabase/migrations/     Schema, RLS, triggers, RPCs, Storage policies (0001–0008)
supabase/seed.ts         Idempotent five-role demo seed and readiness check
tests/                   Vitest suites, including the cross-role lifecycle proof
_bmad-output/            Product and architecture planning artefacts
```

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Local development server |
| `npm run build` / `npm start` | Production build and serve |
| `npm run typecheck` | TypeScript, no emit |
| `npm run lint` | ESLint |
| `npm test` | Full Vitest suite |
| `npm run verify` | typecheck → lint → test → build |
| `npm run seed` | Provision demo accounts, slots, and the demo visit |
| `npm run seed:check` | Verify a project is ready; exit `1` on any gap |

## Security notes

- Public signup always creates a `patient` profile from a database trigger; a
  `role` sent by the client is ignored. Staff roles are assigned by an Admin.
- Every table and the `clinic-files` bucket enforce RLS. Clinical files are
  private and served only through short-lived signed URLs after a server-side
  ownership/role check.
- The service-role key is used only by the seed script and server-only code. It
  must never reach the browser bundle.

## Out of scope for v1

SMS/email reminders, payments, pharmacy inventory, realtime push, native mobile
apps, and offline caching of clinical pages. The web app is installable to the
home screen, but it always reads live data.
