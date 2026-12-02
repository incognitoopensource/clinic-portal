---
title: "Small Clinic Appointment, Consultation, Pharmacy & Lab Portal"
template: prd
label: "Initiative PRD"
version: 1.4.0
status: approved
created: "2026-12-02"
updated: "2026-12-02"
---

# Small Clinic Appointment, Consultation, Pharmacy & Lab Portal — Initiative PRD

## Table of Contents

- [Problem and users](#problem-and-users)
- [OKRs](#okrs)
- [Scope and non-goals](#scope-and-non-goals)
- [Invariants](#invariants)
- [Shared nouns and seams](#shared-nouns-and-seams)
- [Journeys](#journeys)
- [Epic map](#epic-map)
- [Deferred decisions and risks](#deferred-decisions-and-risks)

---

## Problem and users

**Context:** Greenfield product built for a small outpatient clinic (~100 total users, low daily traffic). The clinic needs a unified, mobile-friendly web portal to replace manual appointment logbooks and paper handoffs between reception, doctors, the in-house pharmacy, and the lab—hosted initially at **$0/month** on free-tier infrastructure while remaining cleanly scalable.

**Who this serves (5 Roles):**

1. **Patient** — Signs up (Email + Password), browses available slots across doctors, books an appointment, and attaches prior prescriptions (images/PDF) and medical history notes at booking time.
2. **Admin (Reception / Coordinator)** — Collects and configures doctor availability slots, manages cancellations/rescheduling, and assigns patients to open slots when needed.
3. **Doctor** — Views scheduled appointments with patient history and uploaded prescriptions, records clinical observations, and issues medication orders (to Pharmacy) and lab test orders (to Lab).
4. **Pharmacy (Medicine Entity)** — Views pending medication orders for patient appointments, prepares/dispenses medications, and updates status to delivered.
5. **Lab (Lab Testing Entity)** — Views requested lab tests (blood/liquid panels, etc.) for patient appointments, updates sample/testing status, and adds text result notes plus optional PDF/image lab report uploads.

**Non-users:** Hospital inpatient/ward teams, insurance clearinghouses, and external third-party diagnostic networks.

---

## OKRs

**Objective 1:** Enable a complete, zero-paper clinic visit lifecycle from patient booking through doctor consultation to pharmacy and lab fulfillment.

| ID | Measure | Current | Passable (Floor to Ship) | Good (Target) | Excellent (Stretch) | How Measured & When | Epics |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **OKR-1** | **End-to-end 5-role workflow completion** | Manual paper/verbal | All 5 roles complete one full visit flow in the web app without DB edits | Clinic dry-run across multiple doctors completes with zero lost orders | Staff uses portal as sole daily workflow | E2E verification + clinic UAT at Sprint completion | E01–E05 |
| **OKR-2** | **Free-tier deployability & responsiveness** | None | Runs locally & deploys to Vercel + Supabase free tier at `$0/mo` | Live HTTPS URL usable on mobile & desktop browsers | Installable PWA with fast load times (<2s) | Deployment bill (`$0`) + mobile browser check | E01, E06 |
| **OKR-3** | **Role isolation & booking integrity** | None | Patients only see their own appointments/files; zero double-bookings | Backend Supabase RLS enforced on every table & storage bucket | Audit timestamps on every clinical/order state transition | Auth/RLS + concurrency checks per sprint | E01–E05 |

**Counter-metrics:**
- Simplicity check against **OKR-1**: staff should complete core tasks (slot creation, booking, consult note, pharmacy/lab status update) in minimal clicks without mandatory enterprise fields.

---

## Scope and non-goals

### In Now (v1 Prototype — Delivered via Epics & Sprints)
- Responsive web application built with **Next.js (TypeScript) + Tailwind CSS** and **Supabase** (PostgreSQL, Auth, Storage), deployed free on **Vercel + Supabase Free Tier**.
- Email + Password authentication and role-based portal routing (`patient`, `admin`, `doctor`, `pharmacy`, `lab`).
- Multi-doctor support in data model and slot selection from day 1.
- Admin slot management (create/block/delete slots, assign patient to slot, cancel/reschedule).
- Patient self-booking with medical history text and file upload (images/PDF) for prior prescriptions.
- Doctor consultation workspace (patient history & uploaded files view, clinical observations, structured medication orders, lab test orders).
- Pharmacy order queue (`pending` → `preparing` → `delivered`).
- Lab order queue (`ordered` → `sample_collected` → `completed`, with text result notes and optional PDF/image report upload).

### Later (Scale / Post-v1)
- Automated SMS / WhatsApp / Email appointment notifications.
- Billing, invoicing, and online payment collection.
- Pharmacy stock/inventory counts and expiry tracking.
- Native mobile wrapper (Capacitor / React Native) if clinic requests App Store distribution.

### Never (Out of Initiative Scope)
- Hospital inpatient bed management, ICU charting, or insurance EDI/claims processing.
- Paid SMS OTP authentication in v1 prototype.

---

## Invariants

- **INV-1 — Patient Data Isolation:** A `patient` may only read/write their own profile, appointments, uploaded prescriptions, and lab reports; backend Row-Level Security (RLS) must enforce this regardless of client UI.
- **INV-2 — Atomic Single-Booking Per Slot:** A `slot` can never have more than one active (`scheduled` or `in_progress`) appointment simultaneously; booking and admin assignment must enforce uniqueness atomically in PostgreSQL.
- **INV-3 — Strict Role-Gated Mutations:** Only `admin` (or explicitly permitted `doctor`) manages `slots`; only `doctor` writes `doctor_observations` and creates `pharmacy_orders` / `lab_orders`; only `pharmacy` updates medicine fulfillment status; only `lab` updates test status and uploads lab reports.
- **INV-4 — Multi-Doctor Ready Schema:** All slots and appointments reference a specific `doctor_id` so multiple doctors work cleanly without schema rework.
- **INV-5 — Zero-Cost Free-Tier Compatibility:** No mandatory paid third-party services in the critical path; works within Vercel + Supabase free-tier limits.

---

## Shared nouns and seams

| Noun | What It Is | Major States | System of Record |
| :--- | :--- | :--- | :--- |
| **Profile** | Registered user with assigned role (`patient`, `admin`, `doctor`, `pharmacy`, `lab`) | `active`, `inactive` | Supabase Auth + `profiles` |
| **Doctor Slot** | A time window for a specific doctor | `available`, `booked`, `blocked` | `slots` |
| **Appointment** | A patient visit bound to a slot and doctor | `scheduled`, `in_progress`, `completed`, `cancelled` | `appointments` |
| **Patient Attachment** | Prior prescription image/PDF uploaded at booking | `stored` | Supabase Storage + `appointment_attachments` / `appointments` |
| **Pharmacy Order** | Prescribed medications linked to an appointment | `pending`, `preparing`, `delivered` | `pharmacy_orders` |
| **Lab Order** | Lab/liquid tests linked to an appointment + results/report | `ordered`, `sample_collected`, `completed` | `lab_orders` + Supabase Storage |

```mermaid
erDiagram
    PROFILES ||--o{ SLOTS : "has (doctor_id)"
    PROFILES ||--o{ APPOINTMENTS : "books (patient_id)"
    SLOTS ||--o| APPOINTMENTS : "reserved_by"
    APPOINTMENTS ||--o{ PHARMACY_ORDERS : "generates"
    APPOINTMENTS ||--o{ LAB_ORDERS : "generates"
```

```mermaid
flowchart LR
    P["Patient"] -->|"Email+Password Auth & Booking + Rx Upload"| APP["Next.js Web App (Vercel)"]
    AD["Admin"] -->|"Slot Setup & Patient Assignment"| APP
    D["Doctor"] -->|"Consult Notes + Med/Lab Orders"| APP
    PH["Pharmacy"] -->|"Dispense & Delivery Status"| APP
    LB["Lab"] -->|"Sample Status + Notes + PDF/Image Report"| APP
    APP <-->|"Auth, Postgres RLS & Storage"| SB["Supabase (Free Tier)"]
```

---

## Journeys

- **UJ-1 — Patient Self-Booking:** Patient registers with Email + Password (`E01`) → browses available slots by doctor & date (`E03`) → books an available slot, enters medical history, and uploads prior prescription files (`E03`) → views booking & post-visit updates (`E03`, `E05`).
- **UJ-2 — Admin Slot & Appointment Coordination:** Admin creates doctor slots (`E02`) → monitors all appointments (`E02`) → assigns walk-in/phone patients to open slots or cancels/reschedules bookings (`E02`).
- **UJ-3 — Doctor Consultation:** Doctor views scheduled queue (`E04`) → opens patient history & uploaded prescriptions (`E04`) → records clinical observations, creates Pharmacy medication order, and creates Lab test order (`E04`) → marks consultation `completed` (`E04`).
- **UJ-4 — Pharmacy Fulfillment:** Pharmacy views incoming `pending` orders (`E05`) → marks `preparing` → marks `delivered` once handed to patient (`E05`).
- **UJ-5 — Lab Testing & Reporting:** Lab views incoming `ordered` tests (blood/liquid panels, etc.) (`E05`) → marks `sample_collected` → records text result notes and/or uploads PDF/image report → marks `completed` (`E05`).

---

## Epic map

### E01 — Foundation, Auth & Role-Based Portals
Delivers Next.js (TypeScript) + Tailwind + Supabase project setup, core PostgreSQL schema with RLS & Storage buckets, Email + Password auth, and role-routed dashboards for all 5 personas.
- **Outcome checked:** Users of all 5 roles sign in and see only their authorized workspace.
- **OKRs:** `OKR-1`, `OKR-2`, `OKR-3`.
- **Needs:** None (first epic).

### E02 — Admin Slot & Appointment Management
Delivers Admin tools to create/bulk-generate/block slots per doctor, view clinic-wide bookings, assign patients to open slots, and cancel/reschedule appointments.
- **Outcome checked:** Admin manages doctor availability and slot assignments without SQL access.
- **OKRs:** `OKR-1`, `OKR-3`.
- **Needs:** `E01`.

### E03 — Patient Booking & History / Prescription Upload
Delivers Patient self-service slot browsing across doctors, atomic booking (preventing double-booking), medical history entry, and secure prior prescription upload (images/PDF) + view of visit status.
- **Outcome checked:** Patient books an open slot with attached history/Rx files and sees status updates.
- **OKRs:** `OKR-1`, `OKR-3`.
- **Needs:** `E01`, `E02`.

### E04 — Doctor Consultation Workspace
Delivers Doctor daily schedule view, patient clinical context (history + uploaded prescription viewer), observation notes, medication order creation, and lab test order creation.
- **Outcome checked:** Doctor completes a consultation and dispatches medication and lab orders in one screen.
- **OKRs:** `OKR-1`, `OKR-3`.
- **Needs:** `E01`, `E03`.

### E05 — Pharmacy & Lab Fulfillment Workflows
Delivers Pharmacy order queue (`pending` → `preparing` → `delivered`) and Lab order queue (`ordered` → `sample_collected` → `completed` with text notes + PDF/image report upload), synced back to Doctor and Patient views.
- **Outcome checked:** Pharmacy and Lab complete their queues and Patient/Doctor immediately see delivered medicines and lab reports.
- **OKRs:** `OKR-1`, `OKR-3`.
- **Needs:** `E01`, `E04`.

### E06 — E2E Verification, Seed Tooling & Free-Tier Deployment
Delivers automated verification tests, clinic demo/seed script, mobile UX polish, and Vercel + Supabase deployment configuration/guide.
- **Outcome checked:** Live HTTPS prototype runs at `$0/month` with reproducible setup and passing tests.
- **OKRs:** `OKR-1`, `OKR-2`, `OKR-3`.
- **Needs:** `E01`–`E05`.

**Recommended Build Order:** `E01` → `E02` → `E03` → `E04` → `E05` → `E06` (organized into clear Sprints, starting with Sprint 1 covering `E01` + `E02`).

---

## Deferred decisions and risks

### Settled Decisions (Confirmed 2026-12-02)
- **OQ-1 (Stack):** Next.js (TypeScript) + Tailwind CSS + Supabase (Auth, Postgres, Storage) on Vercel + Supabase Free Tier.
- **OQ-2 (Doctors):** Multi-doctor support in schema and slot selection from day 1.
- **OQ-3 (Auth):** Email + Password for v1 prototype.
- **OQ-4 (Lab Reports):** Support both text result notes and PDF/image file uploads.
- **OQ-5 (Staff Account Provisioning):** Public signup always creates a `patient` account; an `admin` can assign/promote staff roles (`doctor`, `pharmacy`, `lab`, `admin`) from the Admin portal, and a seed script creates ready-to-test demo accounts for all 5 roles.

### Remaining Open Questions (To Resolve in Architecture / Sprint Planning)
| ID | Decision | Owner | Needed By |
| :--- | :--- | :--- | :--- |
| **OQ-6** | **Supabase Storage access model:** Private bucket with signed URLs so only the owning patient + clinical staff can view prescriptions and lab PDFs. | Winston (`E01`) | Architecture Spine |

### Initiative Risks
- **Supabase Free Tier Pausing:** Free-tier Supabase projects pause after 7 days of zero DB activity — document a simple health-check/keep-alive note or clinic usage expectation in `E06`.
- **Medical Data Sensitivity:** Even for a small clinic prototype, enforce HTTPS, strict RLS, and private signed URLs for uploaded prescriptions and lab reports from `E01` onward.
