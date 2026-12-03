import { LabQueueWorkspace } from "@/app/lab/lab-queue-workspace";
import { requireRole } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import {
  type LabOrder,
  labOrderSchema,
  profileSchema,
  type Profile,
} from "@/lib/types/domain";

export const dynamic = "force-dynamic";

const QUEUE_FETCH_LIMIT = 500;
const QUEUE_PROFILE_SELECT_COLUMNS = "id, full_name, role";
export const LAB_ORDER_SELECT_COLUMNS =
  "id, appointment_id, patient_id, doctor_id, test_name, status, clinical_notes, result_notes, report_storage_path, report_file_name, report_mime_type, updated_by, created_at, updated_at";

const queueProfileSchema = profileSchema.pick({
  id: true,
  full_name: true,
  role: true,
});

type QueueProfile = Pick<Profile, "id" | "full_name" | "role">;

const LAB_LOAD_ERROR =
  "Unable to load the test queue right now. Please refresh and try again.";
const ROWS_SKIPPED_NOTICE =
  "Some records could not be verified and are hidden. Please refresh or contact clinic support.";
const PROFILES_SKIPPED_NOTICE =
  "Some patient or doctor names could not be verified. Orders are shown with placeholder names.";
const NAMES_UNAVAILABLE_NOTICE =
  "Patient and doctor names are unavailable right now. Orders are shown without names.";
const TRUNCATED_NOTICE = `Showing the ${QUEUE_FETCH_LIMIT} most recent test orders. Older orders are not displayed.`;

export default async function LabPortalPage() {
  const profile = await requireRole(["lab"]);

  const orders: LabOrder[] = [];
  const profiles: QueueProfile[] = [];

  let loadError: string | null = null;
  let skippedOrders = 0;
  let skippedProfiles = 0;
  let profileNotice: string | null = null;
  let truncatedNotice: string | null = null;

  try {
    const supabase = await createClient();

    const ordersResult = await supabase
      .from("lab_orders")
      .select(LAB_ORDER_SELECT_COLUMNS)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .limit(QUEUE_FETCH_LIMIT);

    if (ordersResult.error) {
      loadError = LAB_LOAD_ERROR;
    } else {
      const rows = ordersResult.data ?? [];

      for (const row of rows) {
        const parsed = labOrderSchema.safeParse(row);
        if (parsed.success) {
          orders.push(parsed.data);
        } else {
          skippedOrders += 1;
        }
      }

      if (rows.length === QUEUE_FETCH_LIMIT) {
        truncatedNotice = TRUNCATED_NOTICE;
      }

      if (orders.length === 0 && skippedOrders > 0) {
        loadError = LAB_LOAD_ERROR;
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
          profileNotice = NAMES_UNAVAILABLE_NOTICE;
        } else {
          for (const row of profilesResult.data ?? []) {
            const parsed = queueProfileSchema.safeParse(row);
            if (parsed.success) {
              profiles.push(parsed.data);
            } else {
              skippedProfiles += 1;
            }
          }

          if (skippedProfiles > 0) {
            profileNotice = PROFILES_SKIPPED_NOTICE;
          }
        }
      }
    }
  } catch {
    loadError = LAB_LOAD_ERROR;
  }

  if (skippedOrders > 0 || skippedProfiles > 0) {
    console.error("[lab:page] skipped invalid rows", {
      labId: profile.id,
      skippedOrders,
      skippedProfiles,
    });
  }

  return (
    <LabQueueWorkspace
      lab={profile}
      orders={orders}
      profiles={profiles}
      loadError={loadError}
      skippedNotice={skippedOrders > 0 ? ROWS_SKIPPED_NOTICE : null}
      profileNotice={profileNotice}
      truncatedNotice={truncatedNotice}
    />
  );
}
