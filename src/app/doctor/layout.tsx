import { PortalShell } from "@/components/portal-shell";
import { requireRole } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function DoctorPortalLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const profile = await requireRole(["doctor"]);

  return (
    <PortalShell
      title="Doctor Portal"
      role="doctor"
      accent="indigo"
      profile={profile}
      navItems={[{ label: "Overview", href: "/doctor" }]}
    >
      {children}
    </PortalShell>
  );
}
