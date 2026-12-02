import Link from "next/link";
import { signOutAction } from "@/lib/auth/actions";
import {
  type Profile,
  ROLE_HOME_PATHS,
  type UserRole,
} from "@/lib/types/domain";

export interface PortalNavItem {
  label: string;
  href: string;
}

export type PortalAccent = "teal" | "slate" | "indigo" | "emerald" | "amber";

const ACCENT_BADGE_CLASSES: Record<PortalAccent, string> = {
  teal: "bg-teal-50 text-teal-800 ring-teal-200",
  slate: "bg-slate-100 text-slate-800 ring-slate-300",
  indigo: "bg-indigo-50 text-indigo-800 ring-indigo-200",
  emerald: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
};

const ROLE_LABELS: Record<UserRole, string> = {
  patient: "Patient",
  admin: "Admin",
  doctor: "Doctor",
  pharmacy: "Pharmacy",
  lab: "Lab",
};

export interface PortalShellProps {
  title: string;
  role: UserRole;
  accent: PortalAccent;
  profile: Pick<Profile, "full_name" | "email" | "role" | "specialty">;
  navItems: readonly PortalNavItem[];
  children: React.ReactNode;
}

export function PortalShell({
  title,
  role,
  accent,
  profile,
  navItems,
  children,
}: PortalShellProps) {
  const badgeClasses = ACCENT_BADGE_CLASSES[accent];
  const roleLabel = ROLE_LABELS[role];
  const homePath = ROLE_HOME_PATHS[role];

  return (
    <div className="min-h-screen overflow-x-hidden bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-3.5 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              <Link
                href={homePath}
                className="text-base font-semibold tracking-tight text-slate-900 hover:text-teal-800 sm:text-lg"
              >
                {title}
              </Link>
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${badgeClasses}`}
              >
                {roleLabel}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 text-left sm:text-right">
                <p className="truncate text-sm font-medium text-slate-900">
                  {profile.full_name}
                </p>
                <p className="truncate text-xs text-slate-500">
                  {profile.specialty
                    ? `${profile.specialty} · ${profile.email}`
                    : profile.email}
                </p>
              </div>
              <form action={signOutAction}>
                <button
                  type="submit"
                  className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:ring-offset-1"
                >
                  Sign out
                </button>
              </form>
            </div>
          </div>

          {navItems.length > 0 ? (
            <nav
              aria-label="Portal navigation"
              className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5"
            >
              {navItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="inline-flex items-center rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-800 transition hover:bg-slate-200"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          ) : null}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}

export interface PortalOverviewModule {
  title: string;
  description: string;
  statusLabel: string;
}

interface PortalOverviewProps {
  heading: string;
  summary: string;
  profile: Pick<Profile, "full_name" | "email" | "role" | "specialty">;
  modules: readonly PortalOverviewModule[];
}

export function PortalOverview({
  heading,
  summary,
  profile,
  modules,
}: PortalOverviewProps) {
  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
          Signed in as {ROLE_LABELS[profile.role]}
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
          {heading}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
          {summary}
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
            <dt className="text-xs font-medium text-slate-500">
              {profile.specialty ? "Specialty" : "Access Scope"}
            </dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {profile.specialty ?? `${ROLE_LABELS[profile.role]} Workspace`}
            </dd>
          </div>
        </dl>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {modules.map((mod) => (
          <div
            key={mod.title}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
              {mod.statusLabel}
            </span>
            <h2 className="mt-3 text-base font-semibold text-slate-900">
              {mod.title}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              {mod.description}
            </p>
          </div>
        ))}
      </section>
    </div>
  );
}
