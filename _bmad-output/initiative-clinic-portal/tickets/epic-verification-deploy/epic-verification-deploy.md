---
id: 6
type: epic
status: done
title: "Verification, Seed Tooling & Free-Tier Deployment"
parent: initiative-clinic-portal
covers:
  - R6
sources:
  - _bmad-output/initiative-clinic-portal/initiative-clinic-portal.md
  - _bmad-output/initiative-clinic-portal/prd.md
companions:
  - _bmad-output/initiative-clinic-portal/arch-spine.md
after:
  - epic-pharmacy-lab-fulfillment
refined: true
risk: low
---

# Verification, Seed Tooling & Free-Tier Deployment

## Description

Delivers end-to-end verification tests covering the 5-role clinic visit lifecycle, mobile UX polish, verified demo seed tooling, and step-by-step free-tier deployment guides for Vercel + Supabase (`$0/mo`).

## Outcome

The clinic prototype runs reliably across desktop and mobile browsers, passes automated verification, and deploys cleanly on Vercel + Supabase Free Tiers.

## Requirements

- **R1 (parent R6; OKR-1, OKR-3):** One verification suite proves a single visit moves through all five roles — booking, consultation, pharmacy delivery, lab completion — with every produced row satisfying its domain schema, every skipped stage refused, every role module refusing the other four, and the same visit readable in all five portals. `npm run verify` chains typecheck, lint, tests, and build.
- **R2 (parent R6; OQ-5, OKR-1):** `npm run seed` keeps provisioning the five demo accounts and future slots idempotently and adds one ready-to-work demo visit (booked appointment with history, one pending pharmacy order, one ordered lab test) without ever duplicating or resetting progressed rows. `npm run seed:check` verifies accounts, roles, future slots, the visit, and private bucket state, exiting non-zero on any gap.
- **R3 (parent R6; OKR-2):** The portal is comfortable on a phone: every form control renders at ≥16px (no iOS focus zoom), phone-width actions have a 44px tap target, long tokens wrap instead of widening a 360px card, and the shell is installable through a web app manifest with real icons — without offline caching of clinical pages. `README.md` takes a developer from clone to a live `$0/mo` Vercel + Supabase deployment in under 15 minutes, including the free-tier pause caveat and `/api/health` keep-alive check.

## Constraints

- **C1 (AD-1–AD-6):** Verification asserts the existing architecture; it must not weaken or duplicate the invariants, and seeding runs only with the service-role key, never from portal code.
- **C2 (INV-5):** No paid dependency, browser service, or offline cache is added. `npm run verify` uses the existing toolchain.
- **C3:** No new clinical features. `E06` adds tests, seed tooling, presentation rules, one manifest, icons, and documentation.

## Boundaries

- Does not add new clinical features outside `E01`–`E05`.

## Done when

1. **(OKR-1, OKR-3)** `npm run verify` passes and the lifecycle suite walks one visit through all five roles, refuses every skipped stage and foreign role, and renders the same visit in all five portals.
2. **(OKR-1)** `npm run seed` on a fresh project produces five active role accounts, future slots, and one bookable demo visit; re-running it creates no duplicates and resets nothing; `npm run seed:check` exits 0 only when the project is ready.
3. **(OKR-2)** Every portal meets the 16px control, 44px phone target, and no-sideways-scroll rules; `/manifest.webmanifest` serves 192/512/maskable icons; `README.md` documents local setup, migrations `0001`–`0008`, env vars, seed, verify, Vercel deploy, `/api/health`, and the 7-day pause caveat.

## References

- parent — `_bmad-output/initiative-clinic-portal/initiative-clinic-portal.md`, section Requirements (R6)
- prd — `_bmad-output/initiative-clinic-portal/prd.md`, sections OKRs (OKR-2), Epic map (E06)
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md`, sections Structural seed and operations

## Notes

- Decision (2026-12-03): Split into three parallel stories after `E05` — lifecycle verification, demo seed, and mobile/PWA/deploy docs. They touch disjoint areas (tests + scripts, `supabase/seed.ts`, CSS/manifest/README) so no ordering dependency exists between them.
- Decision (2026-12-03): Verification is chain-level, not a second copy of every action test. `E01`–`E05` already prove each write path; `6.1` proves the paths agree and that no module forgot its guard.
- Decision (2026-12-03): The demo seed creates open work (`scheduled`, `pending`, `ordered`) deliberately, so every staff portal has something to act on at first login. A seeded delivered or completed row would hide those workflows.
- Decision (2026-12-03): The "installable PWA" band of OKR-2 is met with a manifest, icons, and head metadata only. No service worker caches authenticated clinical pages, because stale patient data is a safety risk; the network-first portal stays honest.
- Decision (2026-12-03): Mobile fixes are two global CSS rules plus inherited token wrapping rather than 40+ class edits, so a control added later cannot silently reintroduce the iOS zoom.
