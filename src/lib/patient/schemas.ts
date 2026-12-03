import { z } from "zod";

export const bookSlotInputSchema = z.object({
  slotId: z.string().uuid("Select a valid available slot."),
  reasonForVisit: z
    .string()
    .trim()
    .min(1, "Please describe your reason for visit.")
    .max(500, "Reason for visit must be 500 characters or fewer."),
  medicalHistory: z
    .string()
    .trim()
    .max(2000, "Medical history must be 2000 characters or fewer.")
    .nullish()
    .transform((value) => (value && value.length > 0 ? value : null)),
});

export type BookSlotInput = z.input<typeof bookSlotInputSchema>;

export const cancelAppointmentInputSchema = z.object({
  appointmentId: z.string().uuid("Select a valid appointment."),
});

export type CancelAppointmentInput = z.input<
  typeof cancelAppointmentInputSchema
>;
