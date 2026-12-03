---
title: 'Mobile polish, installable shell, and 15-minute free-tier deploy guide'
type: feature
ticket: '3'
created: '2026-12-03'
status: done
baseline_revision: '6042ca3f82856cfed7916a25b43fea816ebea7dd'
route: full
route_source: auto
risk: low
review: thorough
review_source: pinned
lenses_ran: [quick, edge-case-hunter, verification-gap]
review_loop_iteration: 0
context:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Controls render at 14px (iOS zooms the page on focus), compact actions miss a 44px tap target, long tokens can widen a 360px card, there is no home-screen presence, and nothing explains how to get from a clone to a live `$0/mo` deployment.

**Approach:** Two global CSS rules (16px controls, 44px phone targets), inherited token wrapping, a Next.js `manifest.ts` with real PNG icons and head metadata, and a `README.md` that is the whole free-tier setup and deploy runbook.

## Boundaries & Constraints

**Always:**
- Fix sizes in `globals.css` with element/attribute selectors that outrank Tailwind utilities, so new controls inherit the rule.
- Keep the 44px floor behind a phone-width media query; desktop density stays as-is.
- Keep `overflow-wrap: break-word` inherited from `body` so every card wraps long emails, file names, notes, and test names.
- Generate icons whose artwork sits inside the maskable safe zone; declare real sizes and keep the PNGs in `public/icons/`.
- Document the real migration order (`0001`–`0008`), the three env vars, seeding (with opt-out), `npm run verify`, `/api/health`, demo credentials, and the 7-day pause caveat.
- Keep the PWA offline-free: manifest and icons only.

**Never:**
- Never change route structure, navigation labels, actions, schema, migrations, or the clinical palette.
- Never add a service worker, caching, push, analytics, or a paid asset.
- Never disable pinch-zoom in the viewport.
- Never claim a deploy step that the repo cannot support (no Docker requirement, no paid plan).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Phone focus | 360px, control focused | Computed font size ≥ 16px | No page zoom |
| Phone tap | 360px, any button/select | Min height 44px | — |
| Desktop | ≥640px | Original density | — |
| Long token | 360px, 60-char email/filename | Wraps inside the card; page scrolls vertically only | No horizontal overflow |
| Manifest request | `GET /manifest.webmanifest` | Name, short name, start URL, standalone, colours, 3 icons | — |
| Icon on disk | `public/icons/*.png` | Valid PNG, declared dimensions match | Test fails if missing |
| Deploy without env | Vercel missing a var | README troubleshooting names the build error and fix | — |
| Free project paused | Idle 7+ days | `/api/health` wakes/verifies; README explains | — |

</frozen-after-approval>

## Code Map

- `src/app/globals.css` -- body typography and the new control/tap/wrap rules.
- `src/app/layout.tsx` -- `metadata`, `viewport`, manifest and apple icon links.
- `src/app/manifest.ts` -- new route module.
- `public/icons/` -- new 192/512/maskable PNGs.
- `src/app/api/health/route.ts` -- documented keep-alive endpoint.
- `package.json` -- document `verify` and `seed:check` (added by stories 6.1/6.2).
- `README.md` -- new, the runbook.
- `.env.example` -- three variables already present; README references it.

## Tasks & Acceptance

**Execution:**
- [x] `src/app/globals.css` -- Add the 16px text-control rule, the phone-width 44px target rule, and `overflow-wrap: break-word` on body, each with a comment explaining why -- Fixes zoom, tapping, and sideways scroll in three rules.
- [x] `src/app/manifest.ts` -- Add the web app manifest (name, short name, description, `start_url`, standalone, colours, 192/512/maskable icons) -- Installable shell.
- [x] `public/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png` -- Add real PNG icons with maskable safe-zone padding -- Manifest icons that resolve.
- [x] `src/app/layout.tsx` -- Add manifest, icon, apple-touch-icon, `appleWebApp`, and `themeColor` metadata plus an explicit viewport -- Head links and metadata.
- [x] `README.md` -- Write the runbook: overview, stack, 5-role demo table, prerequisites, Supabase setup, migration order, env vars, install/seed/dev, verification, Vercel deploy, `/api/health`, free-tier limits and pause, troubleshooting, project layout -- The 15-minute path.
- [x] `tests/mobile-and-deploy.test.ts` -- Assert the CSS rules, token wrapping, manifest shape, icon PNG dimensions, layout metadata, and README sections -- Contracts stay pinned.

