import { AppointmentManager } from "@/components/admin/appointment-manager";
import { requireRole } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import {
  type Appointment,
  appointmentSchema,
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

const APPOINTMENT_SELECT_COLUMNS =
  "id, slot_id, patient_id, doctor_id, status, reason_for_visit, medical_history, doctor_observations, booked_by, created_at, updated_at";

// Bounded like the slot console: the appointment archive, bookable capacity,
// and clinic directory are never serialized wholesale into the page.
const APPOINTMENT_FETCH_LIMIT = 500;
const SLOT_FETCH_LIMIT = 500;
const PROFILE_FETCH_LIMIT = 1000;

const APPOINTMENTS_LOAD_ERROR =
  "Unable to load clinic appointments right now.";
const ROWS_SKIPPED_ERROR =
  "Some appointment records could not be read and are not shown. Please refresh or contact support.";
const APPOINTMENTS_TRUNCATED_ERROR = `Showing the ${APPOINTMENT_FETCH_LIMIT} most recent appointments. Older appointments are not listed.`;
const SLOTS_TRUNCATED_ERROR = `Showing the first ${SLOT_FETCH_LIMIT} upcoming available slots. Some assignment choices are not listed.`;
const PROFILES_TRUNCATED_ERROR = `Showing the first ${PROFILE_FETCH_LIMIT} clinic profiles. Some accounts are not listed.`;

export default async function AdminAppointmentsPage() {
  await requireRole(["admin"]);

  const appointments: Appointment[] = [];
  const slotsById = new Map<string, Slot>();
  const availableSlots: Slot[] = [];
  const profiles: Profile[] = [];
  const notices: string[] = [];
  let loadError: string | null = null;
  let skippedRows = 0;

  try {
    const supabase = await createClient();
    const nowIso = new Date().toISOString();

    const appointmentsResult = await supabase
      .from("appointments")
      .select(APPOINTMENT_SELECT_COLUMNS)
      .order("created_at", { ascending: false })
      .limit(APPOINTMENT_FETCH_LIMIT);

    if (appointmentsResult.error) {
      loadError = APPOINTMENTS_LOAD_ERROR;
    } else {
      const appointmentRows = appointmentsResult.data ?? [];
      for (const row of appointmentRows) {
        const parsed = appointmentSchema.safeParse(row);
        if (parsed.success) {
          appointments.push(parsed.data);
        } else {
          skippedRows += 1;
        }
      }

      if (appointmentRows.length === APPOINTMENT_FETCH_LIMIT) {
        notices.push(APPOINTMENTS_TRUNCATED_ERROR);
      }

      const referencedSlotIds = [
        ...new Set(appointments.map((appointment) => appointment.slot_id)),
      ];

      const [referencedSlotsResult, availableSlotsResult, profilesResult] =
        await Promise.all([
          referencedSlotIds.length > 0
            ? supabase
                .from("slots")
                .select(SLOT_SELECT_COLUMNS)
                .in("id", referencedSlotIds)
            : Promise.resolve({ data: [], error: null }),
          supabase
            .from("slots")
            .select(SLOT_SELECT_COLUMNS)
            .eq("status", "available")
            .gt("starts_at", nowIso)
            .order("starts_at", { ascending: true })
            .limit(SLOT_FETCH_LIMIT),
          supabase
            .from("profiles")
            .select(PROFILE_SELECT_COLUMNS)
            .order("full_name", { ascending: true })
            .limit(PROFILE_FETCH_LIMIT),
        ]);

      if (
        referencedSlotsResult.error ||
        availableSlotsResult.error ||
        profilesResult.error
      ) {
        loadError = APPOINTMENTS_LOAD_ERROR;
      } else {
        for (const row of referencedSlotsResult.data ?? []) {
          const parsed = slotSchema.safeParse(row);
          if (parsed.success) {
            slotsById.set(parsed.data.id, parsed.data);
          } else {
            skippedRows += 1;
          }
        }

        const availableRows = availableSlotsResult.data ?? [];
        if (availableRows.length === SLOT_FETCH_LIMIT) {
          notices.push(SLOTS_TRUNCATED_ERROR);
        }
        for (const row of availableRows) {
          const parsed = slotSchema.safeParse(row);
          if (parsed.success) {
            availableSlots.push(parsed.data);
            slotsById.set(parsed.data.id, parsed.data);
          } else {
            skippedRows += 1;
          }
        }

        const profileRows = profilesResult.data ?? [];
        if (profileRows.length === PROFILE_FETCH_LIMIT) {
          notices.push(PROFILES_TRUNCATED_ERROR);
        }
        for (const row of profileRows) {
          const parsed = profileSchema.safeParse(row);
          if (parsed.success) {
            profiles.push(parsed.data);
          } else {
            skippedRows += 1;
          }
        }
      }
    }
  } catch {
    loadError = APPOINTMENTS_LOAD_ERROR;
  }

  if (loadError === null && skippedRows > 0) {
    loadError = ROWS_SKIPPED_ERROR;
  }
  if (loadError === null && notices.length > 0) {
    loadError = notices.join(" ");
  }

  return (
    <AppointmentManager
      initialAppointments={appointments}
      initialSlots={[...slotsById.values()]}
      availableSlots={availableSlots}
      profiles={profiles}
      loadError={loadError}
    />
  );
}
