import { DoctorConsultationWorkspace } from "@/app/doctor/doctor-consultation-workspace";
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

const APPOINTMENT_FETCH_LIMIT = 200;

const DOCTOR_LOAD_ERROR =
  "Unable to load your consultation queue right now. Please refresh and try again.";
const ROWS_SKIPPED_ERROR =
  "Some records could not be verified and are hidden. Please refresh or contact clinic support.";
const RECORDS_TRUNCATED_NOTICE =
  "Showing the first batch of appointments. Use date or status filters to narrow your view if needed.";

export default async function DoctorPortalPage() {
  const profile = await requireRole(["doctor"]);

  const appointments: Appointment[] = [];
  const slots: Slot[] = [];
  const patients: Profile[] = [];
  const attachments: AppointmentAttachment[] = [];
  const pharmacyOrders: PharmacyOrder[] = [];
  const labOrders: LabOrder[] = [];

  let loadError: string | null = null;
  let skippedRows = 0;
  let truncatedResults = false;

  try {
    const supabase = await createClient();

    const appointmentsResult = await supabase
      .from("appointments")
      .select(APPOINTMENT_SELECT_COLUMNS)
      .eq("doctor_id", profile.id)
      .order("created_at", { ascending: false })
      .limit(APPOINTMENT_FETCH_LIMIT);

    if (appointmentsResult.error) {
      loadError = DOCTOR_LOAD_ERROR;
    } else {
      if ((appointmentsResult.data?.length ?? 0) === APPOINTMENT_FETCH_LIMIT) {
        truncatedResults = true;
      }

      for (const row of appointmentsResult.data ?? []) {
        const parsed = appointmentSchema.safeParse(row);
        if (parsed.success) {
          appointments.push(parsed.data);
        } else {
          skippedRows += 1;
        }
      }

      if (appointments.length > 0) {
        const slotIds = Array.from(new Set(appointments.map((a) => a.slot_id)));
        const patientIds = Array.from(
          new Set(appointments.map((a) => a.patient_id)),
        );
        const appointmentIds = appointments.map((a) => a.id);

        const [
          slotsResult,
          patientsResult,
          attachmentsResult,
          pharmacyOrdersResult,
          labOrdersResult,
        ] = await Promise.all([
          supabase
            .from("slots")
            .select(SLOT_SELECT_COLUMNS)
            .eq("doctor_id", profile.id)
            .in("id", slotIds),
          supabase
            .from("profiles")
            .select(PROFILE_SELECT_COLUMNS)
            .in("id", patientIds),
          supabase
            .from("appointment_attachments")
            .select(ATTACHMENT_SELECT_COLUMNS)
            .in("appointment_id", appointmentIds)
            .order("created_at", { ascending: false }),
          supabase
            .from("pharmacy_orders")
            .select(PHARMACY_ORDER_SELECT_COLUMNS)
            .eq("doctor_id", profile.id)
            .in("appointment_id", appointmentIds)
            .order("created_at", { ascending: false }),
          supabase
            .from("lab_orders")
            .select(LAB_ORDER_SELECT_COLUMNS)
            .eq("doctor_id", profile.id)
            .in("appointment_id", appointmentIds)
            .order("created_at", { ascending: false }),
        ]);

        if (
          slotsResult.error ||
          patientsResult.error ||
          attachmentsResult.error ||
          pharmacyOrdersResult.error ||
          labOrdersResult.error
        ) {
          loadError = DOCTOR_LOAD_ERROR;
        } else {
          for (const row of slotsResult.data ?? []) {
            const parsed = slotSchema.safeParse(row);
            if (parsed.success) {
              slots.push(parsed.data);
            } else {
              skippedRows += 1;
            }
          }

          for (const row of patientsResult.data ?? []) {
            const parsed = profileSchema.safeParse(row);
            if (parsed.success) {
              patients.push(parsed.data);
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
        }
      }
    }
  } catch {
    loadError = DOCTOR_LOAD_ERROR;
  }

  if (!loadError && skippedRows > 0) {
    console.error("[doctor:page] skipped invalid rows", {
      doctorId: profile.id,
      skippedRows,
    });
    loadError = ROWS_SKIPPED_ERROR;
  }

  return (
    <DoctorConsultationWorkspace
      doctor={profile}
      appointments={appointments}
      slots={slots}
      patients={patients}
      attachments={attachments}
      pharmacyOrders={pharmacyOrders}
      labOrders={labOrders}
      loadError={loadError}
      truncatedNotice={truncatedResults ? RECORDS_TRUNCATED_NOTICE : null}
    />
  );
}
