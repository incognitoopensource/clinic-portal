import { z } from "zod";
import { medicationLineItemSchema } from "@/lib/types/domain";

export const MAX_DOCTOR_OBSERVATIONS_LENGTH = 4000;
export const MAX_LAB_TEST_NAME_LENGTH = 200;
export const MAX_ORDER_NOTES_LENGTH = 2000;
export const MAX_PHARMACY_ORDER_ITEMS = 50;

export const COMMON_LAB_TEST_PRESETS = [
  "Complete Blood Count (CBC)",
  "Lipid Panel",
  "Urinalysis",
  "Fasting Blood Sugar",
  "HbA1c",
  "Liver Function Test (LFT)",
  "Kidney Function Test (KFT)",
  "Thyroid Panel (TSH)",
] as const;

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

export const createPharmacyOrderSchema = z.object({
  appointmentId: z.string().uuid("Select a valid appointment."),
  items: z
    .array(medicationLineItemSchema)
    .min(1, "Add at least one medication.")
    .max(
      MAX_PHARMACY_ORDER_ITEMS,
      `You can add at most ${MAX_PHARMACY_ORDER_ITEMS} medications per order.`,
    ),
  notes: z
    .string()
    .trim()
    .max(
      MAX_ORDER_NOTES_LENGTH,
      `Notes must be ${MAX_ORDER_NOTES_LENGTH} characters or fewer.`,
    )
    .optional(),
});
export type CreatePharmacyOrderInput = z.infer<
  typeof createPharmacyOrderSchema
>;

export const createLabOrderSchema = z.object({
  appointmentId: z.string().uuid("Select a valid appointment."),
  testName: z
    .string()
    .trim()
    .min(1, "Test name is required.")
    .max(
      MAX_LAB_TEST_NAME_LENGTH,
      `Test name must be ${MAX_LAB_TEST_NAME_LENGTH} characters or fewer.`,
    ),
  clinicalNotes: z
    .string()
    .trim()
    .max(
      MAX_ORDER_NOTES_LENGTH,
      `Clinical notes must be ${MAX_ORDER_NOTES_LENGTH} characters or fewer.`,
    )
    .optional(),
});
export type CreateLabOrderInput = z.infer<typeof createLabOrderSchema>;

export const getDoctorLabReportSignedUrlSchema = z.object({
  labOrderId: z.string().uuid("Select a valid lab order."),
});
export type GetDoctorLabReportSignedUrlInput = z.infer<
  typeof getDoctorLabReportSignedUrlSchema
>;
