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

// The schedule keeps recent history plus everything upcoming, so the whole
// slot archive is never serialized into the page.
const SLOT_LOOKBACK_DAYS = 30;
const SLOT_FETCH_LIMIT = 500;
const PROFILE_FETCH_LIMIT = 1000;
const SLOTS_LOAD_ERROR = "Unable to load doctor schedules right now.";
const ROWS_SKIPPED_ERROR =
  "Some schedule records could not be read and are not shown. Please refresh or contact support.";
const SLOTS_TRUNCATED_ERROR = `Showing the ${SLOT_FETCH_LIMIT} most recent slots from the last ${SLOT_LOOKBACK_DAYS} days. Older slots are not listed.`;
const PROFILES_TRUNCATED_ERROR = `Showing the first ${PROFILE_FETCH_LIMIT} doctor and staff profiles. Some accounts are not listed.`;

export default async function AdminSlotsPage() {
  await requireRole(["admin"]);

  const profilesById = new Map<string, Profile>();
  const slots: Slot[] = [];
  const notices: string[] = [];
  let loadError: string | null = null;
  let skippedRows = 0;

  try {
    const supabase = await createClient();
    const lookbackStart = new Date(
      Date.now() - SLOT_LOOKBACK_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString();

    const slotsResult = await supabase
      .from("slots")
      .select(SLOT_SELECT_COLUMNS)
      .gte("ends_at", lookbackStart)
      .order("starts_at", { ascending: true })
      .limit(SLOT_FETCH_LIMIT);

    if (slotsResult.error) {
      loadError = SLOTS_LOAD_ERROR;
    } else {
      for (const row of slotsResult.data ?? []) {
        const parsed = slotSchema.safeParse(row);
        if (parsed.success) {
          slots.push(parsed.data);
        } else {
          skippedRows += 1;
        }
      }

      if ((slotsResult.data ?? []).length === SLOT_FETCH_LIMIT) {
        notices.push(SLOTS_TRUNCATED_ERROR);
      }

      // Doctors are needed for the create form, and any demoted owner still
      // referenced by a slot must stay resolvable so its rows remain labelable.
      const referencedIds = [...new Set(slots.map((slot) => slot.doctor_id))];
      const doctorsPromise = supabase
        .from("profiles")
        .select(PROFILE_SELECT_COLUMNS)
        .eq("role", "doctor")
        .order("full_name", { ascending: true })
        .limit(PROFILE_FETCH_LIMIT);
      const referencedPromise =
        referencedIds.length > 0
          ? supabase
              .from("profiles")
              .select(PROFILE_SELECT_COLUMNS)
              .in("id", referencedIds)
          : Promise.resolve({ data: [], error: null });

      const [doctorsResult, referencedResult] = await Promise.all([
        doctorsPromise,
        referencedPromise,
      ]);

      if (doctorsResult.error || referencedResult.error) {
        loadError = SLOTS_LOAD_ERROR;
      } else {
        if ((doctorsResult.data ?? []).length === PROFILE_FETCH_LIMIT) {
          notices.push(PROFILES_TRUNCATED_ERROR);
        }
        for (const row of [
          ...(doctorsResult.data ?? []),
          ...(referencedResult.data ?? []),
        ]) {
          const parsed = profileSchema.safeParse(row);
          if (parsed.success) {
            profilesById.set(parsed.data.id, parsed.data);
          } else {
            skippedRows += 1;
          }
        }
      }
    }
  } catch {
    loadError = SLOTS_LOAD_ERROR;
  }

  if (loadError === null && skippedRows > 0) {
    loadError = ROWS_SKIPPED_ERROR;
  }
  if (loadError === null && notices.length > 0) {
    loadError = notices.join(" ");
  }

  const allProfiles = [...profilesById.values()];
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
      loadError={loadError}
    />
  );
}
