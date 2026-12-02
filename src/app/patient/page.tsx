import { PortalOverview } from "@/components/portal-shell";
import { requireRole } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function PatientPortalPage() {
  const profile = await requireRole(["patient"]);

  return (
    <PortalOverview
      heading={`Welcome, ${profile.full_name}`}
      summary="Your patient workspace isolates your appointments, prior prescriptions, medication orders, and diagnostic lab reports under your own authenticated profile."
      profile={profile}
      modules={[
        {
          title: "Appointment Booking",
          description:
            "Browse open doctor slots and book consultations atomically with instant confirmation.",
          statusLabel: "Workspace Ready",
        },
        {
          title: "Prior Prescriptions",
          description:
            "Upload prior prescriptions and clinical records into private encrypted storage.",
          statusLabel: "Workspace Ready",
        },
        {
          title: "Orders & Lab Reports",
          description:
            "Track prescribed pharmacy medications and download completed lab reports.",
          statusLabel: "Workspace Ready",
        },
      ]}
    />
  );
}