**Acceptance Criteria:**
- Given any portal on a phone, when a text control is focused, then it renders at ≥16px and iOS does not zoom.
- Given a phone-width viewport, when a button or select renders, then its minimum height is 44px, and at ≥640px the original density returns.
- Given a 360px card containing a long email or file name, when it renders, then the token wraps and the page scrolls only vertically.
- Given `/manifest.webmanifest`, when requested, then it returns the clinic identity, standalone display, colours, and 192/512/maskable icons that exist with matching dimensions.
- Given the README alone, when a developer follows it, then they can create the project, apply migrations `0001`–`0008`, set three variables, seed, run, verify, and deploy to Vercel free tier.
- Given the suite, when it runs, then removing a CSS rule, an icon, or a README section fails it.

## Implementation Notes

- `src/app/globals.css` gained three rules: a 16px floor for every text control via `input:not(...)`, `select:not([hidden])`, and `textarea:not([hidden])` (the `:not()` clause exists only to raise specificity above `.text-sm` without an override flag), a `max-width: 639.98px` block giving `button`, `[role="button"]`, submit/button inputs, and selects a `2.75rem` minimum height, and inherited `overflow-wrap: break-word` on `body`. The built CSS was inspected to confirm Tailwind emits all three.
- Added `src/app/manifest.ts` plus `public/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, and `apple-touch-icon.png`. `src/app/layout.tsx` now links the manifest, the 192px icon, the 180px apple touch icon, `appleWebApp`, and exports a `viewport` with `themeColor: #0f766e` and no maximum-scale, so pinch-zoom stays available.
- Icons were rendered deterministically with a local PNG encoder (Node `zlib`, no dependency) and resized with `sips`; the mark is a white cross with a heartbeat pulse on the teal clinical palette, and the maskable variant keeps the mark inside the central safe zone.
- `README.md` is the free-tier runbook: role table, prerequisites, Supabase project, migrations `0001`–`0008` in order, the three environment variables, seed with opt-out, demo logins, `npm run verify`, optional live RLS suite, Vercel deployment, `/api/health`, free-tier limits and the 7-day pause, troubleshooting, layout, scripts, security notes, and out-of-scope items.
- `tests/mobile-and-deploy.test.ts` (10 tests) pins the CSS rules and the absence of `!important`, the body wrap and shell `overflow-x-hidden`, the absence of a service worker, the manifest shape, the real PNG dimensions of all four icons, the head metadata and viewport, and the README sections a deployer relies on.
- Verified: `npx vitest run tests/mobile-and-deploy.test.ts` (10 passed), `npm run verify` (230 passed, build green, `/manifest.webmanifest` in the route table), and the emitted CSS contains the 16px, 44px, media-query, and wrap rules.
- Not verified on a physical phone or in a real browser: no browser automation is part of the suite, so the 16px/44px behaviour is asserted at the CSS-contract level.

## Verification

**Commands:**
- `npx vitest run tests/mobile-and-deploy.test.ts` -- expected: all pass
- `npm run build` -- expected: manifest route compiles
- `npm run verify` -- expected: all pass

**Manual checks (if no CLI):**
- DevTools at 360×800: focus an input and confirm no zoom; check a long email card does not scroll sideways; open `/manifest.webmanifest`.

## Plan Change Log

- 2026-12-03: Phone header regression fix — below `sm` the account block no longer renders and the portal nav is one 44px-tall swipeable row, dropping the sticky header from ~200px to ~122px at 320–414px widths (it was already ~112px in landscape). Measured at 320/360/375/390/414/430/844px with no page-level horizontal overflow.

