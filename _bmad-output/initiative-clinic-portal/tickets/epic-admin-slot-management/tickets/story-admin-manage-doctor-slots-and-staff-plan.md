---
title: 'Admin manages doctor slots and staff role provisioning'
type: feature
ticket: '1'
created: '2026-12-02'
status: done
baseline_revision: '854ee5e459b7203db9281f391d0c5a985cf2f3b5'
route: full
route_source: auto
risk: medium
review: full
review_source: pinned
lenses_ran:
  - blind-hunter
  - edge-case-hunter
  - verification-gap
  - intent-alignment
review_loop_iteration: 1
context:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
  - _bmad-output/initiative-clinic-portal/tickets/epic-admin-slot-management/tickets/story-admin-manage-doctor-slots-and-staff.md
  - AGENTS.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Story 1.2 delivered the `/admin` portal shell, but clinic admins cannot yet manage staff roles (`doctor`, `pharmacy`, `lab`, `admin`, `patient`) or create, block, unblock, and delete doctor availability slots through the UI.

**Approach:** Implement Zod-validated Admin Server Actions, pure slot-window generation helpers, and mobile-responsive `/admin`, `/admin/staff`, and `/admin/slots` views backed by existing Supabase RLS policies and triggers.

## Boundaries & Constraints

**Always:**
- Enforce `AD-1` & `AD-2`: Every Admin page uses `requireRole(["admin"])` and every Admin Server Action verifies an active `admin` profile server-side before querying/mutating via the SSR Supabase client (`createClient()`), returning `ActionResult<T>` authorization errors to non-admin callers.
- Enforce `AD-5`: Scope all slots to a selected `doctor_id` whose `profiles` row has `role = 'doctor'` and `status = 'active'`.
- Prevent self-lockout: Reject attempts by the signed-in admin to demote their own `role` or deactivate their own `status`.
- Preserve `booked` slot integrity: Never allow blocking, unblocking, or deleting a `booked` slot (`available` ↔ `blocked` and deletion apply only to unbooked slots).
- Keep `supabase/migrations/0001_init.sql`–`0004_review_hardening.sql` unchanged.

**Never:**
- Do not implement patient-to-slot assignment, rescheduling, or appointment cancellation (covered in Story `2.2`, ref `2.2`).
- Do not build Patient self-booking (`E03`), Doctor consultation (`E04`), or Pharmacy/Lab fulfillment (`E05`).
- Do not import `src/lib/supabase/admin.ts` or use `SUPABASE_SERVICE_ROLE_KEY` in `/admin` UI or Server Actions (authenticated `admin` RLS policies already govern `profiles` and `slots`).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Non-admin calls admin action | Unauthenticated user or `patient`/`doctor`/`pharmacy`/`lab` invokes role or slot Server Action | Mutation is rejected before DB write | Returns `{ ok: false, error: "Only active clinic admins can perform this action." }` |
| Admin updates user role | Active `admin` changes target user's `role` (e.g., `patient` → `doctor`), optional `specialty`, and `status` | `profiles` row updates; target user lands on `ROLE_HOME_PATHS[newRole]` on next navigation | Invalid UUID/role returns Zod validation error; self-demotion/deactivation returns `{ ok: false, error }` |
| Create single or interval slots | `doctor_id` (active doctor), `date`, `startTime`, `endTime`, mode (`single` or interval `15`/`20`/`30`/`45`/`60` min), `timezoneOffsetMinutes` | Contiguous non-overlapping `available` slots inserted in `slots` for `doctor_id` with `created_by = admin.id` | Non-doctor/inactive `doctor_id`, past window, `end <= start`, or non-divisible/zero-slot range returns `{ ok: false, error }` |
| Overlapping or duplicate slot | Window overlaps an existing slot for the same `doctor_id` | No duplicate/overlapping slots created | Pre-insert check + DB `23P01` / `23505` handling returns clear overlap error |
| Toggle slot block/unblock | Existing `available` or `blocked` slot | Flips status `available` ↔ `blocked` | `booked` slot or DB `P0001` returns `{ ok: false, error }` |
| Delete unbooked slot | Existing `available` or `blocked` slot with no referencing appointment | Slot row deleted from `slots` | `booked` slot or FK `23503` (historical appointment) returns friendly error explaining appointment linkage |

