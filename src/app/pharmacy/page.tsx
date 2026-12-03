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

const QUEUE_FETCH_LIMIT = 500;

const queueProfileSchema = profileSchema.pick({
  id: true,
  full_name: true,
  role: true,
});

type QueueProfile = Pick<Profile, "id" | "full_name" | "role">;

const PHARMACY_LOAD_ERROR =
  "Unable to load the medication queue right now. Please refresh and try again.";
const QUEUE_UNREADABLE_ERROR =
  "The medication queue could not be read right now. Please refresh and try again.";
const ORDERS_SKIPPED_NOTICE =
  "Some records could not be verified and are hidden. Please refresh or contact clinic support.";
const PROFILE_NAMES_SKIPPED_NOTICE =
  "Some patient or doctor names could not be verified. Those orders still show Unknown patient or Unknown doctor.";
const PROFILE_NAMES_UNAVAILABLE_NOTICE =
  "Patient and doctor names are unavailable right now. Orders still appear below, but names show as Unknown patient or Unknown doctor.";
const QUEUE_TRUNCATED_NOTICE = `Showing the first ${QUEUE_FETCH_LIMIT} medication orders. Older orders may not appear in this view.`;

export default async function PharmacyPortalPage() {
  const profile = await requireRole(["pharmacy"]);

  const orders: PharmacyOrder[] = [];
  const profiles: QueueProfile[] = [];

  let loadError: string | null = null;
  let skippedOrders = 0;
  let skippedProfiles = 0;
  let namesUnavailable = false;
  let truncatedResults = false;

  try {
    const supabase = await createClient();

    const ordersResult = await supabase
      .from("pharmacy_orders")
      .select(PHARMACY_ORDER_SELECT_COLUMNS)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .limit(QUEUE_FETCH_LIMIT);

    if (ordersResult.error) {
      loadError = PHARMACY_LOAD_ERROR;
    } else {
      const orderRows = ordersResult.data ?? [];
      truncatedResults = orderRows.length === QUEUE_FETCH_LIMIT;

      for (const row of orderRows) {
        const parsed = pharmacyOrderSchema.safeParse(row);
        if (parsed.success) {
          orders.push(parsed.data);
        } else {
          skippedOrders += 1;
        }
      }

      if (orders.length === 0) {
        if (skippedOrders > 0) {
          loadError = QUEUE_UNREADABLE_ERROR;
        }
      } else {
        const profileIds = Array.from(
          new Set(orders.flatMap((order) => [order.patient_id, order.doctor_id])),
        );

        const profilesResult = await supabase
          .from("profiles")
          .select(QUEUE_PROFILE_SELECT_COLUMNS)
          .in("id", profileIds);

        if (profilesResult.error) {
          namesUnavailable = true;
        } else {
          for (const row of profilesResult.data ?? []) {
            const parsed = queueProfileSchema.safeParse(row);
            if (parsed.success) {
              profiles.push(parsed.data);
            } else {
              skippedProfiles += 1;
            }
          }
        }
      }
    }
  } catch {
    loadError = PHARMACY_LOAD_ERROR;
  }

  if (skippedOrders > 0 || skippedProfiles > 0) {
    console.error("[pharmacy:page] skipped invalid rows", {
      pharmacyId: profile.id,
      skippedOrders,
      skippedProfiles,
    });
  }

  return (
    <PharmacyQueueWorkspace
      pharmacy={profile}
      orders={orders}
      profiles={profiles}
      loadError={loadError}
      skippedNotice={skippedOrders > 0 ? ORDERS_SKIPPED_NOTICE : null}
      namesNotice={
        namesUnavailable
          ? PROFILE_NAMES_UNAVAILABLE_NOTICE
          : skippedProfiles > 0
            ? PROFILE_NAMES_SKIPPED_NOTICE
            : null
      }
      truncationNotice={truncatedResults ? QUEUE_TRUNCATED_NOTICE : null}
    />
  );
}
