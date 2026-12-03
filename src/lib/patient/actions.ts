"use server";

import { revalidatePath } from "next/cache";
import {
  logPatientActionFailure,
  PATIENT_AUTH_ERROR,
  type PostgrestLikeError,
  requirePatientProfile,
} from "@/lib/patient/guard";
import {
  type AttachmentSignedUrlInput,
  attachmentSignedUrlInputSchema,
  type BookSlotInput,
  bookSlotInputSchema,
  type CancelAppointmentInput,
  cancelAppointmentInputSchema,
  type DeleteAttachmentInput,
  deleteAttachmentInputSchema,
  type LabReportSignedUrlInput,
  labReportSignedUrlInputSchema,
  uploadPrescriptionInputSchema,
} from "@/lib/patient/schemas";
import { createClient } from "@/lib/supabase/server";
import {
  type ActionResult,
  type Appointment,
  type AppointmentAttachment,
  appointmentAttachmentSchema,
  appointmentSchema,
  clinicFileMimeTypeSchema,
  type ClinicFileMimeType,
  MAX_CLINIC_FILE_BYTES,
} from "@/lib/types/domain";

const APPOINTMENT_SELECT_COLUMNS =
  "id, slot_id, patient_id, doctor_id, status, reason_for_visit, medical_history, doctor_observations, booked_by, created_at, updated_at";
const ATTACHMENT_SELECT_COLUMNS =
  "id, appointment_id, patient_id, storage_path, file_name, mime_type, size_bytes, uploaded_by, created_at";

const CLINIC_FILES_BUCKET = "clinic-files";
const SIGNED_URL_TTL_SECONDS = 300;
const MAX_SANITIZED_FILENAME_LENGTH = 120;

const SLOT_CONFLICT_ERROR =
  "Another booking just took that slot. Refresh and choose another slot.";
const BOOK_FALLBACK_ERROR =
  "Unable to book the appointment right now. Please try again.";
const CANCEL_FALLBACK_ERROR =
  "Unable to cancel the appointment right now. Please try again.";
const UPLOAD_FALLBACK_ERROR =
  "Unable to upload prescription file right now. Please try again.";
const DELETE_ATTACHMENT_FALLBACK_ERROR =
  "Unable to delete attachment right now. Please try again.";
const SIGNED_URL_FALLBACK_ERROR =
  "Unable to open file right now. Please try again.";

function parseBookPayload(input: FormData | BookSlotInput): unknown {
  if (!(input instanceof FormData)) {
    return input;
  }
  return {
    slotId: input.get("slotId"),
    reasonForVisit: input.get("reasonForVisit"),
    medicalHistory: input.get("medicalHistory"),
  };
}

function parseCancelPayload(
  input: FormData | CancelAppointmentInput,
): unknown {
  if (!(input instanceof FormData)) {
    return input;
  }
  return {
    appointmentId: input.get("appointmentId"),
  };
}

function extractAppointmentRow(data: unknown): unknown {
  if (Array.isArray(data)) {
    return data[0] ?? null;
  }
  return data;
}

function parseAppointmentRow(data: unknown): Appointment | null {
  const row = extractAppointmentRow(data);
  if (!row) {
    return null;
  }
  const parsed = appointmentSchema.safeParse(row);
  return parsed.success ? parsed.data : null;
}

function mapBookError(error: PostgrestLikeError): string {
  switch (error.code) {
    case "42501":
      return PATIENT_AUTH_ERROR;
    case "22023":
      return "Selected slot or patient profile is invalid.";
    case "P0002":
      return "That slot no longer exists. Refresh and choose another slot.";
    case "P0001": {
      const message = error.message ?? "";
      if (/expired|already started|ends_at/i.test(message)) {
        return "That slot has already passed. Choose an upcoming slot.";
      }
      if (/doctor is not active/i.test(message)) {
        return "This slot's doctor is no longer active. Choose another slot.";
      }
      return "That slot is no longer available. Refresh and choose another slot.";
    }
    case "23505":
      return SLOT_CONFLICT_ERROR;
    default:
      return BOOK_FALLBACK_ERROR;
  }
}

function mapCancelError(error: PostgrestLikeError): string {
  switch (error.code) {
    case "42501":
      return PATIENT_AUTH_ERROR;
    case "P0001":
      return "Only scheduled appointments can be cancelled.";
    default:
      return CANCEL_FALLBACK_ERROR;
  }
}

