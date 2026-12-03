import { PortalShell } from "@/components/portal-shell";
import { requireRole } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function AdminPortalLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const profile = await requireRole(["admin"]);

  return (
    <PortalShell
      title="Admin Portal"
      role="admin"
      accent="slate"
      profile={profile}
      navItems={[
        { label: "Overview", href: "/admin" },
        { label: "Appointments", href: "/admin/appointments" },
        { label: "Doctor Slots", href: "/admin/slots" },
        { label: "Staff Roles", href: "/admin/staff" },
      ]}
    >
      {children}
    </PortalShell>
  );
}
