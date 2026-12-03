---
type: initiative-plan
title: "Small Clinic Portal — Sprint Roadmap & Status Board"
created: "2026-12-02"
updated: "2026-12-03"
---

# Sprint Plan & Status Board — Small Clinic Portal

> **Live BMAD CLI check:** `uv run _bmad/method/scripts/tickets.py status` (and `uv run _bmad/method/scripts/tickets.py next`)

## Live Sprint Status Summary

| Sprint | Epic | Ref | Story / Capability | BMAD State | Plan Status | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Sprint 1** | `E01` | `1.1` | [App scaffold, Supabase schema, RLS, private storage and 5-role seed](tickets/epic-foundation-auth-portals/tickets/story-scaffold-schema-rls-and-seed.md) | `done` | `done` (`b767ca1`) | Schema, RLS, RPC & storage applied to Supabase (`clinic-portal`); code review patches applied |
| **Sprint 1** | `E01` | `1.2` | [Email+Password signup, login, and role-isolated portal shells](tickets/epic-foundation-auth-portals/tickets/story-auth-signup-and-role-portals.md) | `done` | `done` (`ab7a26e`) | Patient signup, role login, Next.js 16 `proxy.ts`, `requireRole()`, 5 portal shells |
| **Sprint 1** | `E02` | `2.1` | [Admin manages doctor slots and staff role provisioning](tickets/epic-admin-slot-management/tickets/story-admin-manage-doctor-slots-and-staff.md) | `done` | `done` (`5470452`) | Doctor slot CRUD, staff provisioning, last-admin guard, review patches applied |
| **Sprint 1** | `E02` | `2.2` | [Admin assigns patients to slots and manages cancellations](tickets/epic-admin-slot-management/tickets/story-admin-assign-cancel-reschedule-appointments.md) | `done` | `done` (`e2c2a1f`) | Admin assignment, cancellation, and reschedule coordination (`0006_appointment_coordination.sql`) |
| **Sprint 2** | `E03` | `3.1` | [Patient browses doctor slots and books appointments atomically](tickets/epic-patient-booking-upload/tickets/story-patient-slot-browser-and-atomic-booking.md) | `done` | `done` (`d881790`) | Slot browser, atomic `book_appointment_slot` RPC, review patches applied |
| **Sprint 2** | `E03` | `3.2` | [Patient uploads prior prescriptions and views order/lab updates](tickets/epic-patient-booking-upload/tickets/story-patient-rx-upload-and-visit-status.md) | `done` | `done` (`927ffbf`) | Private `clinic-files` Rx uploads, signed URLs, pharmacy/lab status views |
| **Sprint 2** | `E04` | `4.1` | [Doctor views consultation queue, patient Rx files, and records observations](tickets/epic-doctor-consultation/tickets/story-doctor-views-consultation-queue-patient-rx-files-and-records.md) | `done` | `done` (`a1ec394`) | Doctor queue, signed-URL Rx viewer, status transitions, observations; review patches applied |
| **Sprint 2** | `E04` | `4.2` | [Doctor issues structured pharmacy and lab orders](tickets/epic-doctor-consultation/tickets/story-doctor-issues-structured-pharmacy-and-lab-orders.md) | `done` | `done` (`347510f`) | Structured pharmacy/lab orders, signed lab report URLs, `0007_guard_order_active_appointment.sql` pushed to Supabase; review patches applied |
| **Sprint 3** | `E05` | `5.1` | [Pharmacy staff fulfill medication orders](tickets/epic-pharmacy-lab-fulfillment/tickets/story-pharmacy-staff-fulfill-medication-orders.md) | `done` | `done` (`b61c2ce`, review `c75c459`) | Clinic-wide `/pharmacy` queue; `pending` → `preparing` → `delivered`; status reflected in Doctor/Patient portals |
| **Sprint 3** | `E05` | `5.2` | [Lab staff collect samples, record results, and upload reports](tickets/epic-pharmacy-lab-fulfillment/tickets/story-lab-staff-collect-samples-record-results-and-upload-reports.md) | `done` | `done` (`ce1978c`, review `c75c459`) | `/lab` queue; `sample_collected` → results + private report → `completed`; `0008` guard verified live in `E06`; signed-URL report |
| **Sprint 3** | `E06` | `6.1` | [Cross-role lifecycle verification suite and build-health gate](tickets/epic-verification-deploy/tickets/story-cross-role-lifecycle-verification-suite.md) | `done` | `done` (`9cd5045`) | One lifecycle suite + `npm run verify`; live RLS/Storage 2/2 with `RUN_LIVE_DB_TESTS=1` |
| **Sprint 3** | `E06` | `6.2` | [Verified five-role demo seed with a bookable visit](tickets/epic-verification-deploy/tickets/story-verified-five-role-demo-seed.md) | `done` | `done` (`9cd5045`) | Demo visit booked via `book_appointment_slot`; `seed:check` 17/17 `ok` live; re-seed left it untouched |
| **Sprint 3** | `E06` | `6.3` | [Mobile polish, installable shell, and 15-minute free-tier deploy guide](tickets/epic-verification-deploy/tickets/story-mobile-polish-installable-shell-and-deploy-guide.md) | `done` | `done` (`9cd5045`) | 16px/44px rules incl. link actions, manifest + icons, README runbook with security/backup guidance |