/**
 * Books an available future slot atomically for the authenticated patient via
 * `book_appointment_slot` RPC (`AD-3`, `AD-5`).
 */
export async function bookPatientSlotAction(
  input: FormData | BookSlotInput,
): Promise<ActionResult<Appointment>> {
  const patientCheck = await requirePatientProfile();
  if (!patientCheck.ok) {
    return patientCheck;
  }

  const parsed = bookSlotInputSchema.safeParse(parseBookPayload(input));
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Invalid appointment booking input.",
    };
  }

  const { slotId, reasonForVisit, medicalHistory } = parsed.data;

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("book_appointment_slot", {
      p_slot_id: slotId,
      p_patient_id: patientCheck.profile.id,
      p_reason_for_visit: reasonForVisit,
      p_medical_history: medicalHistory,
    });

    if (error) {
      logPatientActionFailure("bookSlot", patientCheck.profile.id, error);
      return { ok: false, error: mapBookError(error) };
    }

    const appointment = parseAppointmentRow(data);
    if (!appointment) {
      logPatientActionFailure(
        "bookSlot",
        patientCheck.profile.id,
        new Error("Unexpected appointment payload returned from book_appointment_slot"),
      );
      revalidatePath("/patient");
      return {
        ok: false,
        error: "The created appointment returned unexpected data.",
      };
    }

    revalidatePath("/patient");
    return { ok: true, data: appointment };
  } catch (error) {
    logPatientActionFailure("bookSlot", patientCheck.profile.id, error);
    return { ok: false, error: BOOK_FALLBACK_ERROR };
  }
}

/**
 * Cancels a `scheduled` appointment owned by the authenticated patient.
 * Database RLS (`appointments_cancel_patient`) and `release_slot_on_appointment_cancel`
 * trigger enforce ownership and release the slot back to `available`.
 */
export async function cancelPatientAppointmentAction(
  input: FormData | CancelAppointmentInput,
): Promise<ActionResult<Appointment>> {
  const patientCheck = await requirePatientProfile();
  if (!patientCheck.ok) {
    return patientCheck;
  }

  const parsed = cancelAppointmentInputSchema.safeParse(
    parseCancelPayload(input),
  );
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Invalid appointment identifier.",
    };
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("appointments")
      .update({ status: "cancelled" })
      .eq("id", parsed.data.appointmentId)
      .eq("patient_id", patientCheck.profile.id)
      .eq("status", "scheduled")
      .select(APPOINTMENT_SELECT_COLUMNS)
      .maybeSingle();

    if (error) {
      logPatientActionFailure(
        "cancelAppointment",
        patientCheck.profile.id,
        error,
      );
      return { ok: false, error: mapCancelError(error) };
    }

    if (!data) {
      return {
        ok: false,
        error:
          "Only your scheduled appointments can be cancelled. Refresh and try again.",
      };
    }

    const appointment = parseAppointmentRow(data);
    if (!appointment) {
      logPatientActionFailure(
        "cancelAppointment",
        patientCheck.profile.id,
        new Error("Unexpected appointment payload returned from cancel update"),
      );
      revalidatePath("/patient");
      return {
        ok: false,
        error: "The cancelled appointment returned unexpected data.",
      };
    }

    revalidatePath("/patient");
    return { ok: true, data: appointment };
  } catch (error) {
    logPatientActionFailure(
      "cancelAppointment",
      patientCheck.profile.id,
      error,
    );
    return { ok: false, error: CANCEL_FALLBACK_ERROR };
  }
}

function sanitizeFileName(rawName: string): string {
  const baseName = rawName.split(/[/\\]/).pop() ?? "";
  const sanitized = baseName
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/^[._-]+/, "")
    .slice(0, MAX_SANITIZED_FILENAME_LENGTH);
  return sanitized.length > 0 ? sanitized : "prescription";
}

