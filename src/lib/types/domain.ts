import { z } from "zod";

export const USER_ROLES = [
  "patient",
  "admin",
  "doctor",
  "pharmacy",
  "lab",
] as const;

export const userRoleSchema = z.enum(USER_ROLES);
export type UserRole = z.infer<typeof userRoleSchema>;

export const ROLE_HOME_PATHS: Record<UserRole, string> = {
  patient: "/patient",
  admin: "/admin",
  doctor: "/doctor",
  pharmacy: "/pharmacy",
  lab: "/lab",
};

export const PROFILE_STATUSES = ["active", "inactive"] as const;
export const profileStatusSchema = z.enum(PROFILE_STATUSES);
export type ProfileStatus = z.infer<typeof profileStatusSchema>;

export const SLOT_STATUSES = ["available", "booked", "blocked"] as const;
export const slotStatusSchema = z.enum(SLOT_STATUSES);
export type SlotStatus = z.infer<typeof slotStatusSchema>;

export const APPOINTMENT_STATUSES = [
  "scheduled",
  "in_progress",
  "completed",
  "cancelled",
] as const;
export const appointmentStatusSchema = z.enum(APPOINTMENT_STATUSES);
export type AppointmentStatus = z.infer<typeof appointmentStatusSchema>;

export const PHARMACY_ORDER_STATUSES = [
  "pending",
  "preparing",
  "delivered",
] as const;
export const pharmacyOrderStatusSchema = z.enum(PHARMACY_ORDER_STATUSES);
export type PharmacyOrderStatus = z.infer<typeof pharmacyOrderStatusSchema>;

export const LAB_ORDER_STATUSES = [
  "ordered",
  "sample_collected",
  "completed",
] as const;
export const labOrderStatusSchema = z.enum(LAB_ORDER_STATUSES);
export type LabOrderStatus = z.infer<typeof labOrderStatusSchema>;

export const APPOINTMENT_TRANSITIONS: Record<
  AppointmentStatus,
  readonly AppointmentStatus[]
> = {
  scheduled: ["in_progress", "cancelled"],
  in_progress: ["completed"],
  completed: [],
  cancelled: [],
};

export const PHARMACY_ORDER_TRANSITIONS: Record<
  PharmacyOrderStatus,
  readonly PharmacyOrderStatus[]
> = {
  pending: ["preparing"],
  preparing: ["delivered"],
  delivered: [],
};

export const LAB_ORDER_TRANSITIONS: Record<
  LabOrderStatus,
  readonly LabOrderStatus[]
> = {
  ordered: ["sample_collected"],
  sample_collected: ["completed"],
  completed: [],
};

export function canTransitionAppointmentStatus(
  from: AppointmentStatus,
  to: AppointmentStatus,
): boolean {
  return APPOINTMENT_TRANSITIONS[from].includes(to);
}

export function canTransitionPharmacyOrderStatus(
  from: PharmacyOrderStatus,
  to: PharmacyOrderStatus,
): boolean {
  return PHARMACY_ORDER_TRANSITIONS[from].includes(to);
}

export function canTransitionLabOrderStatus(
  from: LabOrderStatus,
  to: LabOrderStatus,
): boolean {
  return LAB_ORDER_TRANSITIONS[from].includes(to);
}

export const medicationLineItemSchema = z.object({
  medicineName: z.string().trim().min(1, "Medicine name is required"),
  dosage: z.string().trim().min(1, "Dosage is required"),
  frequency: z.string().trim().min(1, "Frequency is required"),
  duration: z.string().trim().min(1, "Duration is required"),
  instructions: z.string().trim().optional(),
});
export type MedicationLineItem = z.infer<typeof medicationLineItemSchema>;

export const profileSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  full_name: z.string().trim().min(1),
  role: userRoleSchema,
  status: profileStatusSchema,
  specialty: z.string().nullable(),
  phone: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type Profile = z.infer<typeof profileSchema>;

export const slotSchema = z.object({
  id: z.string().uuid(),
  doctor_id: z.string().uuid(),
  starts_at: z.string(),
  ends_at: z.string(),
  status: slotStatusSchema,
  notes: z.string().nullable(),
  created_by: z.string().uuid().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type Slot = z.infer<typeof slotSchema>;

export const appointmentSchema = z.object({
  id: z.string().uuid(),
  slot_id: z.string().uuid(),
  patient_id: z.string().uuid(),
  doctor_id: z.string().uuid(),
  status: appointmentStatusSchema,
  reason_for_visit: z.string().nullable(),
  medical_history: z.string().nullable(),
  doctor_observations: z.string().nullable(),
  booked_by: z.string().uuid().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type Appointment = z.infer<typeof appointmentSchema>;

export const MAX_CLINIC_FILE_BYTES = 10 * 1024 * 1024;

export const ALLOWED_CLINIC_MIME_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

export const clinicFileMimeTypeSchema = z.enum(ALLOWED_CLINIC_MIME_TYPES);
export type ClinicFileMimeType = z.infer<typeof clinicFileMimeTypeSchema>;

export const appointmentAttachmentSchema = z.object({
  id: z.string().uuid(),
  appointment_id: z.string().uuid(),
  patient_id: z.string().uuid(),
  storage_path: z
    .string()
    .regex(
      /^prescriptions\/[0-9a-f-]{36}\/.+/i,
      "storage_path must be scoped under prescriptions/<appointment_id>/",
    ),
  file_name: z.string().min(1),
  mime_type: clinicFileMimeTypeSchema,
  size_bytes: z
    .number()
    .int()
    .nonnegative()
    .max(MAX_CLINIC_FILE_BYTES, "File exceeds 10 MB limit"),
  uploaded_by: z.string().uuid().nullable(),
  created_at: z.string(),
});
export type AppointmentAttachment = z.infer<typeof appointmentAttachmentSchema>;

export const pharmacyOrderSchema = z.object({
  id: z.string().uuid(),
  appointment_id: z.string().uuid(),
  patient_id: z.string().uuid(),
  doctor_id: z.string().uuid(),
  status: pharmacyOrderStatusSchema,
  items: z.array(medicationLineItemSchema).min(1),
  notes: z.string().nullable(),
  updated_by: z.string().uuid().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type PharmacyOrder = z.infer<typeof pharmacyOrderSchema>;

export const labOrderSchema = z.object({
  id: z.string().uuid(),
  appointment_id: z.string().uuid(),
  patient_id: z.string().uuid(),
  doctor_id: z.string().uuid(),
  test_name: z.string().trim().min(1),
  status: labOrderStatusSchema,
  clinical_notes: z.string().nullable(),
  result_notes: z.string().nullable(),
  report_storage_path: z.string().nullable(),
  report_file_name: z.string().nullable(),
  report_mime_type: z.string().nullable(),
  updated_by: z.string().uuid().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type LabOrder = z.infer<typeof labOrderSchema>;

export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };
