---
title: 'Email+Password signup, login, and role-isolated portal shells'
type: feature
ticket: '2'
created: '2026-12-02'
status: built
baseline_revision: 'e7bf8dcf3ae907e1b1ed47c23630c17370b19aa8'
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
  - _bmad-output/initiative-clinic-portal/tickets/epic-foundation-auth-portals/tickets/story-auth-signup-and-role-portals.md
  - AGENTS.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Story 1.1 established the Next.js scaffold, schema, RLS policies, and 5-role seed, but users have no `/signup` or `/login` flows, session refresh proxy, server-side role guard, or role-isolated portal shells.

**Approach:** Implement Zod-validated Email+Password auth actions (`/signup`, `/login`, sign-out), Next.js 16 `src/proxy.ts` session refresh and unauthenticated route protection, a server-side `requireRole()` guard backed by `profiles`, and responsive mobile-first portal layouts for `/patient`, `/admin`, `/doctor`, `/pharmacy`, and `/lab`.

## Boundaries & Constraints

**Always:**
- Enforce `AD-1`: `/signup` only accepts `fullName`, `email`, and `password`, never renders a role selector, and ignores any client-submitted `role` field (`handle_new_user()` DB trigger enforces `role = 'patient'`).
- Enforce `AD-2`: Protect portal routes via both `src/proxy.ts` session check and server-side `requireRole()` querying the active `profiles` row (`status = 'active'`) on every render/action.
- Use `ROLE_HOME_PATHS` and `ActionResult<T>` from `src/lib/types/domain.ts`, and never expose `SUPABASE_SERVICE_ROLE_KEY` in client/auth code.
- Keep `supabase/migrations/0001_init.sql` (and `0002`–`0004`) unchanged.

**Never:**
- Do not add staff role promotion or Admin slot/staff management UI (covered in Story `2.1`) or appointment assignment UI (covered in Story `2.2`).
- Do not add Patient booking/upload UI, Doctor consultation UI, or Pharmacy/Lab fulfillment workflows (`E03`–`E05`).
- Do not use client-side role checks as the security boundary or trust `user_metadata.role` over `profiles.role`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Patient signup (autoconfirm on) | Valid `fullName`, `email`, `password` (plus optional tampered `role=admin` in FormData) | Auth user + `profiles` row with `role = 'patient'` created; redirected to `/patient`; `role` field ignored | Invalid fields return `{ ok: false, error }`; duplicate/auth errors return friendly message |
| Patient signup (email confirm required) | Valid signup when Supabase returns `user` with `session = null` | Returns `{ ok: true, data: { requiresEmailConfirmation: true } }` and renders confirmation notice | No broken redirect loop to `/login` |
| Role-based login | Valid credentials for any active role (`patient`, `admin`, `doctor`, `pharmacy`, `lab`) | Session cookies set; redirected to `ROLE_HOME_PATHS[profile.role]` | Invalid credentials or `status = 'inactive'` returns error without granting portal access |
| Unauthenticated portal visit | Visitor without session requests `/patient`, `/admin`, `/doctor`, `/pharmacy`, or `/lab` | `src/proxy.ts` and `requireRole()` redirect to `/login` | Preserves clean redirect with no flash of portal content |
| Cross-role portal visit | Signed-in `patient` requests `/admin`, `/doctor`, `/pharmacy`, or `/lab` | `requireRole()` denies access and redirects to `/patient` | Works identically for any role visiting another role's prefix |
| Signed-in auth page visit | Active user visits `/login` or `/signup` | Server component redirects directly to `ROLE_HOME_PATHS[profile.role]` | Inactive/missing profile signs out or stays on `/login` with clear message |
| Sign out | Authenticated user clicks Sign Out in portal header | Clears Supabase SSR session and redirects to `/login` | Protected portals reject subsequent requests |

</frozen-after-approval>

## Code Map