## Review Triage Log

## Design Notes

- Specificity, not `!important`: `input:not([type="checkbox"]):not([type="radio"])` is (0,1,1) and beats `.text-sm` (0,1,0) inside the same utilities layer.
- The tap-target rule is scoped to `max-width: 639.98px` so desktop staff queues keep their density.
- No service worker: a cached authenticated page can show stale clinical data, and the epic only asks for an installable shell.
- Icons are static files rather than generated at request time so Vercel serves them from the CDN at no cost.

### Review patches (2026-12-03)

- Button-styled links (home, auth continuation, admin actions, staff-roles prompt) gained `min-h-11`, so the 44px phone target covers link actions too.
- The manifest drops the unrequested `portrait-primary` lock and adds `id`, `scope`, and `lang`; the mobile suite asserts both.
- `public/icons/icon.svg` is committed as regenerable source for the four PNGs.
- README gained the free-tier scope warning (Hobby is non-commercial), a "Before you expose the URL" block (rotate demo logins, synthetic data, no Free backups), corrected storage math (~100 files at the 10 MB cap), `src/proxy.ts` in the layout, a Node pin via `engines`/`.nvmrc`, and a post-deploy `seed:check` step.
- The phone-rule tests are described as a CSS source contract, and the wrap test no longer leans on the pre-existing `overflow-x-hidden` clipping class.

## Code Review

### 2026-12-03

10 `patch`, 1 deferred (all patches applied).

- [x] [Review][Patch] Phone rules are asserted as source text, not rendering — `tests/mobile-and-deploy.test.ts:41-108`: regexes over `globals.css` and substrings over components pass even if a rule is overridden or a child overflows, while Done-when #3 claims the portals meet the rules. Options: (a) add Playwright at 360px (explicitly out of scope in story 6.1); (b) keep the CSS-contract tests and narrow Done-when #3 wording to "the rules are pinned in source". Recommended: (b) now, (a) as a follow-up ticket. — resolved: (b) keep the CSS-contract tests and narrow the wording.
- [x] [Review][Patch] The 44px phone target misses link-style primary actions and has no width floor — `src/app/globals.css:29-36`, `src/app/page.tsx:43-53`, `src/app/admin/page.tsx:129-136`, `src/components/auth-form.tsx:89-99`: "Sign in to Portal" (~40px) and "Open Appointments" (~32px) are `<Link>` and match no selector. Options: (a) add a shared `min-h-11`/`min-w-11` utility to the six primary link actions; (b) add a broad `a[class*="inline-flex"]` rule in the phone media query; (c) narrow the requirement to buttons/selects. Recommended: (a) — explicit and no class-name magic. — resolved: (a) shared min-h-11 utilities on the primary link actions.
- [x] [Review][Patch] The runbook deploys a clinic with published demo credentials and no rotation or data-lifecycle guidance [README.md:110-126]
- [x] [Review][Patch] The runbook recommends Vercel Hobby for a clinic although Hobby is non-commercial [README.md:7]
- [x] [Review][Patch] The manifest adds an unrequested orientation lock and omits identity fields [src/app/manifest.ts:12-16]
- [x] [Review][Patch] README's free-tier storage math is unsupported [README.md:177-178]
- [x] [Review][Patch] Deploy steps lack a Node pin and a post-deploy readiness check [README.md:36-44]
- [x] [Review][Patch] Committed icons have no source or provenance [public/icons/]
- [x] [Review][Patch] README project layout omits `src/proxy.ts` [README.md:211-221]
- [x] [Review][Patch] The wrap test also leans on a pre-existing clipping class [tests/mobile-and-deploy.test.ts:63-68]
- [x] [Review][Defer] `supabase db push` may reject the non-timestamped migration filenames [README.md:70-78] — deferred: unverified (would be medium if true); settled by `supabase db push --dry-run` against a linked project or the CLI's filename parser. The SQL-Editor path is unaffected.
