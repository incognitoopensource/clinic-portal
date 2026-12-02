---
type: initiative-plan
title: "Small Clinic Portal — Sprint Roadmap"
created: "2026-12-02"
---

# Sprint Plan — Small Clinic Portal

All work follows the BMAD ticket tree under `_bmad-output/initiative-clinic-portal/tickets/`.

## Sprint 1 — Foundation, Auth & Admin Slot Control (`E01` + `E02`) — *Refined & Ready*
- **Goal:** Working Next.js + Supabase app with full database schema, RLS, private Storage, Email+Password login/signup, 5 role shells, 5-role seed script, Admin staff role provisioning, Doctor slot creation, and Admin appointment assignment/cancellation.
- **Epics & Stories:**
  - `E01` Story 1.1: App scaffold, Supabase schema, RLS, private Storage & 5-role seed (`epic-foundation-auth-portals/tickets/story-scaffold-schema-rls-and-seed.md`)
  - `E01` Story 1.2: Email+Password signup, login, and role-isolated portal shells (`epic-foundation-auth-portals/tickets/story-auth-signup-and-role-portals.md`)
  - `E02` Story 2.1: Admin manages doctor slots and staff role provisioning (`epic-admin-slot-management/tickets/story-admin-manage-doctor-slots-and-staff.md`)
  - `E02` Story 2.2: Admin assigns patients to slots and manages cancellations (`epic-admin-slot-management/tickets/story-admin-assign-cancel-reschedule-appointments.md`)

## Sprint 2 — Patient Booking & Doctor Consultation (`E03` + `E04`)
- **Goal:** Patients self-book available doctor slots with medical history and prior prescription uploads; Doctors view patient context, add observations, and issue medication & lab orders.
- **Epics:** `epic-patient-booking-upload`, `epic-doctor-consultation` *(to be refined & sliced by Sofia right after Sprint 1 review)*.

## Sprint 3 — Pharmacy, Lab Fulfillment & Free-Tier Deploy (`E05` + `E06`)
- **Goal:** Pharmacy and Lab complete their order queues (including PDF/image lab report uploads visible to Doctor & Patient), full E2E verification passes, and the prototype is ready to deploy on Vercel + Supabase Free Tier (`$0/mo`).
- **Epics:** `epic-pharmacy-lab-fulfillment`, `epic-verification-deploy` *(to be refined & sliced right after Sprint 2 review)*.
