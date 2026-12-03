import Image from "next/image";
import Link from "next/link";
import { LogoMark, WaveDivider, Wordmark } from "@/components/brand";

const CARE = [
  {
    title: "Appointments",
    body: "Open slots with your own doctor. A time is reserved in the database the moment you book it, so it is never double-booked.",
  },
  {
    title: "Consultations",
    body: "Your doctor opens your history, records observations, and closes the visit with a plan you can read afterwards.",
  },
  {
    title: "Prescriptions",
    body: "Prescriptions move straight to the pharmacy queue, and you can follow preparation until collection.",
  },
  {
    title: "Lab diagnostics",
    body: "Sample collection, results, and the report itself stay attached to the order and to the visit that created it.",
  },
  {
    title: "Prior records",
    body: "Upload earlier prescriptions and lab reports before your appointment, so the first ten minutes are about you.",
  },
  {
    title: "Private by design",
    body: "Clinical files sit in private storage and are served through short-lived links only after your role is checked.",
  },
] as const;

const CLINIC_ROLES = [
  {
    name: "Patient",
    summary:
      "Book open doctor slots, review your visit notes, and upload prior prescriptions.",
  },
  {
    name: "Admin",
    summary:
      "Manage multi-doctor availability slots and assign patients to the right clinician.",
  },
  {
    name: "Doctor",
    summary:
      "Review patient history, record observations, and issue prescriptions and lab orders.",
  },
  {
    name: "Pharmacy",
    summary:
      "Prepare and track prescribed medication fulfilment from queue to collection.",
  },
  {
    name: "Lab",
    summary:
      "Collect samples, record test results, and attach lab reports to the order.",
  },
] as const;

