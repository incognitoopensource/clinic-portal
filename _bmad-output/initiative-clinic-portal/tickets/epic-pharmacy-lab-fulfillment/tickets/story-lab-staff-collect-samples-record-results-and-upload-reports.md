---
id: 2
type: story
title: "Lab staff collect samples, record results, and upload reports"
parent: epic-pharmacy-lab-fulfillment
covers: [R2, R3, R4]
after: ['4.2']
refined: true
hitl: false
risk: medium
---

# Lab staff collect samples, record results, and upload reports

## Description

Lab staff work the clinic-wide test queue in `/lab`, mark sample collection, record result notes, attach a PDF or image report to private storage, and complete the order. Doctor and patient portals then show the results and open the report through a signed URL.

This closes the clinical loop the epic exists for: a test ordered in `E04` becomes a result the Doctor and Patient can act on, with the report staying private and the completed row carrying who finished it.

## Requirements

1. **Clinic-wide test queue** (R2)
   **Given** an active lab user and test orders raised by more than one doctor in `ordered`, `sample_collected`, and `completed`
   **When** they open `/lab`
   **Then** every order appears once, `ordered` first and newest first within a status
   **And** each row shows the patient's name, the ordering doctor's name, the test name, the clinical notes, a status badge, and the created and updated timestamps

2. **Collect the sample** (R2, R4)
   **Given** an `ordered` test in the queue
   **When** the lab user marks its sample collected
   **Then** the row reads `Sample collected` in the same view
   **And** its `updated_by` is that lab user and its `updated_at` is later than before

3. **Record results** (R2)
   **Given** an `ordered` or `sample_collected` test
   **When** the lab user saves free-text result notes
   **Then** the notes are stored on the order and re-render on reload
   **And** the result notes can be revised until the order is completed

4. **Attach a private report** (R2, R3)
   **Given** an `ordered` or `sample_collected` test
   **When** the lab user attaches a PDF, PNG, JPEG, or WebP file of at most 10 MB
   **Then** the file is stored under that test's own folder in the private `clinic-files` bucket, and the order records its path, file name, and type
   **And** a file of another type or larger size is refused with a readable reason and the order is unchanged

5. **Completion needs a result** (R2, R4)
   **Given** a `sample_collected` test with no result notes and no report file
   **When** the lab user marks it completed
   **Then** the action is refused with a reason, the status stays `sample_collected`, and no audit fields move
   **And** the database refuses the same transition even when it is attempted directly from a lab session
   **And** completing succeeds once either result notes or a report file exists, and records the lab user in `updated_by` and a fresh `updated_at`

6. **Results reach Doctor and Patient** (R3)
   **Given** a completed test that has both result notes and a report file
   **When** the patient opens `/patient` and the ordering doctor opens `/doctor`
   **Then** both read `Completed` with the result notes
   **And** each can open the report, which is served only through a short-lived signed URL (no public link)

7. **Role isolation** (R2)
   **Given** a signed-in `doctor`, `pharmacy`, `patient`, or `admin` user
   **When** any lab fulfillment action is invoked from that session
   **Then** it is refused as unauthorized and no lab order changes

8. **Invalid lab edits are refused** (R2)
   **Given** an `ordered` test and a `completed` test
   **When** a lab session moves the ordered test straight to `completed`, or edits the completed test's name, clinical notes, results, or report
   **Then** each attempt is refused and the stored order is unchanged

9. **Empty and failed loads** (R2)
   **Given** no test orders exist, or the order query fails
   **When** the lab user opens `/lab`
   **Then** an explicit empty state or a load-error notice is shown
   **And** a failed query is never rendered as an empty queue

## Boundaries

- Must not change: Doctor lab-order creation (test name presets, custom input, and the `ordered` default from `E04`) and the existing patient/doctor result and report display.
- Must not change: the `clinic-files` bucket's privacy or the `prescriptions/` folder rules.
- Not in this story: structured per-analyte result values, replacing a report after completion, or notifying anyone outside the portal; the pharmacy workflow (story 5.1).

## References

- parent — `_bmad-output/initiative-clinic-portal/tickets/epic-pharmacy-lab-fulfillment/epic-pharmacy-lab-fulfillment.md`, section Requirements (R2, R3, R4)
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md` (AD-2, AD-4, AD-6)

## Notes

- Decision (2026-12-03): The "result notes or report before completion" rule is enforced in Postgres as well as in the Server Action, matching the guard-trigger pattern used for order creation in `E04`.
- Results and the report are frozen once an order is `completed`; storage policies already refuse new uploads then, and the same guard trigger extends the freeze to result fields.
- Result notes are free text; per-analyte values are out of scope for v1.
- Decision (2026-12-03): UX declined for this epic — reuse the `E01`–`E04` portal shell, card, and status-badge patterns rather than designing new screens.
