---
id: 2
type: story
title: "Email+Password signup, login, and role-isolated portal shells"
parent: epic-foundation-auth-portals
covers:
  - R4
sources:
  - _bmad-output/initiative-clinic-portal/tickets/epic-foundation-auth-portals/epic-foundation-auth-portals.md
companions:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
after:
  - 1
refined: true
hitl: false
risk: medium
---

# Email+Password signup, login, and role-isolated portal shells

## Description

Implements Email+Password `/signup` (always creating a `patient` account), `/login`, sign-out, session refresh middleware, server-side `requireRole()` guard, and responsive portal layouts for `/patient`, `/admin`, `/doctor`, `/pharmacy`, and `/lab`.

## Requirements

1. **Patient signup forces patient role** (R4)
   **Given** an unauthenticated visitor on `/signup`
   **When** they submit name, email, and password
   **Then** a Supabase Auth user and `profiles` row with `role = 'patient'` are created and they are redirected to `/patient`
   **And** any tampered role field submitted by a client is ignored.

2. **Login and automatic role-based redirect** (R4)
   **Given** an existing user with any of the 5 roles (`patient`, `admin`, `doctor`, `pharmacy`, `lab`)
   **When** they sign in on `/login`
   **Then** they are redirected to their matching portal (`/patient`, `/admin`, `/doctor`, `/pharmacy`, or `/lab`).

3. **Server-side role guard and responsive shell** (R4)
   **Given** a signed-in user with role `patient`
   **When** they navigate to `/admin`, `/doctor`, `/pharmacy`, or `/lab`
   **Then** server-side `requireRole()` denies access and redirects them back to their own portal
   **And** unauthenticated users visiting protected portals are redirected to `/login`.

## Boundaries

- Must not expose staff role promotion or signup role selectors on `/signup`.
- Must not alter `0001_init.sql` table ownership defined in Story 1.1.

## References

- parent — `_bmad-output/initiative-clinic-portal/tickets/epic-foundation-auth-portals/epic-foundation-auth-portals.md`
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md` (`AD-1`, `AD-2`)
