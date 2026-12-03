import { getLocalDateKey } from "@/lib/admin/date-display";
import {
  type Appointment,
  type AppointmentStatus,
  type Profile,
  type Slot,
} from "@/lib/types/domain";

export interface AppointmentListItem {
  appointment: Appointment;
  slot: Slot | null;
}

export interface AppointmentFilters {
  doctorId: string;
  date: string;
  status: AppointmentStatus | "all";
}

export const DEFAULT_APPOINTMENT_FILTERS: AppointmentFilters = {
  doctorId: "all",
  date: "",
  status: "all",
};

/**
 * Joins appointments to their referenced slot rows. A missing slot (for
 * example a row the reader cannot see) stays `null` instead of dropping the
 * appointment from the console.
 */
export function buildAppointmentListItems(
  appointments: readonly Appointment[],
  slots: readonly Slot[],
): AppointmentListItem[] {
  const slotsById = new Map(slots.map((slot) => [slot.id, slot]));
  return appointments.map((appointment) => ({
    appointment,
    slot: slotsById.get(appointment.slot_id) ?? null,
  }));
}

export function getAppointmentStatusCounts(
  items: readonly AppointmentListItem[],
): Record<AppointmentStatus, number> {
  const counts: Record<AppointmentStatus, number> = {
    scheduled: 0,
    in_progress: 0,
    completed: 0,
    cancelled: 0,
  };
  for (const item of items) {
    counts[item.appointment.status] += 1;
  }
  return counts;
}

/**
 * Chronological order by slot start. Appointments whose slot could not be
 * loaded sort last so they never hide rows that do have a time.
 */
export function sortAppointmentItems(
  items: readonly AppointmentListItem[],
): AppointmentListItem[] {
  return [...items].sort((a, b) => {
    const aStart = a.slot ? Date.parse(a.slot.starts_at) : Number.NaN;
    const bStart = b.slot ? Date.parse(b.slot.starts_at) : Number.NaN;
    const aMissing = Number.isNaN(aStart);
    const bMissing = Number.isNaN(bStart);

    if (aMissing && bMissing) {
      return a.appointment.created_at.localeCompare(b.appointment.created_at);
    }
    if (aMissing) {
      return 1;
    }
    if (bMissing) {
      return -1;
    }
    if (aStart === bStart) {
      return a.appointment.created_at.localeCompare(b.appointment.created_at);
    }
    return aStart - bStart;
  });
}

export function filterAppointmentItems(
  items: readonly AppointmentListItem[],
  filters: AppointmentFilters,
  useLocal: boolean,
): AppointmentListItem[] {
  const filtered = items.filter((item) => {
    if (
      filters.doctorId !== "all" &&
      item.appointment.doctor_id !== filters.doctorId
    ) {
      return false;
    }
    if (
      filters.status !== "all" &&
      item.appointment.status !== filters.status
    ) {
      return false;
    }
    if (filters.date) {
      if (!item.slot) {
        return false;
      }
      if (getLocalDateKey(item.slot.starts_at, useLocal) !== filters.date) {
        return false;
      }
    }
    return true;
  });

  return sortAppointmentItems(filtered);
}

/**
 * Available slots for one doctor, sorted by start time. `now` is optional
 * because pages already fetch only future slots; tests pass it to pin the
 * clock check.
 */
export function getAvailableSlotsForDoctor(
  slots: readonly Slot[],
  doctorId: string,
  now?: number,
): Slot[] {
  if (!doctorId) {
    return [];
  }
  return slots
    .filter((slot) => {
      if (slot.doctor_id !== doctorId || slot.status !== "available") {
        return false;
      }
      if (now !== undefined && Date.parse(slot.starts_at) <= now) {
        return false;
      }
      return true;
    })
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
}

export function getActivePatients(profiles: readonly Profile[]): Profile[] {
  return profiles
    .filter((profile) => profile.role === "patient" && profile.status === "active")
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
}

/**
 * Filter options must keep a demoted or inactive owner labelable, while the
 * assignment form is limited to active doctors (`AD-5`).
 */
export function getDoctorDirectory(
  profiles: readonly Profile[],
  referencedDoctorIds: Iterable<string>,
): Profile[] {
  const referenced = new Set(referencedDoctorIds);
  return profiles
    .filter(
      (profile) => profile.role === "doctor" || referenced.has(profile.id),
    )
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
}

export function getActiveDoctors(profiles: readonly Profile[]): Profile[] {
  return profiles
    .filter((profile) => profile.role === "doctor" && profile.status === "active")
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
}
