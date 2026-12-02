import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface OverviewMetrics {
  totalProfiles: number;
  activeDoctors: number;
  activeStaff: number;
  totalPatients: number;
  availableSlots: number;
  bookedSlots: number;
  blockedSlots: number;
  loadError: string | null;
}

async function fetchOverviewMetrics(): Promise<OverviewMetrics> {
  try {
    const supabase = await createClient();
    const [profilesResult, slotsResult] = await Promise.all([
      supabase.from("profiles").select("id, role, status"),
      supabase.from("slots").select("id, status"),
    ]);

    if (profilesResult.error || slotsResult.error) {
      return {
        totalProfiles: 0,
        activeDoctors: 0,
        activeStaff: 0,
        totalPatients: 0,
        availableSlots: 0,
        bookedSlots: 0,
        blockedSlots: 0,
        loadError:
          "Unable to load live clinic metrics right now. You can still open Staff Roles or Doctor Slots directly.",
      };
    }

    const profiles = profilesResult.data ?? [];
    const slots = slotsResult.data ?? [];

    const activeDoctors = profiles.filter(
      (p) => p.role === "doctor" && p.status === "active",
    ).length;
    const activeStaff = profiles.filter(
      (p) => p.role !== "patient" && p.status === "active",
    ).length;
    const totalPatients = profiles.filter((p) => p.role === "patient").length;

    const availableSlots = slots.filter((s) => s.status === "available").length;
    const bookedSlots = slots.filter((s) => s.status === "booked").length;
    const blockedSlots = slots.filter((s) => s.status === "blocked").length;

    return {
      totalProfiles: profiles.length,
      activeDoctors,
      activeStaff,
      totalPatients,
      availableSlots,
      bookedSlots,
      blockedSlots,
      loadError: null,
    };
  } catch {
    return {
      totalProfiles: 0,
      activeDoctors: 0,
      activeStaff: 0,
      totalPatients: 0,
      availableSlots: 0,
      bookedSlots: 0,
      blockedSlots: 0,
      loadError:
        "Unable to load live clinic metrics right now. You can still open Staff Roles or Doctor Slots directly.",
    };
  }
}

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
          and monitor live slot capacity across all departments.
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
            Available Slots
          </p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-emerald-900">
            {metrics.availableSlots}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Ready for patient or admin booking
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
            Active bookings vs. held slots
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
              className="inline-flex items-center justify-center rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-teal-800"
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
              className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
            >
              Manage Staff Roles
            </Link>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:col-span-2 lg:col-span-1">
          <div>
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
              Next Story (2.2)
            </span>
            <h2 className="mt-3 text-base font-semibold text-slate-900">
              Patient Slot Assignments
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              Assign walk-in or phone-booked patients to available doctor slots
              and manage appointment rescheduling.
            </p>
          </div>
          <p className="mt-5 text-xs font-medium text-slate-500">
            Requires active doctors and available slots first.
          </p>
        </div>
      </section>
    </div>
  );
}