- `src/lib/types/domain.ts` -- Reuse `USER_ROLES`, `UserRole`, `ROLE_HOME_PATHS`, `profileSchema`, `ActionResult<T>` (do not modify).
- `src/lib/supabase/server.ts`, `src/lib/supabase/client.ts` -- Reuse SSR cookie server client (`createClient`) and browser client. Do not import `src/lib/supabase/admin.ts` in auth routes/UI.
- `src/lib/env.ts` -- Reuse `getPublicEnv()` / `getOptionalPublicEnv()` for safe Supabase env access in proxy/server helpers.
- `src/app/layout.tsx`, `src/app/globals.css`, `src/app/page.tsx` -- Preserve Tailwind v4 slate/teal styling; update `src/app/page.tsx` CTAs to link to `/login` and `/signup`.
- `src/lib/auth/schemas.ts` -- New Zod schemas (`signUpSchema`, `signInSchema`) for strict server-side input validation.
- `src/lib/auth/session.ts` -- New server-only helpers (`getSessionProfile()`, `requireRole(allowedRoles)`, `resolvePortalRedirect()`).
- `src/lib/auth/actions.ts` -- New Server Actions (`signUpAction`, `signInAction`, `signOutAction`).
- `src/proxy.ts` -- New Next.js 16 proxy refreshing Supabase SSR cookies and guarding `/patient`, `/admin`, `/doctor`, `/pharmacy`, `/lab`.
- `src/components/auth-form.tsx`, `src/components/portal-shell.tsx` -- Reusable login/signup form component and responsive 5-role portal layout shell with sign-out button.
- `src/app/(auth)/login/page.tsx`, `src/app/(auth)/signup/page.tsx` -- Public auth pages redirecting active sessions to their portal.
- `src/app/{patient,admin,doctor,pharmacy,lab}/{layout,page}.tsx` -- 5 role-isolated portal layouts (`requireRole([role])`) and starter overview pages.
- `tests/auth-and-portals.test.ts` -- Vitest suite covering Zod schemas, tampered-role stripping, `requireRole()` / `getSessionProfile()`, `signUpAction` / `signInAction` / `signOutAction`, and `proxy.ts` routing logic.

## Tasks & Acceptance

**Execution:**
- [x] `src/lib/auth/schemas.ts`, `src/lib/auth/session.ts`, `src/lib/auth/actions.ts` -- Implement strict Zod auth schemas (explicitly omitting any role input), server-only `getSessionProfile()` / `requireRole()` guards querying `profiles`, and `signUpAction` / `signInAction` / `signOutAction` -- Enforces `AD-1` and `AD-2` server-side.
- [x] `src/proxy.ts` -- Implement Next.js 16 `proxy()` refreshing Supabase SSR auth cookies and redirecting unauthenticated visitors on `/patient`, `/admin`, `/doctor`, `/pharmacy`, `/lab` to `/login` -- Prevents unauthenticated access before page render.
- [x] `src/components/auth-form.tsx`, `src/app/(auth)/login/page.tsx`, `src/app/(auth)/signup/page.tsx`, `src/app/page.tsx` -- Build accessible Email+Password login and patient-only signup pages (no role selector), auto-redirecting signed-in active users to their role portal, and add `/login` + `/signup` CTAs on `/` -- Delivers public auth entry points.
- [x] `src/components/portal-shell.tsx`, `src/app/patient/{layout,page}.tsx`, `src/app/admin/{layout,page}.tsx`, `src/app/doctor/{layout,page}.tsx`, `src/app/pharmacy/{layout,page}.tsx`, `src/app/lab/{layout,page}.tsx` -- Build shared responsive mobile/desktop portal shell with role badge, identity, and sign-out, plus role-guarded layouts and initial overview pages for all 5 portals -- Isolates all 5 role workspaces cleanly.
- [x] `tests/auth-and-portals.test.ts` -- Add unit tests covering all I/O matrix cases with mocked Supabase clients/Next navigation, plus live verification if Supabase env is configured -- Guards auth invariants against regressions.

**Acceptance Criteria:**
- Given any of the 5 role portals (`/patient`, `/admin`, `/doctor`, `/pharmacy`, `/lab`), when rendered on mobile (`375px`) and desktop (`1280px`) viewports for its authorized role, then the responsive shell displays the user's role badge, name, navigation header, and working Sign Out action without horizontal overflow.
- Given `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build`, when executed after implementation, then all four commands exit `0` with zero errors.

## Implementation Notes

