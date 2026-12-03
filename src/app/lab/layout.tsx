import { PortalShell } from "@/components/portal-shell";
import { requireRole } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function LabPortalLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const profile = await requireRole(["lab"]);

  return (
    <PortalShell
      title="Diagnostics Lab Portal"
      role="lab"
      accent="amber"
      profile={profile}
      navItems={[{ label: "Test queue", href: "/lab" }]}
    >
      {children}
    </PortalShell>
  );
}
