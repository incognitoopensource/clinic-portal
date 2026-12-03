---
id: 3
type: story
title: "Mobile polish, installable shell, and 15-minute free-tier deploy guide"
parent: epic-verification-deploy
covers: [R6]
after: ['5.2']
refined: true
hitl: false
risk: low
---

# Mobile polish, installable shell, and 15-minute free-tier deploy guide

## Description

Makes the portal comfortable on the phone a receptionist or patient actually holds, gives it a home-screen presence, and writes the deployment guide that turns a clone into a live `$0/mo` Vercel + Supabase site in under 15 minutes.

The five portals already use mobile-first Tailwind, but several controls render at 14px — iOS Safari zooms the page on focus when a control is under 16px — compact actions sit below a comfortable 44px tap target, and long emails and file names can push a card wider than a 360px screen. Nothing documents setup, deployment, demo logins, or the free-tier pause caveat.

## Requirements

1. **The 15-minute path** (R6, OKR-2)
   **Given** a clean checkout and a free Supabase account
   **When** a developer follows `README.md`
   **Then** it covers prerequisites, creating the project, applying the eight migrations in order, the three environment variables, `npm install`, `npm run seed`, `npm run dev`, and the demo logins
   **And** it covers deploying the repository to Vercel, setting the same variables, and verifying the live URL through `/api/health`
   **And** it states the free-tier pause caveat with the keep-alive check

2. **Form controls never zoom on focus** (R6, OKR-2)
   **Given** any portal on a phone
   **When** a text input, select, or textarea is focused
   **Then** its rendered font size is at least 16px, so iOS Safari does not zoom the viewport
   **And** the change applies to every form control without editing each of the 40+ class strings by hand

3. **Actions are tappable** (R6, OKR-2)
   **Given** a phone-width viewport
   **When** a button, submit input, select, or button-role control renders
   **Then** its minimum height is 44px
   **And** desktop density is unchanged

4. **Nothing scrolls sideways** (R6, OKR-2)
   **Given** a 360px-wide viewport and a card containing a long email, file name, note, or test name
   **When** the portal renders
   **Then** the page scrolls vertically only
   **And** long unbroken tokens wrap inside their card instead of widening it

5. **Add to home screen works** (R6, OKR-2)
   **Given** the deployed site
   **When** a phone requests `/manifest.webmanifest`
   **Then** it returns the clinic name, short name, description, `start_url: "/"`, standalone display, theme and background colours, and 192px, 512px, and maskable 512px PNG icons that exist and declare their real dimensions
   **And** the document head links an apple touch icon and a theme colour
   **And** no service worker caches clinical pages, because a stale portal is worse than a network round-trip

6. **The contracts are tested** (R6)
   **Given** the test suite
   **When** it runs
   **Then** it asserts the control-size and tap-target rules, the token-wrapping rule, the manifest shape, the icon files and their PNG dimensions, and the README sections a deployer needs
   **And** the checks fail if a rule is removed or an icon is deleted

## Boundaries

- Must not change: portal layout structure, navigation labels, route behaviour, Server Actions, schema, migrations, or the clinical palette.
- Must not add: offline caching, a service worker, push notifications, a paid icon or font service, analytics, or a second README under another name.
- Not in this story: browser-based responsive testing (no Playwright), Lighthouse scoring, dark mode, or native wrappers.
- `README.md` is the only new documentation file; existing planning artefacts stay untouched apart from this epic's own ticket files.

## References

- parent — `_bmad-output/initiative-clinic-portal/tickets/epic-verification-deploy/epic-verification-deploy.md`, section Requirements (R6)
- prd — `_bmad-output/initiative-clinic-portal/prd.md`, sections OKRs (OKR-2), Epic map (E06), Settled decisions (OQ-5)
- architecture — `_bmad-output/initiative-clinic-portal/arch-spine.md` (structural seed and operations; operational caveat)

## Notes

- Decision (2026-12-03): The 16px control rule is a single element-selector rule in `globals.css` rather than 40+ class edits. Attribute-selector specificity outranks a `.text-sm` utility, so it wins without `!important` and cannot be bypassed by a new form control.
- Decision (2026-12-03): The 44px floor is phone-width only. Raising every desktop button to 44px would bloat the dense staff queues for no benefit on a pointer device.
- Decision (2026-12-03): The shell is installable but deliberately not offline-capable. Caching authenticated clinical HTML risks showing one patient's stale data; the manifest and icons are the whole PWA scope.
- Decision (2026-12-03): The README is written for the free tier specifically — free project pausing, the storage and database ceilings, and `/api/health` as the wake-up check — because `INV-5` makes `$0/mo` a requirement, not an aspiration.