- Implemented `src/lib/auth/{schemas,session,actions}.ts`, `src/proxy.ts` (Next.js 16 proxy), `src/components/{auth-form,portal-shell}.tsx`, `/login`, `/signup`, `/` CTAs, all 5 role-isolated portal layouts and overview pages (`/patient`, `/admin`, `/doctor`, `/pharmacy`, `/lab`), and `tests/auth-and-portals.test.ts` (19/19 passing).
- Patched 3 `medium` findings from the `quick` review pass (`signUpAction` missing/invalid profile sign-out guard, `proxy.ts` preserving cache-control headers & cookie options across multi-call `setAll`, and `try/catch` around `supabase.auth.getUser()`).
- Verified `npm run typecheck`, `npm run lint`, `npm test` (36/36 unit tests passed; 1 live RLS integration test skipped because `SUPABASE_SERVICE_ROLE_KEY` is unset in `.env.local`), and `npm run build` all pass after final patches.

## Plan Change Log

## Review Triage Log

### Pass 1 (`quick` lens — 0 high, 3 medium, 0 low, 0 false, 0 maybe-false)

| Finding | Verdict | Route | Evidence & Action |
| :--- | :--- | :--- | :--- |
| `src/lib/auth/actions.ts` (`signUpAction` missing/errored profile fallback) | `medium` | `patch` | Verified: when `data.session` is non-null and `profileError` occurs or `profileSchema.safeParse(profileRow)` fails, `signUpAction` still redirects to `/patient` without signing out, causing an immediate kick to `/login?error=inactive` with a stale session. Patch: check `profileError \|\| !parsedProfile.success`, call `supabase.auth.signOut()`, and return `{ ok: false, error }`. |
| `src/proxy.ts` (`setAll` wiping prior response headers & cookie options) | `medium` | `patch` | Verified in `@supabase/ssr/dist/module/types.d.ts`: cache-control headers are passed only on the first `setAll` call, and `request.cookies.set` drops cookie `options`. Reassigning `response = NextResponse.next({ request })` on subsequent `setAll` calls drops earlier headers and cookie attributes. Patch: preserve previously set response cookies and headers when recreating `response`. |
| `src/proxy.ts` (unguarded `supabase.auth.getUser()`) | `medium` | `patch` | Verified: `supabase.auth.getUser()` lacks `try/catch`, so a transient auth/network throw fails public routes (`/`, `/login`, `/signup`, `/api/health`) instead of degrading to `user = null`. Patch: wrap `getUser()` in `try/catch` and treat errors as unauthenticated. |

## Design Notes

- **Next.js 16 `proxy.ts` convention:** Next.js 16 uses `src/proxy.ts` exporting `proxy(request)` rather than `middleware.ts`. Keep `proxy.ts` lightweight (cookie refresh via `@supabase/ssr` `getUser()` and unauthenticated redirect to `/login` for protected prefixes); enforce role and `status = 'active'` checks in `requireRole()` inside each portal `layout.tsx` (and Server Actions) so inactive accounts never enter redirect loops.
- **No role leakage on signup:** `signUpSchema` parses only `{ fullName, email, password }` and `signUpAction` passes only `{ full_name }` in `options.data`, guaranteeing tampered client inputs cannot alter `profiles.role`.
- **Single shared `PortalShell`:** Keep all 5 portal layouts DRY by passing role metadata (`title`, `role`, `accent`, `navItems`) into `src/components/portal-shell.tsx` rather than duplicating header/sign-out markup across 5 files.

## Verification

**Commands:**
- `npm run typecheck` -- expected: exits 0 with zero TypeScript errors
- `npm run lint` -- expected: exits 0 with zero ESLint errors
- `npm test` -- expected: all Vitest suites in `tests/` (including `tests/auth-and-portals.test.ts`) pass
- `npm run build` -- expected: Next.js production build compiles `/login`, `/signup`, and all 5 role portals cleanly

**Manual checks (when connected to Supabase):**
- Sign up a new user on `/signup`, verify redirect to `/patient` and `profiles.role === 'patient'`, attempt visiting `/admin` and verify redirect back to `/patient`, then sign out and sign in as seeded `admin`, `doctor`, `pharmacy`, and `lab` accounts to verify each lands on its matching portal.