</frozen-after-approval>

## Code Map

- `src/lib/types/domain.ts` -- Reuse `USER_ROLES`, `UserRole`, `PROFILE_STATUSES`, `SLOT_STATUSES`, `Profile`, `Slot`, `ActionResult<T>`, `ROLE_HOME_PATHS` (do not modify).
- `src/lib/auth/session.ts` -- Reuse `getSessionProfile()` (for non-redirecting Server Action auth checks) and `requireRole(["admin"])` (for page/layout guards).
- `src/lib/supabase/server.ts` -- Reuse `createClient()` for RLS-enforced Postgres reads/writes; never import `src/lib/supabase/admin.ts`.
- `src/components/portal-shell.tsx` -- Reuse `PortalShell` and `PortalOverview` patterns/styling (do not break other portals).
- `src/lib/admin/schemas.ts` -- New Zod schemas for staff role updates, single/interval slot creation, slot block toggle, and slot deletion.
- `src/lib/admin/slots.ts` -- New pure helper `generateSlotWindows()` converting local date/time + `timezoneOffsetMinutes` into UTC ISO intervals and detecting overlaps.
- `src/lib/admin/actions.ts` -- New Server Actions (`updateStaffProfileAction`, `createDoctorSlotsAction`, `toggleSlotBlockAction`, `deleteSlotAction`) with `requireAdminProfile()` guard and `revalidatePath("/admin")`.
- `src/app/admin/layout.tsx`, `src/app/admin/page.tsx` -- Update `navItems` (`Overview`, `Doctor Slots`, `Staff Roles`) and render live clinic counts + quick links on `/admin`.
- `src/app/admin/staff/page.tsx`, `src/components/admin/staff-manager.tsx` -- Staff Role Management directory, role/status filter, and inline role/specialty/status update controls.
- `src/app/admin/slots/page.tsx`, `src/components/admin/slot-manager.tsx` -- Multi-doctor slot builder (single or interval mode) and filterable schedule table with Block/Unblock and Delete controls.
- `tests/admin-staff-and-slots.test.ts` -- Vitest unit/action suite covering all I/O matrix cases and AD-1/AD-2/AD-5 invariants.

## Tasks & Acceptance

**Execution:**
- [x] `src/lib/admin/schemas.ts`, `src/lib/admin/slots.ts` -- Define Zod schemas (`updateStaffProfileSchema`, `createDoctorSlotsSchema`, `slotMutationSchema`) and pure `generateSlotWindows()` helper -- Enforces input bounds, valid time ranges, and deterministic UTC conversion from local picker inputs.
- [x] `src/lib/admin/actions.ts` -- Implement `updateStaffProfileAction`, `createDoctorSlotsAction`, `toggleSlotBlockAction`, and `deleteSlotAction` using `getSessionProfile()` admin verification, `createClient()`, DB error mapping (`23P01`, `23505`, `23503`, `P0001`), and `revalidatePath` -- Enforces `AD-1`, `AD-2`, `AD-5`, and `booked` slot protection server-side.
- [x] `src/app/admin/layout.tsx`, `src/app/admin/page.tsx` -- Add `Doctor Slots` (`/admin/slots`) and `Staff Roles` (`/admin/staff`) nav items and replace static overview cards on `/admin` with live summary metrics and workspace links -- Provides clear navigation and entry point after admin login.
- [x] `src/components/admin/staff-manager.tsx`, `src/app/admin/staff/page.tsx` -- Build Staff Role Management page listing `profiles` with role/search filtering and per-user role, specialty, and status update forms -- Satisfies Story 2.1 Requirement 1.
- [x] `src/components/admin/slot-manager.tsx`, `src/app/admin/slots/page.tsx` -- Build Doctor Slot Management page with doctor selector, single vs. interval slot builder, doctor/status/date filters, and Block/Unblock + Delete buttons -- Satisfies Story 2.1 Requirements 2 & 3.
- [x] `tests/admin-staff-and-slots.test.ts` -- Add Vitest tests covering schemas, `generateSlotWindows()` edge cases, non-admin rejection, self-demotion guard, non-doctor slot rejection, overlap/booked guards, and static check ensuring no `supabase/admin` import in `src/lib/admin/*` or `src/app/admin/*` -- Verifies all I/O matrix scenarios without live DB dependency.