function validateUploadFile(
  entry: FormDataEntryValue | null,
): { ok: true; file: File; mimeType: ClinicFileMimeType } | { ok: false; error: string } {
  if (!(entry instanceof File)) {
    return { ok: false, error: "Please select a prescription file to upload." };
  }
  if (entry.size <= 0) {
    return {
      ok: false,
      error: "Selected file is empty. Please choose a valid prescription file.",
    };
  }
  if (entry.size > MAX_CLINIC_FILE_BYTES) {
    return { ok: false, error: "Prescription file must be 10 MB or smaller." };
  }
  const mimeParsed = clinicFileMimeTypeSchema.safeParse(entry.type);
  if (!mimeParsed.success) {
    return {
      ok: false,
      error: "Only PDF, PNG, JPEG, and WebP files are allowed.",
    };
  }
  return { ok: true, file: entry, mimeType: mimeParsed.data };
}

function isActiveAppointmentStatus(status: unknown): boolean {
  return status === "scheduled" || status === "in_progress";
}

function parseDeleteAttachmentPayload(
  input: FormData | DeleteAttachmentInput,
): unknown {
  if (!(input instanceof FormData)) {
    return input;
  }
  return { attachmentId: input.get("attachmentId") };
}

function parseAttachmentSignedUrlPayload(
  input: FormData | AttachmentSignedUrlInput,
): unknown {
  if (!(input instanceof FormData)) {
    return input;
  }
  return { attachmentId: input.get("attachmentId") };
}

function parseLabReportSignedUrlPayload(
  input: FormData | LabReportSignedUrlInput,
): unknown {
  if (!(input instanceof FormData)) {
    return input;
  }
  return { labOrderId: input.get("labOrderId") };
}

/**
 * Uploads a prior prescription PDF/image to the private `clinic-files` bucket
 * under `prescriptions/{appointmentId}/{uuid}-{sanitizedName}` and records
 * metadata in `appointment_attachments`. Cleans up the Storage object if DB
 * insert fails (`AD-2`, `AD-4`).
 */
export async function uploadPatientPrescriptionAction(
  input: FormData,
): Promise<ActionResult<AppointmentAttachment>> {
  const patientCheck = await requirePatientProfile();
  if (!patientCheck.ok) {
    return patientCheck;
  }

  if (!(input instanceof FormData)) {
    return { ok: false, error: "Invalid prescription upload payload." };
  }

  const parsedInput = uploadPrescriptionInputSchema.safeParse({
    appointmentId: input.get("appointmentId"),
  });
  if (!parsedInput.success) {
    return {
      ok: false,
      error:
        parsedInput.error.issues[0]?.message ?? "Select a valid appointment.",
    };
  }

  const fileCheck = validateUploadFile(input.get("file"));
  if (!fileCheck.ok) {
    return fileCheck;
  }

  const { appointmentId } = parsedInput.data;
  const { file, mimeType } = fileCheck;

  try {
    const supabase = await createClient();
    const { data: appointment, error: apptError } = await supabase
      .from("appointments")
      .select("id, patient_id, status")
      .eq("id", appointmentId)
      .eq("patient_id", patientCheck.profile.id)
      .maybeSingle();

    if (apptError) {
      logPatientActionFailure(
        "uploadPrescription",
        patientCheck.profile.id,
        apptError,
      );
      return { ok: false, error: UPLOAD_FALLBACK_ERROR };
    }

    if (!appointment) {
      return { ok: false, error: "Appointment not found." };
    }

    if (!isActiveAppointmentStatus(appointment.status)) {
      return {
        ok: false,
        error:
          "Prescriptions can only be uploaded for scheduled or in-progress appointments.",
      };
    }

    const safeName = sanitizeFileName(file.name);
    const storagePath = `prescriptions/${appointmentId}/${crypto.randomUUID()}-${safeName}`;

    const { error: storageError } = await supabase.storage
      .from(CLINIC_FILES_BUCKET)
      .upload(storagePath, file, {
        contentType: mimeType,
        upsert: false,
      });

    if (storageError) {
      logPatientActionFailure(
        "uploadPrescription",
        patientCheck.profile.id,
        storageError,
      );
      return { ok: false, error: UPLOAD_FALLBACK_ERROR };
    }

    const displayName = file.name.trim() || safeName;
    const { data: insertedRow, error: insertError } = await supabase
      .from("appointment_attachments")
      .insert({
        appointment_id: appointmentId,
        patient_id: patientCheck.profile.id,
        storage_path: storagePath,
        file_name: displayName,
        mime_type: mimeType,
        size_bytes: file.size,
        uploaded_by: patientCheck.profile.id,
      })
      .select(ATTACHMENT_SELECT_COLUMNS)
      .single();

    if (insertError || !insertedRow) {
      await supabase.storage.from(CLINIC_FILES_BUCKET).remove([storagePath]);
      logPatientActionFailure(
        "uploadPrescription",
        patientCheck.profile.id,
        insertError ?? new Error("Missing attachment row after insert"),
      );
      return { ok: false, error: UPLOAD_FALLBACK_ERROR };
    }

    const parsedAttachment = appointmentAttachmentSchema.safeParse(insertedRow);
    if (!parsedAttachment.success) {
      await supabase.storage.from(CLINIC_FILES_BUCKET).remove([storagePath]);
      logPatientActionFailure(
        "uploadPrescription",
        patientCheck.profile.id,
        parsedAttachment.error,
      );
      return {
        ok: false,
        error: "The uploaded attachment returned unexpected data.",
      };
    }

    revalidatePath("/patient");
    return { ok: true, data: parsedAttachment.data };
  } catch (error) {
    logPatientActionFailure(
      "uploadPrescription",
      patientCheck.profile.id,
      error,
    );
    return { ok: false, error: UPLOAD_FALLBACK_ERROR };
  }
}

