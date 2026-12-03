import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { fetchOverviewMetrics } from "@/lib/admin/overview";

export const dynamic = "force-dynamic";

export default async function AdminPortalPage() {
  const profile = await requireRole(["admin"]);
  const metrics = await fetchOverviewMetrics();

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
          Signed in as Admin
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
          Clinic Administration Workspace
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
          Manage clinic staff roles, provision multi-doctor consultation slots,
          coordinate patient appointments, and monitor bookable slot capacity
          for every doctor.
        </p>
        <dl className="mt-5 grid gap-3 border-t border-slate-100 pt-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs font-medium text-slate-500">Account Name</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {profile.full_name}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Email</dt>
            <dd className="mt-0.5 break-all font-medium text-slate-900">
              {profile.email}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Access Scope</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              Admin Workspace
            </dd>
          </div>
        </dl>
      </section>

      {metrics.loadError ? (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          {metrics.loadError}
        </div>
      ) : null}

      <section
        aria-label="Live clinic metrics"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Active Doctors
          </p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">
            {metrics.activeDoctors}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {metrics.activeStaff} active clinic staff total
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Registered Patients
          </p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">
            {metrics.totalPatients}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {metrics.totalProfiles} total clinic accounts
          </p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-emerald-700">
            Bookable Slots
          </p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-emerald-900">
            {metrics.availableSlots}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Available slots that have not started yet
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Booked / Blocked
          </p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">
            {metrics.bookedSlots}{" "}
            <span className="text-lg font-normal text-slate-400">/</span>{" "}
            {metrics.blockedSlots}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Booked slots vs. admin-blocked slots (all dates)
          </p>
        </div>
      </section>

      <section
        aria-label="Admin workspaces"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
      >
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <span className="inline-flex items-center rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800 ring-1 ring-teal-200">
              Active Workspace
            </span>
            <h2 className="mt-3 text-base font-semibold text-slate-900">
              Appointment Coordination
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              Filter clinic-wide appointments, assign patients to available
              slots, and cancel or reschedule scheduled visits.
            </p>
          </div>
          <div className="mt-5">
            <Link
              href="/admin/appointments"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-teal-800"
            >
              Open Appointments
            </Link>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <span className="inline-flex items-center rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800 ring-1 ring-teal-200">
              Active Workspace
            </span>
            <h2 className="mt-3 text-base font-semibold text-slate-900">
              Doctor Slot Scheduling
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              Create single or interval consultation windows per doctor, and
              block, unblock, or remove unbooked slots.
            </p>
          </div>
          <div className="mt-5">
            <Link
              href="/admin/slots"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-teal-800"
            >
              Open Doctor Slots
            </Link>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <span className="inline-flex items-center rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800 ring-1 ring-teal-200">
              Active Workspace
            </span>
            <h2 className="mt-3 text-base font-semibold text-slate-900">
              Staff Role Management
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              Promote registered users to Doctor, Pharmacy, Lab, or Admin roles
              and manage doctor specialties and account status.
            </p>
          </div>
          <div className="mt-5">
            <Link
              href="/admin/staff"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
            >
              Manage Staff Roles
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