**Acceptance Criteria:**
- Given an authenticated `admin` on `/admin/staff`, when they promote a `patient` user to `doctor` (with optional specialty) and save, then `profiles.role` updates in Supabase and that user is routed to `/doctor` on next portal navigation.
- Given an authenticated `admin` on `/admin/slots`, when they select an active doctor, date, time window, and interval (or single slot) and submit, then non-overlapping `available` slots appear in the schedule table and persist across reload.
- Given an existing slot on `/admin/slots`, when the admin toggles `Block`/`Unblock` or deletes an unbooked slot, then `available`/`blocked` slots update or delete cleanly while `booked` slots cannot be blocked or deleted.
- Given mobile (`375px`) and desktop (`1280px`) viewports on `/admin`, `/admin/staff`, and `/admin/slots`, when rendered, then layouts remain readable with zero horizontal overflow (`overflow-x-hidden` shell + responsive cards/tables).

## Implementation Notes

- Implemented `src/lib/admin/{schemas,slots,actions}.ts`, updated `/admin` layout/overview, added `/admin/staff` (`StaffManager`) and `/admin/slots` (`SlotManager`), and added `tests/admin-staff-and-slots.test.ts` (11/11 passing).
- Patched 4 `medium` findings from the `quick` review pass (`toggleSlotBlockAction` doctor active/role pre-check, `AdminSlotsPage` preserving names/filtering for demoted/inactive slot owners, per-row `Set<string>` busy state in `SlotManager`/`StaffManager`, and render-time `prevInitial*` prop sync after `router.refresh()`).
- Verified `npm run typecheck`, `npm run lint`, `npm test` (47/47 unit tests passed across 3 suites; 1 live RLS integration test skipped because `SUPABASE_SERVICE_ROLE_KEY` is unset), and `npm run build` all pass after final patches.
- Full-lens review pass (2026-12-02) applied 13 patches: pre-flight guard blocking demotion/deactivation of a doctor who still holds active appointments or upcoming slots, compare-and-set on the staff update, case-insensitive self-lockout compare, `specialty` left untouched when the field is absent, `timezoneOffsetMinutes` made required, profile-scoped DB error mapper, past slots no longer resurrected to `available`, and structured `console.error` logging in every catch. Added `supabase/migrations/0005_review_patches.sql` (`EXCLUDE` range constraint on `slots` via `btree_gist`, plus a `guard_last_active_admin` trigger using an advisory lock) and coverage for the non-zero timezone offset and the `P0001` / `23505` error mappings. Verification re-run green: typecheck, lint, `npm test` (49 passed, 1 skipped), `npm run build`.

## Plan Change Log

## Review Triage Log

### Pass 1 (`quick` lens — 0 high, 4 medium, 1 low, 0 false, 0 maybe-false)

