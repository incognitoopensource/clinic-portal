import { z } from "zod";
import {
  profileStatusSchema,
  userRoleSchema,
} from "@/lib/types/domain";

export const SLOT_MODES = ["single", "interval"] as const;
export const slotModeSchema = z.enum(SLOT_MODES);
export type SlotMode = z.infer<typeof slotModeSchema>;

export const SLOT_INTERVAL_OPTIONS = [15, 20, 30, 45, 60] as const;
export type SlotIntervalMinutes = (typeof SLOT_INTERVAL_OPTIONS)[number];

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function isValidCalendarDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = value.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return (
    utcDate.getUTCFullYear() === year &&
    utcDate.getUTCMonth() === month - 1 &&
    utcDate.getUTCDate() === day
  );
}

export const updateStaffProfileSchema = z.object({
  profileId: z.string().uuid("Select a valid staff profile."),
  role: userRoleSchema,
  status: profileStatusSchema,
  // The values the editor loaded the row with. Supplying them lets the write
  // reject a draft that went stale while another admin changed the row,
  // instead of silently reverting that change.
  expectedRole: userRoleSchema.optional(),
  expectedStatus: profileStatusSchema.optional(),
  specialty: z
    .string()
    .trim()
    .max(120, "Specialty must be 120 characters or fewer.")
    .nullish()
    // `undefined` means "leave the stored specialty untouched"; an empty
    // string or explicit `null` clears it. Never widen `undefined` to `null`.
    .transform((value) => {
      if (value === undefined) {
        return undefined;
      }
      if (value === null) {
        return null;
      }
      return value.length > 0 ? value : null;
    }),
});

export type UpdateStaffProfileInput = z.input<typeof updateStaffProfileSchema>;

export const createDoctorSlotsSchema = z
  .object({
    doctorId: z.string().uuid("Select an active doctor."),
    date: z
      .string()
      .trim()
      .refine(isValidCalendarDate, "Enter a valid calendar date (YYYY-MM-DD)."),
    startTime: z
      .string()
      .trim()
      .regex(TIME_PATTERN, "Enter a valid start time (HH:MM)."),
    endTime: z
      .string()
      .trim()
      .regex(TIME_PATTERN, "Enter a valid end time (HH:MM)."),
    mode: slotModeSchema.default("interval"),
    intervalMinutes: z.coerce
      .number()
      .int("Slot interval must be a whole number of minutes.")
      .refine(
        (value): value is SlotIntervalMinutes =>
          (SLOT_INTERVAL_OPTIONS as readonly number[]).includes(value),
        "Interval must be 15, 20, 30, 45, or 60 minutes.",
      )
      .optional(),
    // Required: a missing offset must fail loudly instead of silently
    // writing UTC slots for a non-UTC clinic.
    timezoneOffsetMinutes: z.coerce
      .number({ error: "Timezone offset is required." })
      .int("Timezone offset must be an integer number of minutes.")
      .min(-840, "Timezone offset is out of range.")
      .max(840, "Timezone offset is out of range."),
    notes: z
      .string()
      .trim()
      .max(240, "Notes must be 240 characters or fewer.")
      .nullish()
      .transform((value) => (value && value.length > 0 ? value : null)),
  })
  .superRefine((data, ctx) => {
    if (data.mode === "interval" && data.intervalMinutes === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["intervalMinutes"],
        message: "Select a slot interval (15, 20, 30, 45, or 60 minutes).",
      });
    }
  });

export type CreateDoctorSlotsInput = z.input<typeof createDoctorSlotsSchema>;

export const slotMutationSchema = z.object({
  slotId: z.string().uuid("Select a valid slot."),
});

export type SlotMutationInput = z.input<typeof slotMutationSchema>;

// The schema has no dedicated reception-note column, so the optional note is
// stored in `appointments.reason_for_visit` (already visible to the doctor).
const receptionNoteSchema = z
  .string()
  .trim()
  .max(500, "Reception note must be 500 characters or fewer.")
  .nullish()
  .transform((value) => (value && value.length > 0 ? value : null));

export const assignAppointmentSchema = z.object({
  slotId: z.string().uuid("Select an available slot."),
  patientId: z.string().uuid("Select an active patient."),
  note: receptionNoteSchema,
});

export type AssignAppointmentInput = z.input<typeof assignAppointmentSchema>;

export const cancelAppointmentSchema = z.object({
  appointmentId: z.string().uuid("Select a valid appointment."),
});

export type CancelAppointmentInput = z.input<typeof cancelAppointmentSchema>;

export const rescheduleAppointmentSchema = z.object({
  appointmentId: z.string().uuid("Select a valid appointment."),
  slotId: z.string().uuid("Select an available slot."),
});

export type RescheduleAppointmentInput = z.input<
  typeof rescheduleAppointmentSchema
>;
