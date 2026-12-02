import { SlotManager } from "@/components/admin/slot-manager";
import { requireRole } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import {
  type Profile,
  profileSchema,
  type Slot,
  slotSchema,
} from "@/lib/types/domain";

export const dynamic = "force-dynamic";

const PROFILE_SELECT_COLUMNS =
  "id, email, full_name, role, status, specialty, phone, created_at, updated_at";

const SLOT_SELECT_COLUMNS =
  "id, doctor_id, starts_at, ends_at, status, notes, created_by, created_at, updated_at";

function getTomorrowUtcDateString(): string {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return tomorrow.toISOString().slice(0, 10);
}

export default async function AdminSlotsPage() {
  await requireRole(["admin"]);

  const allProfiles: Profile[] = [];
  const slots: Slot[] = [];
  let loadError: string | null = null;

  try {
    const supabase = await createClient();
    const [profilesResult, slotsResult] = await Promise.all([
      supabase
        .from("profiles")
        .select(PROFILE_SELECT_COLUMNS)
        .order("full_name", { ascending: true }),
      supabase
        .from("slots")
        .select(SLOT_SELECT_COLUMNS)
        .order("starts_at", { ascending: true }),
    ]);

    if (profilesResult.error || slotsResult.error) {
      loadError = "Unable to load doctor schedules right now.";
    } else {
      for (const row of profilesResult.data ?? []) {
        const parsed = profileSchema.safeParse(row);
        if (parsed.success) {
          allProfiles.push(parsed.data);
        }
      }

      for (const row of slotsResult.data ?? []) {
        const parsed = slotSchema.safeParse(row);
        if (parsed.success) {
          slots.push(parsed.data);
        }
      }
    }
  } catch {
    loadError = "Unable to load doctor schedules right now.";
  }

  const referencedDoctorIds = new Set(slots.map((slot) => slot.doctor_id));
  const doctorDirectory = allProfiles.filter(
    (profile) =>
      profile.role === "doctor" || referencedDoctorIds.has(profile.id),
  );
  const activeDoctors = doctorDirectory.filter(
    (doctor) => doctor.role === "doctor" && doctor.status === "active",
  );

  return (
    <SlotManager
      activeDoctors={activeDoctors}
      doctorDirectory={doctorDirectory}
      initialSlots={slots}
      defaultDate={getTomorrowUtcDateString()}
      loadError={loadError}
    />
  );
}