| Finding | Verdict | Route | Evidence & Action |
| :--- | :--- | :--- | :--- |
| `src/lib/admin/actions.ts` (`toggleSlotBlockAction` / `mapSlotDbError` on inactive/demoted doctor slot) | `medium` | `patch` | Verified against `0004_review_hardening.sql` (`slots_update_admin` `WITH CHECK` requires `p.role = 'doctor' AND p.status = 'active'`): toggling block/unblock on an inactive/demoted doctor's slot triggers Postgres `42501`, which `mapSlotDbError` misreports as `ADMIN_AUTH_ERROR`. Patch: check the slot's doctor profile in `toggleSlotBlockAction` before updating and return a clear message explaining the doctor must be active (or the unbooked slot deleted). |
| `src/app/admin/slots/page.tsx` (`doctorDirectory` filters `.eq("role", "doctor")` only) | `medium` | `patch` | Verified: `AdminSlotsPage` loads all `slots` but only `profiles` with `role = 'doctor'`, so slots belonging to a doctor whose role was later changed fall back to `"Doctor"` and vanish from the Doctor filter. Patch: query `profiles` so `doctorDirectory` includes both doctors and any profile referenced by existing `slots`, while keeping `activeDoctors` limited to active doctors. |
| `src/components/admin/slot-manager.tsx`, `src/components/admin/staff-manager.tsx` (single `busySlotId` / `savingId`) | `medium` | `patch` | Verified: both components track a single `string \| null` ID (`busySlotId` / `savingId`), so starting a second row mutation re-enables the first row and clears busy state when the first completes. Patch: track active mutations in a `Set<string>` (`busySlotIds` / `savingIds`) keyed per row ID. |
| `src/components/admin/slot-manager.tsx`, `src/components/admin/staff-manager.tsx` (`useState` ignores refreshed props) | `medium` | `patch` | Verified: both components initialize `useState` from `initialSlots` / `initialProfiles` once on mount and never sync when `router.refresh()` delivers new server props. Patch: sync state when `initialSlots` / `initialProfiles` props change (using React render-time prev-prop comparison so `react-hooks/set-state-in-effect` stays clean, preserving dirty row drafts in `StaffManager`). |
| `src/components/admin/slot-manager.tsx`, `src/lib/admin/slots.ts` (DST straddle uses `startTime` offset for `endTime`) | `low` | `reject` | Verified: `generateSlotWindows` applies `startTime`'s `timezoneOffsetMinutes` to `endTime`, shifting wall-clock end time by 1h only if a slot range straddles a 1–3 AM DST clock change. Rejected under `low` rule: unlikely in everyday daytime clinic scheduling and fixing it requires adding a second offset parameter and branches across schema, generator, and form. |

## Design Notes

- **Non-redirecting action guard:** Unlike `requireRole(["admin"])` in page/layout Server Components (which calls `redirect()`), Server Actions in `src/lib/admin/actions.ts` use a `requireAdminProfile()` helper wrapping `getSessionProfile()` so non-admin or unauthenticated direct calls receive `{ ok: false, error: "..." }` (`ActionResult<T>`).
- **RLS over service_role:** `0001_init.sql` (`profiles_select_admin`, `profiles_update_admin`, `slots_*_admin`) and `0004_review_hardening.sql` already grant authenticated admins full CRUD on `profiles` and `slots` while `guard_slot_status_update()` validates `role = 'doctor' AND status = 'active'` and rejects overlaps (`23P01`). Using `createClient()` avoids needing `SUPABASE_SERVICE_ROLE_KEY` in runtime env.
- **Timezone-safe slot generation:** Client form captures `timezoneOffsetMinutes = new Date(\`${date}T${startTime}:00\`).getTimezoneOffset()` (default `0` in UTC tests) so `generateSlotWindows()` converts the admin's wall-clock `date` + `startTime`/`endTime` into accurate UTC `timestamptz` strings regardless of server timezone.

## Verification

**Commands:**
- `npm run typecheck` -- expected: exits 0 with zero TypeScript errors
- `npm run lint` -- expected: exits 0 with zero ESLint errors
- `npm test` -- expected: all Vitest suites in `tests/` (including `tests/admin-staff-and-slots.test.ts`) pass
- `npm run build` -- expected: Next.js production build compiles `/admin`, `/admin/staff`, and `/admin/slots` cleanly

