import { PortalOverview } from "@/components/portal-shell";
import { requireRole } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function DoctorPortalPage() {
  const profile = await requireRole(["doctor"]);

  return (
    <PortalOverview
      heading={`Consultation Workspace · ${profile.full_name}`}
      summary="Doctor-scoped workspace filtered strictly to appointments and clinical orders assigned to your doctor profile."
      profile={profile}
      modules={[
        {
          title: "Appointment Queue",
          description:
            "View scheduled consultations scoped to your doctor ID and start visits.",
          statusLabel: "Workspace Ready",
        },
        {
          title: "Prior Rx & Observations",
          description:
            "Inspect patient-uploaded prescriptions via signed URLs and save clinical notes.",
          statusLabel: "Workspace Ready",
        },
        {
          title: "Medication & Lab Orders",
          description:
            "Issue structured prescriptions to pharmacy and diagnostic orders to the lab.",
          statusLabel: "Workspace Ready",
        },
      ]}
    />
  );
}
