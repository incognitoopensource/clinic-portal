---
title: 'Admin manages doctor slots and staff role provisioning'
type: feature
ticket: '1'
created: '2026-12-02'
status: built
baseline_revision: '854ee5e459b7203db9281f391d0c5a985cf2f3b5'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran:
  - quick
review_loop_iteration: 0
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
- Sign in as `admin@clinic.local`, open `/admin/staff`, promote a patient to `doctor` (or `pharmacy`/`lab`), then sign in as that user and confirm redirect to their new portal.
- Open `/admin/slots`, generate 30-minute slots for a seeded doctor, toggle one slot to `blocked` and back to `available`, and delete an unbooked slot.