**Manual checks (when connected to Supabase):**
- [x] Applied `supabase/migrations/0005_review_patches.sql` to project `qpaglrpaalgfcfjqvlwi` on 2026-12-02 via the Management API. Pre-check found 0 overlapping slots; `slots_no_overlap_doctor` added and validated, `btree_gist` enabled.
- [x] Verified `guard_last_active_admin` end to end after seeding: deactivating and demoting the sole active admin both raise `23514` ("At least one active admin must remain"), and the admin row was unchanged afterwards. Both probes ran inside rolled-back transactions.
- [ ] Still to prove: `slots_no_overlap_doctor` catching a race the `BEFORE` trigger cannot see (requires temporarily disabling `trg_guard_slot_status_update`).
- [ ] Sign in as `admin@clinic.local`, open `/admin/staff`, promote a patient to `doctor` (or `pharmacy`/`lab`), then sign in as that user and confirm redirect to their new portal.
- Open `/admin/slots`, generate 30-minute slots for a seeded doctor, toggle one slot to `blocked` and back to `available`, and delete an unbooked slot.

## Code Review

### 2026-12-02

**Full lens pass, chunk 1 of 3 (`src/lib/admin/`) — 2 `decision-needed`, 11 `patch`, 0 `defer`, 15 rejected.**

Lenses: `blind-hunter`, `edge-case-hunter`, `verification-gap`, `intent-alignment`. Chunks 2 (`src/components/admin/`, `src/app/admin/`) and 3 (`tests/`) not yet reviewed.

**Decision-needed:**

_None — both resolved to `patch` (2026-12-02): F1 → option (a) block until cleared; F4 → option (b) DB trigger._

**Patch:**

- [x] [Review][Patch] Demoting or deactivating a doctor strands appointments and open slots — block the change while the target holds `scheduled`/`in_progress` appointments or future slots, and tell the admin what to resolve first (`src/lib/admin/actions.ts:135-215`)
- [x] [Review][Patch] No "last active admin" invariant — enforce "at least one active admin" with a DB trigger so mutual concurrent deactivation cannot zero out administration (`supabase/migrations/`, `src/lib/admin/actions.ts:155-168`)
- [x] [Review][Patch] Concurrent slot creation can commit overlapping slots — no range-exclusion constraint; `uniq_doctor_slot_window` covers only identical triples and the trigger cannot see uncommitted rows (`src/lib/admin/actions.ts:299-343`)
- [x] [Review][Patch] Self-lockout guard bypassed by UUID casing — case-sensitive compare between a validated `uuid()` and the lowercase `profiles.id` (`src/lib/admin/actions.ts:155`)
- [x] [Review][Patch] `specialty` is nulled when the field is absent — `nullish().transform(...)` maps `undefined` to `null` and the action always writes it (`src/lib/admin/schemas.ts:37-43`)
- [x] [Review][Patch] `timezoneOffsetMinutes` silently defaults to UTC — three layers of `?? 0` / `.default(0)` turn a missing offset into a successful UTC write (`src/lib/admin/actions.ts:88-89`, `src/lib/admin/schemas.ts:72-77`, `src/lib/admin/slots.ts:87`)
- [x] [Review][Patch] Staff updates have no optimistic-concurrency guard — unconditional UPDATE while the slot path compares-and-sets (`src/lib/admin/actions.ts:174-183`)
- [x] [Review][Patch] Action-level timezone offset is unverified — every action test passes offset `0`, so dropping the forwarded property keeps the suite green (`tests/admin-staff-and-slots.test.ts:381,553,583,608,630`)
- [x] [Review][Patch] `P0001` mapping is unverified — no test supplies `P0001` to the toggle update (`src/lib/admin/actions.ts:116-117`)
- [x] [Review][Patch] `23505` mapping is unverified — no test supplies `23505` to the insert (`src/lib/admin/actions.ts:110-111`)
- [x] [Review][Patch] Slot error mapper reused for profile writes — latent wrong-domain copy if the mapper is extended (`src/lib/admin/actions.ts:185-192`)
- [x] [Review][Patch] Past slots can be unblocked back to `available` — no clock check on the toggle path (`src/lib/admin/actions.ts:444-453`)
- [x] [Review][Patch] Bare `catch {}` discards every unexpected failure — no logging, no action name, no actor (`src/lib/admin/actions.ts:209,359,482,578`)

