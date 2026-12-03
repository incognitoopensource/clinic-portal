import { z } from "zod";

export const MAX_DOCTOR_OBSERVATIONS_LENGTH = 4000;

export const startConsultationSchema = z.object({
  appointmentId: z.string().uuid("Select a valid appointment."),
});
export type StartConsultationInput = z.infer<typeof startConsultationSchema>;

export const saveObservationsSchema = z.object({
  appointmentId: z.string().uuid("Select a valid appointment."),
  doctorObservations: z
    .string()
    .trim()
    .max(
      MAX_DOCTOR_OBSERVATIONS_LENGTH,
      `Observations must be ${MAX_DOCTOR_OBSERVATIONS_LENGTH} characters or fewer.`,
    ),
});
export type SaveObservationsInput = z.infer<typeof saveObservationsSchema>;

export const completeConsultationSchema = z.object({
  appointmentId: z.string().uuid("Select a valid appointment."),
  doctorObservations: z
    .string()
    .trim()
    .max(
      MAX_DOCTOR_OBSERVATIONS_LENGTH,
      `Observations must be ${MAX_DOCTOR_OBSERVATIONS_LENGTH} characters or fewer.`,
    )
    .optional(),
});
export type CompleteConsultationInput = z.infer<
  typeof completeConsultationSchema
>;

export const getDoctorAttachmentSignedUrlSchema = z.object({
  attachmentId: z.string().uuid("Select a valid attachment."),
});
export type GetDoctorAttachmentSignedUrlInput = z.infer<
  typeof getDoctorAttachmentSignedUrlSchema
>;
