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
| **Sprint 3** | `E05` | `5.2` | [Lab staff collect samples, record results, and upload reports](tickets/epic-pharmacy-lab-fulfillment/tickets/story-lab-staff-collect-samples-record-results-and-upload-reports.md) | `done` | `done` (`ce1978c`, review `c75c459`) | `/lab` queue; `sample_collected` → results + private report → `completed`; `0008` guard trigger; signed-URL report |
| **Sprint 3** | `E06` | `—` | [Verification, Seed Tooling & Free-Tier Deployment](tickets/epic-verification-deploy/epic-verification-deploy.md) | `unrefined` | `—` | Refined & sliced after `E05` |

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

## Sprint 3 — Pharmacy, Lab Fulfillment & Free-Tier Deploy (`E05` + `E06`) — *In Progress (E05 done; E06 next)*
- **Goal:** Pharmacy and Lab complete their order queues (including PDF/image lab report uploads visible to Doctor & Patient), full E2E verification passes, and the prototype is ready to deploy on Vercel + Supabase Free Tier (`$0/mo`).
- **Epics:** `epic-pharmacy-lab-fulfillment` *(done — `5.1`/`5.2` built, thoroughly reviewed, and committed)*, `epic-verification-deploy` *(unrefined — refine & slice next; owns applying `0008` and the manual lifecycle pass)*.
- **Progress:**
  - [x] `5.1` Pharmacy staff fulfill medication orders — *done (`b61c2ce`, review `c75c459`)*
  - [x] `5.2` Lab staff collect samples, record results, and upload reports — *done (`ce1978c`, review `c75c459`; `0008` pending live apply in `E06`)*
