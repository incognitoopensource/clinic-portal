---
id: 1
type: story
title: "Pharmacy staff fulfill medication orders"
parent: epic-pharmacy-lab-fulfillment
covers: [R1, R3, R4]
after: ['4.2']
refined: true
hitl: false
risk: medium
---

# Pharmacy staff fulfill medication orders

## Description

Pharmacy staff work the clinic-wide medication queue in `/pharmacy` and advance each order from pending to preparing to delivered, with the patient, medicine line items, and notes in view. Doctor and patient portals then read that order as delivered.

This is the first fulfillment journey in the epic: it proves that an order created by the Doctor can be moved by another role with the database still enforcing who may change what, and that the same row drives the Doctor and Patient views without copying data.

## Requirements

1. **Clinic-wide medication queue** (R1)
   **Given** an active pharmacy user and medication orders raised by more than one doctor in `pending`, `preparing`, and `delivered`
   **When** they open `/pharmacy`
   **Then** every order appears once, newest first
   **And** each row shows the patient's name, the prescribing doctor's name, the medicine line items (name, dosage, frequency, duration, instructions), the order notes, a status badge, and the created and updated timestamps

2. **Start preparing** (R1, R4)
   **Given** a `pending` order in the queue
   **When** the pharmacy user starts preparations on it
   **Then** the row reads `Preparing` in the same view without a manual page reload
   **And** its `updated_by` is that pharmacy user and its `updated_at` is later than before

3. **Mark delivered and reflect it** (R1, R3, R4)
   **Given** a `preparing` order
   **When** the pharmacy user marks it delivered and the patient and prescribing doctor reload `/patient` and `/doctor`
   **Then** the order reads `Delivered` in all three portals
   **And** the pharmacy row's `updated_by` and `updated_at` record the delivery

4. **Invalid transitions are refused** (R1)
   **Given** a `pending` order and a `preparing` order
   **When** a `delivered` status is submitted for the pending order, or the preparing order is moved back to `pending`
   **Then** the action fails with a readable reason, the status is unchanged, and no audit fields move
   **And** the database refuses the same transition even when it is attempted directly from a pharmacy session

5. **Prescribed medicines are immutable to pharmacy** (R1)
   **Given** a medication order in any status
   **When** a pharmacy session attempts to change its medicine line items or the prescribing doctor
   **Then** the change is refused and the order keeps its original items and doctor

6. **Role isolation** (R1)
   **Given** a signed-in `doctor`, `patient`, `lab`, or `admin` user
   **When** the pharmacy fulfillment action is invoked from that session
   **Then** it is refused as unauthorized and no order row changes

7. **Empty and failed loads** (R1)
   **Given** no medication orders exist, or the order query fails
   **When** the pharmacy user opens `/pharmacy`
   **Then** an explicit empty state or a load-error notice is shown
   **And** a failed query is never rendered as an empty queue

## Boundaries

- Must not change: Doctor order creation (form fields, validation, and the `pending` default shipped in `E04`) and the existing patient/doctor order status badges.
- Must not change: appointment status transitions and the slot-booking rules.
- Not in this story: cancelling, editing, or deleting a medication order; notifying anyone outside the portal; the lab workflow (story 5.2).

## References

- parent — `_bmad-output/initiative-clinic-portal/tickets/epic-pharmacy-lab-fulfillment/epic-pharmacy-lab-fulfillment.md`, section Requirements (R1, R3, R4)
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md` (AD-2, AD-4, AD-6)

## Notes

- `Delivered` is terminal in v1: the database rejects any further status change, so the UI offers no undo or reopen.
- The queue reads existing `pharmacy_orders` rows through their RLS policies; no new access for staff roles is introduced (see the epic's Decision on appointment context).
- Decision (2026-12-03): UX declined for this epic — reuse the `E01`–`E04` portal shell, card, and status-badge patterns rather than designing new screens.
