import { PatientPortalWorkspace } from "@/app/patient/patient-portal-workspace";
import { requireRole } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import {
  type Appointment,
  type AppointmentAttachment,
  appointmentAttachmentSchema,
  appointmentSchema,
  type LabOrder,
  labOrderSchema,
  type PharmacyOrder,
  pharmacyOrderSchema,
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

const ATTACHMENT_SELECT_COLUMNS =
  "id, appointment_id, patient_id, storage_path, file_name, mime_type, size_bytes, uploaded_by, created_at";

const PHARMACY_ORDER_SELECT_COLUMNS =
  "id, appointment_id, patient_id, doctor_id, status, items, notes, updated_by, created_at, updated_at";

const LAB_ORDER_SELECT_COLUMNS =
  "id, appointment_id, patient_id, doctor_id, test_name, status, clinical_notes, result_notes, report_storage_path, report_file_name, report_mime_type, updated_by, created_at, updated_at";

const DOCTOR_FETCH_LIMIT = 200;
const SLOT_FETCH_LIMIT = 500;
const APPOINTMENT_FETCH_LIMIT = 200;
const ATTACHMENT_FETCH_LIMIT = 500;
const ORDER_FETCH_LIMIT = 500;

const PATIENT_LOAD_ERROR =
  "Unable to load your patient portal data right now. Please refresh and try again.";
const ROWS_SKIPPED_ERROR =
  "Some records could not be verified and are hidden. Please refresh or contact clinic support.";
const RECORDS_TRUNCATED_NOTICE =
  "Showing the first batch of clinic records. Use filters to narrow your view if needed.";

export default async function PatientPortalPage() {
  const profile = await requireRole(["patient"]);

  const doctors: Profile[] = [];
  const availableSlots: Slot[] = [];
  const appointments: Appointment[] = [];
  const attachments: AppointmentAttachment[] = [];
  const pharmacyOrders: PharmacyOrder[] = [];
  const labOrders: LabOrder[] = [];
  const appointmentSlotsById = new Map<string, Slot>();
  let loadError: string | null = null;
  let skippedRows = 0;
  let truncatedResults = false;

  try {
    const supabase = await createClient();
    const nowIso = new Date().toISOString();

    const [
      doctorsResult,
      availableSlotsResult,
      appointmentsResult,
      attachmentsResult,
      pharmacyOrdersResult,
      labOrdersResult,
    ] = await Promise.all([
      supabase
        .from("profiles")
        .select(PROFILE_SELECT_COLUMNS)
        .eq("role", "doctor")
        .eq("status", "active")
        .order("full_name", { ascending: true })
        .limit(DOCTOR_FETCH_LIMIT),
      supabase
        .from("slots")
        .select(SLOT_SELECT_COLUMNS)
        .eq("status", "available")
        .gt("ends_at", nowIso)
        .order("starts_at", { ascending: true })
        .limit(SLOT_FETCH_LIMIT),
      supabase
        .from("appointments")
        .select(APPOINTMENT_SELECT_COLUMNS)
        .eq("patient_id", profile.id)
        .order("created_at", { ascending: false })
        .limit(APPOINTMENT_FETCH_LIMIT),
      supabase
        .from("appointment_attachments")
        .select(ATTACHMENT_SELECT_COLUMNS)
        .eq("patient_id", profile.id)
        .order("created_at", { ascending: false })
        .limit(ATTACHMENT_FETCH_LIMIT),
      supabase
        .from("pharmacy_orders")
        .select(PHARMACY_ORDER_SELECT_COLUMNS)
        .eq("patient_id", profile.id)
        .order("created_at", { ascending: false })
        .limit(ORDER_FETCH_LIMIT),
      supabase
        .from("lab_orders")
        .select(LAB_ORDER_SELECT_COLUMNS)
        .eq("patient_id", profile.id)
        .order("created_at", { ascending: false })
        .limit(ORDER_FETCH_LIMIT),
    ]);

    if (
      doctorsResult.error ||
      availableSlotsResult.error ||
      appointmentsResult.error ||
      attachmentsResult.error ||
      pharmacyOrdersResult.error ||
      labOrdersResult.error
    ) {
      loadError = PATIENT_LOAD_ERROR;
    } else {
      if (
        (doctorsResult.data?.length ?? 0) === DOCTOR_FETCH_LIMIT ||
        (availableSlotsResult.data?.length ?? 0) === SLOT_FETCH_LIMIT ||
        (appointmentsResult.data?.length ?? 0) === APPOINTMENT_FETCH_LIMIT ||
        (attachmentsResult.data?.length ?? 0) === ATTACHMENT_FETCH_LIMIT ||
        (pharmacyOrdersResult.data?.length ?? 0) === ORDER_FETCH_LIMIT ||
        (labOrdersResult.data?.length ?? 0) === ORDER_FETCH_LIMIT
      ) {
        truncatedResults = true;
      }

      for (const row of doctorsResult.data ?? []) {
        const parsed = profileSchema.safeParse(row);
        if (parsed.success) {
          doctors.push(parsed.data);
        } else {
          skippedRows += 1;
        }
      }

      for (const row of availableSlotsResult.data ?? []) {
        const parsed = slotSchema.safeParse(row);
        if (parsed.success) {
          availableSlots.push(parsed.data);
          appointmentSlotsById.set(parsed.data.id, parsed.data);
        } else {
          skippedRows += 1;
        }
      }

      for (const row of appointmentsResult.data ?? []) {
        const parsed = appointmentSchema.safeParse(row);
        if (parsed.success) {
          appointments.push(parsed.data);
        } else {
          skippedRows += 1;
        }
      }

      for (const row of attachmentsResult.data ?? []) {
        const parsed = appointmentAttachmentSchema.safeParse(row);
        if (parsed.success) {
          attachments.push(parsed.data);
        } else {
          skippedRows += 1;
        }
      }

      for (const row of pharmacyOrdersResult.data ?? []) {
        const parsed = pharmacyOrderSchema.safeParse(row);
        if (parsed.success) {
          pharmacyOrders.push(parsed.data);
        } else {
          skippedRows += 1;
        }
      }

      for (const row of labOrdersResult.data ?? []) {
        const parsed = labOrderSchema.safeParse(row);
        if (parsed.success) {
          labOrders.push(parsed.data);
        } else {
          skippedRows += 1;
        }
      }

      const missingSlotIds = [
        ...new Set(
          appointments
            .map((appointment) => appointment.slot_id)
            .filter((slotId) => !appointmentSlotsById.has(slotId)),
        ),
      ];

      if (missingSlotIds.length > 0) {
        const referencedSlotsResult = await supabase
          .from("slots")
          .select(SLOT_SELECT_COLUMNS)
          .in("id", missingSlotIds);

        if (referencedSlotsResult.error) {
          loadError = PATIENT_LOAD_ERROR;
        } else {
          for (const row of referencedSlotsResult.data ?? []) {
            const parsed = slotSchema.safeParse(row);
            if (parsed.success) {
              appointmentSlotsById.set(parsed.data.id, parsed.data);
            } else {
              skippedRows += 1;
            }
          }
        }
      }
    }
  } catch {
    loadError = PATIENT_LOAD_ERROR;
  }

  if (loadError === null && skippedRows > 0) {
    loadError = ROWS_SKIPPED_ERROR;
  } else if (loadError === null && truncatedResults) {
    loadError = RECORDS_TRUNCATED_NOTICE;
  }

  return (
    <PatientPortalWorkspace
      patientName={profile.full_name}
      doctors={doctors}
      availableSlots={availableSlots}
      appointments={appointments}
      appointmentSlots={[...appointmentSlotsById.values()]}
      attachments={attachments}
      pharmacyOrders={pharmacyOrders}
      labOrders={labOrders}
      loadError={loadError}
    />
  );
}
