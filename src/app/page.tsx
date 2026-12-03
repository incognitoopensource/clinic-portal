import Link from "next/link";

const CLINIC_ROLES = [
  {
    name: "Patient",
    summary: "Self-book open doctor slots and upload prior prescriptions.",
  },
  {
    name: "Admin",
    summary: "Manage multi-doctor availability slots and patient assignments.",
  },
  {
    name: "Doctor",
    summary: "Review patient history, record observations, and issue orders.",
  },
  {
    name: "Pharmacy",
    summary: "Prepare and track prescribed medication fulfillment.",
  },
  {
    name: "Lab",
    summary: "Collect samples, record test results, and attach lab reports.",
  },
] as const;

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center px-4 py-12 sm:px-6 sm:py-16">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
        <div className="inline-flex items-center gap-2 rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800 ring-1 ring-teal-200">
          Clinic Portal
        </div>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">
          Small Clinic Appointment &amp; Care Portal
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-slate-600">
          Unified workspace connecting patients, reception administration,
          doctors, pharmacy, and laboratory workflows backed by PostgreSQL Row
          Level Security and private clinical file storage.
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link
            href="/login"
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800"
          >
            Sign in to Portal
          </Link>
          <Link
            href="/signup"
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
          >
            Patient Sign Up
          </Link>
        </div>

        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {CLINIC_ROLES.map((role) => (
            <div
              key={role.name}
              className="rounded-xl border border-slate-200 bg-slate-50/60 p-4"
            >
              <h2 className="text-sm font-semibold text-slate-900">
                {role.name}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                {role.summary}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-6 text-sm text-slate-600">
          <span>
            Patients can register directly; staff portals are provisioned by
            clinic administration.
          </span>
          <Link
            href="/api/health"
            prefetch={false}
            className="font-medium text-teal-700 underline underline-offset-4 hover:text-teal-800"
          >
            Check /api/health
          </Link>
        </div>
      </div>
    </main>
  );
}
