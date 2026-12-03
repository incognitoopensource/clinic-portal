import Link from "next/link";
import { LogoMark } from "@/components/brand";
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
  teal: "bg-teal/10 text-teal-deep ring-teal/25",
  slate: "bg-navy/5 text-navy ring-navy/15",
  indigo: "bg-navy/10 text-navy ring-navy/20",
  emerald: "bg-teal/10 text-teal-deep ring-teal/25",
  amber: "bg-sand/40 text-[#8a6337] ring-sand",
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
    <div className="min-h-screen overflow-x-hidden bg-mint text-ink">
      <header className="sticky top-0 z-30 border-b border-navy/10 bg-white/90 backdrop-blur">
        <div className="mx-auto max-w-6xl px-4 py-2 sm:px-6 sm:py-3">
          <div className="flex items-center justify-between gap-2 sm:gap-3">
            <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
              <Link
                href={homePath}
                className="flex min-w-0 items-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2 sm:gap-2.5"
              >
                <LogoMark className="h-8 w-8 shrink-0" />
                <span className="hidden font-display text-sm font-semibold tracking-tight text-navy sm:inline">
                  Soul Care Clinic
                </span>
                <span
                  aria-hidden="true"
                  className="hidden h-4 w-px bg-navy/15 sm:inline-block"
                />
                <span className="truncate font-display text-sm font-semibold tracking-tight text-navy transition hover:text-teal-deep sm:text-base">
                  {title}
                </span>
              </Link>
              <span
                className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${badgeClasses}`}
              >
                {roleLabel}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-3">
              {/* The account block is desktop-only: on a phone the compact
                  header keeps the title, role, and sign-out above the fold,
                  and each portal repeats the signed-in identity in its body. */}
              <div className="hidden min-w-0 text-right sm:block">
                <p className="truncate text-sm font-medium text-navy">
                  {profile.full_name}
                </p>
                <p className="truncate text-xs text-ink-soft">
                  {profile.specialty
                    ? `${profile.specialty} · ${profile.email}`
                    : profile.email}
                </p>
              </div>
              <form action={signOutAction}>
                <button
                  type="submit"
                  className="inline-flex items-center justify-center rounded-full border border-navy/15 bg-white px-3 py-1.5 text-xs font-semibold text-navy transition hover:bg-mint focus:outline-none focus:ring-2 focus:ring-teal focus:ring-offset-1 sm:px-3.5"
                >
                  Sign out
                </button>
              </form>
            </div>
          </div>

          {navItems.length > 0 ? (
            <nav
              aria-label="Portal navigation"
              className="no-scrollbar -mx-4 mt-2 flex items-center gap-1 overflow-x-auto overscroll-x-contain border-t border-navy/10 px-4 pt-2 sm:mx-0 sm:mt-3 sm:flex-wrap sm:gap-2 sm:overflow-visible sm:px-0 sm:pt-2.5"
            >
              {navItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full bg-mint px-2.5 py-1.5 text-xs font-medium text-ink transition hover:bg-mint-deep hover:text-navy sm:min-h-0 sm:px-3"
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