function Tick({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="10" cy="10" r="10" fill="currentColor" fillOpacity="0.12" />
      <path
        d="m6 10.2 2.6 2.6L14 7.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function HomePage() {
  return (
    <div className="min-h-screen bg-mint">
      <header className="sticky top-0 z-40 border-b border-navy/10 bg-mint/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" aria-label="Soul Care Clinic home">
            <span className="block sm:hidden">
              <LogoMark className="h-9 w-9" />
            </span>
            <span className="hidden sm:block">
              <Wordmark />
            </span>
          </Link>

          <nav
            aria-label="Clinic sections"
            className="hidden items-center gap-8 text-sm font-medium text-ink-soft md:flex"
          >
            <a href="#care" className="transition hover:text-navy">
              Care
            </a>
            <a href="#doctors" className="transition hover:text-navy">
              Our doctors
            </a>
            <a href="#portals" className="transition hover:text-navy">
              Portals
            </a>
          </nav>

          <div className="flex items-center gap-1 sm:gap-2">
            <Link
              href="/login"
              className="hidden rounded-full px-4 py-2 text-sm font-semibold text-navy transition hover:bg-white/60 sm:inline-flex"
            >
              Sign in
            </Link>
            <Link
              href="/signup"
              className="inline-flex items-center justify-center rounded-full bg-navy px-4 py-2 text-sm font-semibold text-white transition hover:bg-navy-deep sm:px-5"
            >
              Book an appointment
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-12 pt-10 sm:px-6 sm:pt-14 lg:grid-cols-[1.02fr_0.98fr] lg:gap-16 lg:pb-20 lg:pt-16">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-teal/25 bg-white/70 px-3.5 py-1.5 text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-teal-deep">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-teal"
                />
                Comprehensive family care
              </p>

              <h1 className="mt-5 font-display text-[2.6rem] font-bold leading-[1.02] tracking-tight text-navy sm:text-6xl lg:text-[4rem]">
                Soul Care Clinic
              </h1>
              <p className="mt-3 font-accent text-2xl italic text-teal sm:text-[1.9rem]">
                Your Health, Our Priority.
              </p>

              <p className="mt-5 max-w-xl text-base leading-relaxed text-ink-soft">
                One portal for the whole visit: book a time, sit with your
                doctor, collect your prescriptions, and read your lab reports.
                Founded by Dr. Golam Haidar and Dr. Farhana Momin.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link
                  href="/signup"
                  className="inline-flex min-h-12 items-center justify-center rounded-full bg-teal-deep px-6 py-3 text-sm font-semibold text-white transition hover:bg-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2 focus-visible:ring-offset-mint"
                >
                  Book an appointment
                </Link>
                <Link
                  href="/login"
                  className="inline-flex min-h-12 items-center justify-center rounded-full border border-navy/20 bg-white/60 px-6 py-3 text-sm font-semibold text-navy transition hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-2 focus-visible:ring-offset-mint"
                >
                  Sign in to your portal
                </Link>
              </div>

              <ul className="mt-8 flex flex-wrap gap-x-8 gap-y-3 text-sm font-medium text-ink">
                {["Experienced", "Compassionate", "Trusted"].map((trait) => (
                  <li key={trait} className="inline-flex items-center gap-2">
                    <Tick className="h-5 w-5 text-teal" />
                    {trait}
                  </li>
                ))}
              </ul>
            </div>

            <figure id="doctors" className="relative scroll-mt-24">
              <div className="overflow-hidden rounded-[2rem] border border-white bg-white shadow-[0_28px_70px_-40px_rgba(18,69,110,0.6)]">
                <Image
                  src="/brand/founders-hero.png"
                  alt="Dr. Golam Haidar and Dr. Farhana Momin, founders of Soul Care Clinic"
                  width={765}
                  height={500}
                  priority
                  sizes="(min-width: 1024px) 520px, 100vw"
                  className="h-auto w-full"
                />
                <figcaption className="px-5 py-4 sm:px-6">
                  <p className="font-display text-sm font-semibold text-navy">
                    Dr. Golam Haidar &amp; Dr. Farhana Momin
                  </p>
                  <p className="mt-0.5 text-xs text-ink-soft">
                    Founders · Comprehensive family care
                  </p>
                </figcaption>
              </div>
            </figure>
          </div>

          <WaveDivider className="bg-mint" />
        </section>

        <section id="care" className="bg-white">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-24">
            <div className="max-w-2xl">
              <p className="text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-teal-deep">
                What the portal holds
              </p>
              <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-navy sm:text-[2.4rem]">
                One visit, one record, no chasing paperwork
              </h2>
              <p className="mt-4 text-base leading-relaxed text-ink-soft">
                Every step below is the same visit you already know. The portal
                just keeps the pieces in one place, so you are not repeating
                your history at every desk.
              </p>
            </div>

            <div className="mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {CARE.map((item) => (
                <article
                  key={item.title}
                  className="border-t border-navy/10 pt-5"
                >
                  <h3 className="font-display text-lg font-semibold text-navy">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                    {item.body}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="portals" className="bg-mint">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-24">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <div className="max-w-2xl">
                <p className="text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-teal-deep">
                  Inside the portal
                </p>
                <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-navy sm:text-[2.4rem]">
                  Five workspaces, one clinic record
                </h2>
                <p className="mt-4 text-base leading-relaxed text-ink-soft">
                  Patients register themselves. Reception, doctors, pharmacy,
                  and the lab get their own workspace, provisioned by clinic
                  administration.
                </p>
              </div>
              <Link
                href="/login"
                className="inline-flex min-h-11 items-center justify-center rounded-full border border-navy/20 bg-white px-5 py-2.5 text-sm font-semibold text-navy transition hover:border-navy/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-2 focus-visible:ring-offset-mint"
              >
                Sign in to your workspace
              </Link>
            </div>

            <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {CLINIC_ROLES.map((role) => (
                <li
                  key={role.name}
                  className="rounded-2xl border border-navy/10 bg-white/70 p-5 transition hover:border-teal/40 hover:bg-white"
                >
                  <div className="flex items-center gap-2">
                    <Tick className="h-4 w-4 text-teal" />
                    <h3 className="font-display text-sm font-semibold uppercase tracking-[0.12em] text-navy">
                      {role.name}
                    </h3>
                  </div>
                  <p className="mt-2.5 text-sm leading-relaxed text-ink-soft">
                    {role.summary}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className="bg-navy text-white/75">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-12 sm:px-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-sm">
            <Wordmark tone="light" />
            <p className="mt-4 text-sm leading-relaxed">
              Comprehensive family care, online and in clinic. Your Health, Our
              Priority.
            </p>
          </div>

          <div className="flex flex-wrap gap-x-12 gap-y-6 text-sm">
            <div>
              <p className="text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-teal-soft">
                Patients
              </p>
              <ul className="mt-3 space-y-2">
                <li>
                  <Link href="/signup" className="hover:text-white">
                    Create an account
                  </Link>
                </li>
                <li>
                  <Link href="/login" className="hover:text-white">
                    Sign in
                  </Link>
                </li>
              </ul>
            </div>
            <div>
              <p className="text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-teal-soft">
                Clinic
              </p>
              <ul className="mt-3 space-y-2">
                <li>
                  <a href="#care" className="hover:text-white">
                    Care
                  </a>
                </li>
                <li>
                  <a href="#doctors" className="hover:text-white">
                    Our doctors
                  </a>
                </li>
                <li>
                  <Link
                    href="/api/health"
                    prefetch={false}
                    className="hover:text-white"
                  >
                    System health
                  </Link>
                </li>
              </ul>
            </div>
          </div>
        </div>
        <div className="border-t border-white/10">
          <div className="mx-auto max-w-6xl px-4 py-5 text-xs text-white/50 sm:px-6">
            Soul Care Clinic · Appointment, consultation, pharmacy, and lab
            coordination.
          </div>
        </div>
      </footer>
    </div>
  );
}
