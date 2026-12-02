import { PortalOverview } from "@/components/portal-shell";
import { requireRole } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function LabPortalPage() {
  const profile = await requireRole(["lab"]);

  return (
    <PortalOverview
      heading="Diagnostics Lab Workspace"
      summary="Role-gated laboratory workspace for managing ordered diagnostic tests, sample collection status, and private lab report uploads."
      profile={profile}
      modules={[
        {
          title: "Ordered Lab Tests",
          description:
            "Track incoming doctor test requests and update sample collection progress.",
          statusLabel: "Workspace Ready",
        },
        {
          title: "Private Report Uploads",
          description:
            "Attach PDF or image diagnostic reports into private clinic storage.",
          statusLabel: "Workspace Ready",
        },
      ]}
    />
  );
}
