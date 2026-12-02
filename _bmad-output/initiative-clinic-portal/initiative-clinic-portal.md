---
type: initiative
title: "Small Clinic Appointment, Consultation, Pharmacy & Lab Portal"
parent: none
sources:
  - _bmad-output/initiative-clinic-portal/prd.md
companions:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
risk: medium
---

# Small Clinic Appointment, Consultation, Pharmacy & Lab Portal

## Description

Build a zero-cost, mobile-friendly web portal for a small outpatient clinic (~100 users) connecting five roles—**Patient**, **Admin**, **Doctor**, **Pharmacy**, and **Lab**—across the complete visit lifecycle using **Next.js (TypeScript), Tailwind CSS, and Supabase** deployed on Vercel and Supabase Free Tiers.

## Outcome

Clinic patients self-book doctor slots with prior prescriptions and history attached, admins manage slots and assignments, doctors record observations and issue medication/lab orders, and pharmacy and lab teams fulfill and report on those orders digitally with zero paper handoffs.

## Requirements

- **R1 (E01):** Foundation, database schema with RLS & private Storage, Email+Password auth, and role-isolated portals for all 5 personas (`patient`, `admin`, `doctor`, `pharmacy`, `lab`) with admin-controlled staff provisioning.
- **R2 (E02):** Admin slot management (create/block/delete slots per doctor) and appointment coordination (assign patient to slot, cancel/reschedule).
- **R3 (E03):** Patient self-booking across doctors with atomic slot locking, medical history entry, prior prescription upload, and booking/report visibility.
- **R4 (E04):** Doctor consultation workspace displaying patient history and uploaded prescriptions, clinical observation entry, medication order creation, and lab test order creation.
- **R5 (E05):** Pharmacy fulfillment queue (`pending` → `preparing` → `delivered`) and Lab testing queue (`ordered` → `sample_collected` → `completed` with text notes and PDF/image report upload), synced to Doctor and Patient views.
- **R6 (E06):** Automated E2E/unit verification, 5-role demo seed script, responsive polish, and `$0/mo` Vercel + Supabase deployment documentation.

## Constraints

- **C1 (INV-1):** Strict patient data isolation enforced via PostgreSQL RLS and private Storage signed URLs.
- **C2 (INV-2):** Atomic single active appointment per slot enforced at the database level.
- **C3 (INV-3):** Role-gated mutations enforced server-side and via RLS across all 5 roles.
- **C4 (INV-4):** Multi-doctor support in schema and UI from day 1.
- **C5 (INV-5):** Free-tier compatibility (`$0/mo` on Vercel + Supabase Free Tier) with no paid third-party services.

## Done when

1. **OKR-1 (Passable/Good):** All 5 roles complete a full multi-doctor visit lifecycle (slot creation → patient booking + Rx upload → doctor consult + orders → pharmacy delivered + lab completed with report) in the UI with zero manual DB intervention.
2. **OKR-2 (Passable/Good):** Application runs locally and deploys cleanly to Vercel + Supabase Free Tier at `$0/mo` on desktop and mobile browsers.
3. **OKR-3 (Passable/Good):** Automated checks verify RLS isolation, atomic slot booking, and role-gated mutations across all core tables and storage.

## Boundaries

- Touch point: Email/SMS reminders, online payments, pharmacy stock inventory — parked for post-v1 scale phase (`prd.md` Scope & Non-Goals).
- Tracer path: `E01` (Auth + Schema) → `E02` (Admin Slots) → `E03` (Patient Booking) → `E04` (Doctor Consult) → `E05` (Pharmacy & Lab) → `E06` (Verification & Deploy).

## References

- prd — `_bmad-output/initiative-clinic-portal/prd.md`
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md`

## Notes

- Decision (2026-12-02): Stack locked to Next.js (TypeScript) + Tailwind CSS + Supabase (Free Tier), Email+Password auth, multi-doctor schema, text + PDF/image lab reports, and Admin-controlled staff provisioning + 5-role seed script.