---

## Sprint 1 — Foundation, Auth & Admin Slot Control (`E01` + `E02`) — *Done (4/4)*
- **Goal:** Working Next.js + Supabase app with full database schema, RLS, private Storage, Email+Password login/signup, 5 role shells, 5-role seed script, Admin staff role provisioning, Doctor slot creation, and Admin appointment assignment/cancellation.
- **Progress:**
  - [x] `1.1` App scaffold, Supabase schema, RLS, private Storage & 5-role seed — *done (`b767ca1`)*
  - [x] `1.2` Email+Password signup, login, and role-isolated portal shells — *done (`ab7a26e`)*
  - [x] `2.1` Admin manages doctor slots and staff role provisioning — *done (`5470452`)*
  - [x] `2.2` Admin assigns patients to slots and manages cancellations — *done (`e2c2a1f`)*

## Sprint 2 — Patient Booking & Doctor Consultation (`E03` + `E04`) — *Done (4/4)*
- **Goal:** Patients self-book available doctor slots with medical history and prior prescription uploads; Doctors view patient context, add observations, and issue medication & lab orders.
- **Progress:**
  - [x] `3.1` Patient browses doctor slots and books appointments atomically — *done (`d881790`)*
  - [x] `3.2` Patient uploads prior prescriptions and views order/lab updates — *done (`927ffbf`)*
  - [x] `4.1` Doctor views consultation queue, patient Rx files, and records observations — *done (`a1ec394`)*
  - [x] `4.2` Doctor issues structured pharmacy and lab orders — *done (`347510f`, review patches applied & `0007` pushed to Supabase)*

## Sprint 3 — Pharmacy, Lab Fulfillment & Free-Tier Deploy (`E05` + `E06`) — *Done (5/5)*
- **Goal:** Pharmacy and Lab complete their order queues (including PDF/image lab report uploads visible to Doctor & Patient), full E2E verification passes, and the prototype is ready to deploy on Vercel + Supabase Free Tier (`$0/mo`).
- **Epics:** `epic-pharmacy-lab-fulfillment` *(done — `5.1`/`5.2` built, reviewed, committed)*, `epic-verification-deploy` *(done — refined into `6.1`–`6.3`, reviewed, live-verified, committed `9cd5045`)*.
- **Progress:**
  - [x] `5.1` Pharmacy staff fulfill medication orders — *done (`b61c2ce`, review `c75c459`)*
  - [x] `5.2` Lab staff collect samples, record results, and upload reports — *done (`ce1978c`, review `c75c459`; `0008` verified live in `E06`)*
  - [x] `6.1` Cross-role lifecycle verification suite and build-health gate — *done (`9cd5045`, review patches applied)*
  - [x] `6.2` Verified five-role demo seed with a bookable visit — *done (`9cd5045`, verified against Supabase)*
  - [x] `6.3` Mobile polish, installable shell, and 15-minute free-tier deploy guide — *done (`9cd5045`, review patches applied)*

---

## Verification & Deployment Status (2026-12-03)

| Check | Result |
| :--- | :--- |
| `npm run verify` | exit 0 — typecheck, lint, **239 tests passed** (2 live tests skipped by default), production build green |
| Live RLS / Storage (`RUN_LIVE_DB_TESTS=1`) | **2/2 passed** against project `qpaglrpaalgfcfjqvlwi` — signup role, atomic booking + refusal, slot release, order isolation, private bucket, refused foreign upload |
| `npm run seed` / `npm run seed:check` | demo visit created through `book_appointment_slot`; all 17 readiness lines `ok`; a second run left it untouched (exactly 1 appointment / 1 pharmacy order / 1 lab order) |
| `0008` lab completion guard | verified live — completing without results is refused (`P0001`) |
| Code review (`bmad-code-review`) | 58 findings → 6 decisions, **27 patches applied**, 3 deferred, 10 rejected |
| Ticket tree | **13/13 done**, no drift or problems |

- **Repository:** <https://github.com/incognitoopensource/clinic-portal> (`main` at `9cd5045`)
- **Deploy target:** Vercel + Supabase Free Tier; runbook in [`README.md`](../../README.md)
- **Remaining:** phone-layout check on a physical device (rules pinned as a CSS contract), and the 3 deferred documentation items in [deferred-work.md](deferred-work.md).
