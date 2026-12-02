import { PortalOverview } from "@/components/portal-shell";
import { requireRole } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function PharmacyPortalPage() {
  const profile = await requireRole(["pharmacy"]);

  return (
    <PortalOverview
      heading="Pharmacy Fulfillment Workspace"
      summary="Role-gated pharmacy workspace for reviewing doctor medication orders and advancing fulfillment from pending to preparing to delivered."
      profile={profile}
      modules={[
        {
          title: "Incoming Prescriptions",
          description:
            "Review structured medicine line items, dosage, frequency, and duration.",
          statusLabel: "Workspace Ready",
        },
        {
          title: "Dispensing Workflow",
          description:
            "Track preparation and mark completed handoffs with audit timestamps.",
          statusLabel: "Workspace Ready",
        },
      ]}
    />
  );
}