**Rejected:**

- R4, R23 — `false`: `slots.starts_at`/`ends_at` are `timestamptz NOT NULL`, so a malformed value cannot reach `Date.parse`; the fail-open state is unreachable.
- R10 — `false`: no `/doctor` or `/patient` slot view exists yet, so nothing is stale.
- R13 — `false`: single-date creation is the story's stated scope; recurring/overnight is a new feature.
- R27 — `false`: chunk artifact — the UI lives in group 2 of the same change.
- R28 — `false`: the RLS half is pre-existing and already covered by the migration tests.
- R29 — `false`: deliberate, clearly-messaged resolution of the R1/R3 interaction.
- R30 — `false`: `StaffManager` always submits `status`; design choice.
- R32 — `false`: atomic batch rejection is the safer design choice.
- R5 — `low`, rejected: dev-facing duplication that currently agrees; unifying the parsers is more than a direct correction.
- R7 — `low`, rejected: the RLS-hidden branch is unreachable for an active admin and separating it needs extra round-trips.
- R8 — `low`, rejected: schema addition outside this story's intent.
- R11 — `low`, rejected: short insert returns are not a realistic failure mode for a single-statement insert.
- R12 — `low`, rejected: the admin already sees the schedule table; enriching the message is a nicety.
- R14 — `low`, rejected: single-mode windows are intentional; the batch cap is already enforced with a clear message.

### 2026-12-02 — chunk 2

**Full lens pass, chunk 2 of 3 (`src/app/admin/`, `src/components/admin/`) — 1 `decision-needed`, 19 `patch`, 0 `defer`, 12 rejected.**

Lenses: `blind-hunter`, `edge-case-hunter`, `verification-gap`, `intent-alignment`. Chunk 3 (`tests/`) remains unreviewed as a standalone pass.

**Decision-needed:**

_None — F7 resolved to `patch` (2026-12-02): option (a), reject stale drafts via expected values._

**Patch:**

- [x] [Review][Patch] Stale staff drafts overwrite concurrent role changes — send `expectedRole`/`expectedStatus` and add them to the CAS filter (`src/components/admin/staff-manager.tsx:166-190`)
- [x] [Review][Patch] Overview metrics are all-time and include expired slots (`src/app/admin/page.tsx:21-53`)
- [x] [Review][Patch] Queries are unbounded — counts truncate at the row cap and whole tables ship to the browser (`src/app/admin/page.tsx:21-24`, `slots/page.tsx:33-42`, `staff/page.tsx:23-27`)
- [x] [Review][Patch] Default slot date is UTC-derived but interpreted as local (`src/app/admin/slots/page.tsx:19-22`)
- [x] [Review][Patch] `doctorId` / `doctorFilter` desync from refreshed props (`src/components/admin/slot-manager.tsx:119-121`)
- [x] [Review][Patch] Rows failing schema validation vanish without a load error (`slots/page.tsx:47-59`, `staff/page.tsx:31-38`)
- [x] [Review][Patch] Destructive delete has no confirmation (`src/components/admin/slot-manager.tsx:294-332`)
- [x] [Review][Patch] No `loading.tsx` / `error.tsx` on the admin routes (`src/app/`)
- [x] [Review][Patch] `doctorDirectory` / `activeDoctors` derivation unverified (`src/app/admin/slots/page.tsx:65-72`)
- [x] [Review][Patch] Overview metric partition unverified (`src/app/admin/page.tsx:43-53`)
- [x] [Review][Patch] Staff draft-merge rule unverified (`src/components/admin/staff-manager.tsx:79-100`)
- [x] [Review][Patch] Past blocked slots offer "Unblock" (`src/components/admin/slot-manager.tsx:737-753`)
- [x] [Review][Patch] Demoted-owner slots offer Block/Unblock (`src/components/admin/slot-manager.tsx` row actions)
- [x] [Review][Patch] `isDraftDirty` compares an untrimmed stored specialty (`src/components/admin/staff-manager.tsx:50-60`)
- [x] [Review][Patch] Status chips show unfiltered all-time counts (`src/components/admin/slot-manager.tsx:151-164`)
- [x] [Review][Patch] Empty-state copy contradicts the no-doctor state (`src/components/admin/slot-manager.tsx`)
- [x] [Review][Patch] Planning identifiers shipped in user-facing UI (`src/app/admin/page.tsx`, `slot-manager.tsx`, `staff-manager.tsx`)
- [x] [Review][Patch] "departments" copy asserts a nonexistent concept (`src/app/admin/page.tsx`)
- [x] [Review][Patch] Table and banner accessibility gaps (`src/components/admin/slot-manager.tsx`, `staff-manager.tsx`)
- [x] [Review][Patch] Hydrated times shift zone with no label (`src/components/admin/slot-manager.tsx:44-83`)

