import { PortalOverview } from "@/components/portal-shell";
import { requireRole } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function AdminPortalPage() {
  const profile = await requireRole(["admin"]);

  return (
    <PortalOverview
      heading="Clinic Administration Workspace"
      summary="Protected administrative shell for managing clinic staff roles, multi-doctor slot schedules, and reception patient assignments."
      profile={profile}
      modules={[
        {
          title: "Staff Role Management",
          description:
            "Promote and manage Doctor, Pharmacy, Lab, and Admin clinic accounts.",
          statusLabel: "Workspace Ready",
        },
        {
          title: "Doctor Slot Scheduling",
          description:
            "Create, block, and oversee consultation time windows across multiple doctors.",
          statusLabel: "Workspace Ready",
        },
        {
          title: "Patient Slot Assignments",
          description:
            "Assign walk-in or phone-booked patients to available doctor slots.",
          statusLabel: "Workspace Ready",
        },
      ]}
    />
  );
}
