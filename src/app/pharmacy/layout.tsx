import { PortalShell } from "@/components/portal-shell";
import { requireRole } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function PharmacyPortalLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const profile = await requireRole(["pharmacy"]);

  return (
    <PortalShell
      title="Pharmacy Portal"
      role="pharmacy"
      accent="emerald"
      profile={profile}
      navItems={[{ label: "Fulfillment queue", href: "/pharmacy" }]}
    >
      {children}
    </PortalShell>
  );
}