**Rejected:**

- R22 — `low`: duplicated zero-object literals; pure refactor.
- R24 — `low`: "held slots" vs "Blocked" wording; cosmetic.
- R25 — `low`: client-side conflict preview is an enhancement; the DB is authoritative.
- R26 — `low`: duplicated select constants; developer-facing only at current scale.
- R28 — `low`: mobile/desktop duplication; both render correctly.
- R29 — `low`: unresolvable `doctor_id` label needs a deleted profile row; rare.
- R30 — `low`: DST straddle offset; already rejected in the chunk-1 pass.
- R33 — `low`: admin index abandons `PortalOverview`; structural, not a defect.
- R23 — `false`: extra aggregates are an enhancement outside the story.
- R27 — `false`: the server message names the blocker; per-row pre-computation is not required.
- R31 — `false`: recurring rosters are out of scope for a single-date story.
- R32 — `false`: withholding the booked-row control is the better reading of R2-e.

**Outcome (2026-12-03):** all 20 patches applied.

- New `src/lib/admin/overview.ts` — exact head counts per metric; `available` bound to `starts_at > now`; shared error constant.
- New `src/lib/admin/staff-drafts.ts` — `makeDraft` / `isDraftDirty` / `mergeStaffDrafts`, with both specialty sides trimmed.
- `/admin` — dashboard now reads the helper, drops the "Next Story (2.2)" card, and says per-doctor rather than "departments".
- `/admin/slots` — 30-day lookback + 500-row cap + doctor-scoped profile fetch; dropped rows and truncation set the load banner; default date computed from the viewer's local calendar after hydration.
- `/admin/staff` — 500-row cap with `count: "exact"`, dropped-row and truncation notices.
- `slot-manager.tsx` — prop resync for `doctorId` / `doctorFilter`, confirm dialog before delete, Block/Unblock disabled for started or non-active-doctor slots with an inline reason, status chips scoped to the doctor/date facets, empty-state copy branches on the no-doctor state, timezone named in the schedule header, `scope="col"` + `<caption>`, error banners as `role="alert"`.
- `staff-manager.tsx` — reads the extracted helpers, sends `expectedRole` / `expectedStatus`, error banner as `role="alert"`.
- `src/app/admin/loading.tsx` and `src/app/admin/error.tsx` cover all three admin routes.
- Tests added: overview bucket mapping + zeroing on error, draft merge (dirty/clean/new) and padded specialty, page-level `doctorDirectory` / `activeDoctors` derivation, stale-draft CAS rejection.

Verification: `typecheck` ✅, `lint` ✅, `npm test` 55 passed / 1 skipped ✅, `npm run build` ✅.