/**
 * Deletes an owned attachment on a `scheduled` or `in_progress` appointment
 * and removes the underlying private Storage object (`AD-2`, `AD-4`).
 */
export async function deletePatientAttachmentAction(
  input: FormData | DeleteAttachmentInput,
): Promise<ActionResult<{ id: string }>> {
  const patientCheck = await requirePatientProfile();
  if (!patientCheck.ok) {
    return patientCheck;
  }

  const parsed = deleteAttachmentInputSchema.safeParse(
    parseDeleteAttachmentPayload(input),
  );
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Select a valid attachment.",
    };
  }

  const { attachmentId } = parsed.data;

  try {
    const supabase = await createClient();
    const { data: attachment, error: fetchError } = await supabase
      .from("appointment_attachments")
      .select("id, appointment_id, patient_id, storage_path")
      .eq("id", attachmentId)
      .eq("patient_id", patientCheck.profile.id)
      .maybeSingle();

    if (fetchError) {
      logPatientActionFailure(
        "deleteAttachment",
        patientCheck.profile.id,
        fetchError,
      );
      return { ok: false, error: DELETE_ATTACHMENT_FALLBACK_ERROR };
    }

    if (!attachment) {
      return { ok: false, error: "Attachment not found." };
    }

    const { data: appointment, error: apptError } = await supabase
      .from("appointments")
      .select("id, status")
      .eq("id", attachment.appointment_id)
      .eq("patient_id", patientCheck.profile.id)
      .maybeSingle();

    if (apptError) {
      logPatientActionFailure(
        "deleteAttachment",
        patientCheck.profile.id,
        apptError,
      );
      return { ok: false, error: DELETE_ATTACHMENT_FALLBACK_ERROR };
    }

    if (!appointment || !isActiveAppointmentStatus(appointment.status)) {
      return {
        ok: false,
        error:
          "Attachments can only be deleted for scheduled or in-progress appointments.",
      };
    }

    const { data: deletedRow, error: deleteError } = await supabase
      .from("appointment_attachments")
      .delete()
      .eq("id", attachmentId)
      .eq("patient_id", patientCheck.profile.id)
      .select("id")
      .maybeSingle();

    if (deleteError || !deletedRow) {
      logPatientActionFailure(
        "deleteAttachment",
        patientCheck.profile.id,
        deleteError ?? new Error("Attachment delete returned no row"),
      );
      return { ok: false, error: DELETE_ATTACHMENT_FALLBACK_ERROR };
    }

    const { error: removeError } = await supabase.storage
      .from(CLINIC_FILES_BUCKET)
      .remove([attachment.storage_path]);

    if (removeError) {
      logPatientActionFailure(
        "deleteAttachmentStorage",
        patientCheck.profile.id,
        removeError,
      );
    }

    revalidatePath("/patient");
    return { ok: true, data: { id: attachmentId } };
  } catch (error) {
    logPatientActionFailure(
      "deleteAttachment",
      patientCheck.profile.id,
      error,
    );
    return { ok: false, error: DELETE_ATTACHMENT_FALLBACK_ERROR };
  }
}

