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

export const uploadPrescriptionInputSchema = z.object({
  appointmentId: z.string().uuid("Select a valid appointment."),
});

export type UploadPrescriptionInput = z.input<
  typeof uploadPrescriptionInputSchema
>;

export const deleteAttachmentInputSchema = z.object({
  attachmentId: z.string().uuid("Select a valid attachment."),
});

export type DeleteAttachmentInput = z.input<
  typeof deleteAttachmentInputSchema
>;

export const attachmentSignedUrlInputSchema = z.object({
  attachmentId: z.string().uuid("Select a valid attachment."),
});

export type AttachmentSignedUrlInput = z.input<
  typeof attachmentSignedUrlInputSchema
>;

export const labReportSignedUrlInputSchema = z.object({
  labOrderId: z.string().uuid("Select a valid lab order."),
});

export type LabReportSignedUrlInput = z.input<
  typeof labReportSignedUrlInputSchema
>;
