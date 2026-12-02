---
type: initiative-plan
title: "Small Clinic Portal — Sprint Roadmap & Status Board"
created: "2026-12-02"
updated: "2026-12-02"
---

# Sprint Plan & Status Board — Small Clinic Portal

> **Live BMAD CLI check:** `uv run _bmad/method/scripts/tickets.py status` (and `uv run _bmad/method/scripts/tickets.py next`)

## Live Sprint Status Summary

| Sprint | Epic | Ref | Story / Capability | BMAD State | Plan Status | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Sprint 1** | `E01` | `1.1` | [App scaffold, Supabase schema, RLS, private storage and 5-role seed](tickets/epic-foundation-auth-portals/tickets/story-scaffold-schema-rls-and-seed.md) | `review` | `built` (`27adcfe`) | Schema, RLS, RPC & storage applied to Supabase (`clinic-portal`); `npm run seed` awaits `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` |
| **Sprint 1** | `E01` | `1.2` | [Email+Password signup, login, and role-isolated portal shells](tickets/epic-foundation-auth-portals/tickets/story-auth-signup-and-role-portals.md) | `backlog` (`ready_to_start`) | `—` | **Next up** (unblocked because `1.1` is in `review`) |
| **Sprint 1** | `E02` | `2.1` | [Admin manages doctor slots and staff role provisioning](tickets/epic-admin-slot-management/tickets/story-admin-manage-doctor-slots-and-staff.md) | `backlog` (`blocked`) | `—` | Waiting on `1.2` & `epic-foundation-auth-portals` |
| **Sprint 1** | `E02` | `2.2` | [Admin assigns patients to slots and manages cancellations](tickets/epic-admin-slot-management/tickets/story-admin-assign-cancel-reschedule-appointments.md) | `backlog` (`blocked`) | `—` | Waiting on `2.1` |
| **Sprint 2** | `E03` | `—` | [Patient Booking & History / Prescription Upload](tickets/epic-patient-booking-upload/epic-patient-booking-upload.md) | `unrefined` | `—` | Refined & sliced after Sprint 1 |
| **Sprint 2** | `E04` | `—` | [Doctor Consultation Workspace](tickets/epic-doctor-consultation/epic-doctor-consultation.md) | `unrefined` | `—` | Refined & sliced after Sprint 1 |
| **Sprint 3** | `E05` | `—` | [Pharmacy & Lab Fulfillment Workflows](tickets/epic-pharmacy-lab-fulfillment/epic-pharmacy-lab-fulfillment.md) | `unrefined` | `—` | Refined & sliced after Sprint 2 |
| **Sprint 3** | `E06` | `—` | [Verification, Seed Tooling & Free-Tier Deployment](tickets/epic-verification-deploy/epic-verification-deploy.md) | `unrefined` | `—` | Refined & sliced after Sprint 2 |

---

## Sprint 1 — Foundation, Auth & Admin Slot Control (`E01` + `E02`) — *In Progress (1/4 built, 1 ready)*
- **Goal:** Working Next.js + Supabase app with full database schema, RLS, private Storage, Email+Password login/signup, 5 role shells, 5-role seed script, Admin staff role provisioning, Doctor slot creation, and Admin appointment assignment/cancellation.
- **Progress:**
  - [x] `1.1` App scaffold, Supabase schema, RLS, private Storage & 5-role seed — *built & verified (`27adcfe`)*
  - [ ] `1.2` Email+Password signup, login, and role-isolated portal shells — *ready to start*
  - [ ] `2.1` Admin manages doctor slots and staff role provisioning — *blocked on `1.2`*
  - [ ] `2.2` Admin assigns patients to slots and manages cancellations — *blocked on `2.1`*

## Sprint 2 — Patient Booking & Doctor Consultation (`E03` + `E04`) — *Planned*
- **Goal:** Patients self-book available doctor slots with medical history and prior prescription uploads; Doctors view patient context, add observations, and issue medication & lab orders.
- **Epics:** `epic-patient-booking-upload`, `epic-doctor-consultation` *(to be refined & sliced by Sofia right after Sprint 1 review)*.

## Sprint 3 — Pharmacy, Lab Fulfillment & Free-Tier Deploy (`E05` + `E06`) — *Planned*
- **Goal:** Pharmacy and Lab complete their order queues (including PDF/image lab report uploads visible to Doctor & Patient), full E2E verification passes, and the prototype is ready to deploy on Vercel + Supabase Free Tier (`$0/mo`).
- **Epics:** `epic-pharmacy-lab-fulfillment`, `epic-verification-deploy` *(to be refined & sliced right after Sprint 2 review)*.