/**
 * Generates a short-lived (300s) signed URL for a patient-owned attachment
 * in `clinic-files` (`AD-4`).
 */
export async function getPatientAttachmentSignedUrlAction(
  input: FormData | AttachmentSignedUrlInput,
): Promise<ActionResult<{ signedUrl: string }>> {
  const patientCheck = await requirePatientProfile();
  if (!patientCheck.ok) {
    return patientCheck;
  }

  const parsed = attachmentSignedUrlInputSchema.safeParse(
    parseAttachmentSignedUrlPayload(input),
  );
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Select a valid attachment.",
    };
  }

  try {
    const supabase = await createClient();
    const { data: attachment, error: fetchError } = await supabase
      .from("appointment_attachments")
      .select("id, storage_path")
      .eq("id", parsed.data.attachmentId)
      .eq("patient_id", patientCheck.profile.id)
      .maybeSingle();

    if (fetchError) {
      logPatientActionFailure(
        "getAttachmentSignedUrl",
        patientCheck.profile.id,
        fetchError,
      );
      return { ok: false, error: SIGNED_URL_FALLBACK_ERROR };
    }

    if (!attachment?.storage_path) {
      return { ok: false, error: "Attachment not found." };
    }

    const { data: signedData, error: signedError } = await supabase.storage
      .from(CLINIC_FILES_BUCKET)
      .createSignedUrl(attachment.storage_path, SIGNED_URL_TTL_SECONDS);

    if (signedError || !signedData?.signedUrl) {
      logPatientActionFailure(
        "getAttachmentSignedUrl",
        patientCheck.profile.id,
        signedError ?? new Error("Missing signedUrl"),
      );
      return { ok: false, error: SIGNED_URL_FALLBACK_ERROR };
    }

    return { ok: true, data: { signedUrl: signedData.signedUrl } };
  } catch (error) {
    logPatientActionFailure(
      "getAttachmentSignedUrl",
      patientCheck.profile.id,
      error,
    );
    return { ok: false, error: SIGNED_URL_FALLBACK_ERROR };
  }
}

/**
 * Generates a short-lived (300s) signed URL for a patient-owned lab order
 * report in `clinic-files` (`AD-4`).
 */
export async function getPatientLabReportSignedUrlAction(
  input: FormData | LabReportSignedUrlInput,
): Promise<ActionResult<{ signedUrl: string }>> {
  const patientCheck = await requirePatientProfile();
  if (!patientCheck.ok) {
    return patientCheck;
  }

  const parsed = labReportSignedUrlInputSchema.safeParse(
    parseLabReportSignedUrlPayload(input),
  );
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Select a valid lab order.",
    };
  }

  try {
    const supabase = await createClient();
    const { data: labOrder, error: fetchError } = await supabase
      .from("lab_orders")
      .select("id, report_storage_path")
      .eq("id", parsed.data.labOrderId)
      .eq("patient_id", patientCheck.profile.id)
      .maybeSingle();

    if (fetchError) {
      logPatientActionFailure(
        "getLabReportSignedUrl",
        patientCheck.profile.id,
        fetchError,
      );
      return { ok: false, error: SIGNED_URL_FALLBACK_ERROR };
    }

    if (!labOrder) {
      return { ok: false, error: "Lab order not found." };
    }

    if (!labOrder.report_storage_path) {
      return { ok: false, error: "Lab report is not available yet." };
    }

    const { data: signedData, error: signedError } = await supabase.storage
      .from(CLINIC_FILES_BUCKET)
      .createSignedUrl(labOrder.report_storage_path, SIGNED_URL_TTL_SECONDS);

    if (signedError || !signedData?.signedUrl) {
      logPatientActionFailure(
        "getLabReportSignedUrl",
        patientCheck.profile.id,
        signedError ?? new Error("Missing signedUrl"),
      );
      return { ok: false, error: SIGNED_URL_FALLBACK_ERROR };
    }

    return { ok: true, data: { signedUrl: signedData.signedUrl } };
  } catch (error) {
    logPatientActionFailure(
      "getLabReportSignedUrl",
      patientCheck.profile.id,
      error,
    );
    return { ok: false, error: SIGNED_URL_FALLBACK_ERROR };
  }
}
