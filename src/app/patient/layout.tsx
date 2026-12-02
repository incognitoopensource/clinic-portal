import { PortalShell } from "@/components/portal-shell";
import { requireRole } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function PatientPortalLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const profile = await requireRole(["patient"]);

  return (
    <PortalShell
      title="Patient Portal"
      role="patient"
      accent="teal"
      profile={profile}
      navItems={[{ label: "Overview", href: "/patient" }]}
    >
      {children}
    </PortalShell>
  );
}
