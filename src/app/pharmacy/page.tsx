import { PharmacyQueueWorkspace } from "@/app/pharmacy/pharmacy-queue-workspace";
import { requireRole } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import {
  type PharmacyOrder,
  pharmacyOrderSchema,
  profileSchema,
  type Profile,
} from "@/lib/types/domain";

export const dynamic = "force-dynamic";

const QUEUE_PROFILE_SELECT_COLUMNS = "id, full_name, role";
const PHARMACY_ORDER_SELECT_COLUMNS =
  "id, appointment_id, patient_id, doctor_id, status, items, notes, updated_by, created_at, updated_at";

const queueProfileSchema = profileSchema.pick({
  id: true,
  full_name: true,
  role: true,
});

type QueueProfile = Pick<Profile, "id" | "full_name" | "role">;

const PHARMACY_LOAD_ERROR =
  "Unable to load the medication queue right now. Please refresh and try again.";
const ROWS_SKIPPED_NOTICE =
  "Some records could not be verified and are hidden. Please refresh or contact clinic support.";

export default async function PharmacyPortalPage() {
  const profile = await requireRole(["pharmacy"]);

  const orders: PharmacyOrder[] = [];
  const profiles: QueueProfile[] = [];

  let loadError: string | null = null;
  let skippedRows = 0;

  try {
    const supabase = await createClient();

    const ordersResult = await supabase
      .from("pharmacy_orders")
      .select(PHARMACY_ORDER_SELECT_COLUMNS)
      .order("created_at", { ascending: false });

    if (ordersResult.error) {
      loadError = PHARMACY_LOAD_ERROR;
    } else {
      for (const row of ordersResult.data ?? []) {
        const parsed = pharmacyOrderSchema.safeParse(row);
        if (parsed.success) {
          orders.push(parsed.data);
        } else {
          skippedRows += 1;
        }
      }

      if (orders.length > 0) {
        const profileIds = Array.from(
          new Set(orders.flatMap((order) => [order.patient_id, order.doctor_id])),
        );

        const profilesResult = await supabase
          .from("profiles")
          .select(QUEUE_PROFILE_SELECT_COLUMNS)
          .in("id", profileIds);

        if (profilesResult.error) {
          loadError = PHARMACY_LOAD_ERROR;
        } else {
          for (const row of profilesResult.data ?? []) {
            const parsed = queueProfileSchema.safeParse(row);
            if (parsed.success) {
              profiles.push(parsed.data);
            } else {
              skippedRows += 1;
            }
          }
        }
      }
    }
  } catch {
    loadError = PHARMACY_LOAD_ERROR;
  }

  if (skippedRows > 0) {
    console.error("[pharmacy:page] skipped invalid rows", {
      pharmacyId: profile.id,
      skippedRows,
    });
  }

  return (
    <PharmacyQueueWorkspace
      pharmacy={profile}
      orders={orders}
      profiles={profiles}
      loadError={loadError}
      skippedNotice={skippedRows > 0 ? ROWS_SKIPPED_NOTICE : null}
    />
  );
}
