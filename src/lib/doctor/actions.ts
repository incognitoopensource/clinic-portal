"use server";

import { revalidatePath } from "next/cache";
import {
  DOCTOR_AUTH_ERROR,
  logDoctorActionFailure,
  type PostgrestLikeError,
  requireDoctorProfile,
} from "@/lib/doctor/guard";
import {
  type CompleteConsultationInput,
  completeConsultationSchema,
  type GetDoctorAttachmentSignedUrlInput,
  getDoctorAttachmentSignedUrlSchema,
  type SaveObservationsInput,
  saveObservationsSchema,
  type StartConsultationInput,
  startConsultationSchema,
} from "@/lib/doctor/schemas";
import { createClient } from "@/lib/supabase/server";
import {
  type ActionResult,
  type Appointment,
  appointmentSchema,
  canTransitionAppointmentStatus,
} from "@/lib/types/domain";

const APPOINTMENT_SELECT_COLUMNS =
  "id, slot_id, patient_id, doctor_id, status, reason_for_visit, medical_history, doctor_observations, booked_by, created_at, updated_at";

const CLINIC_FILES_BUCKET = "clinic-files";
const SIGNED_URL_TTL_SECONDS = 300;

const START_FALLBACK_ERROR =
  "Unable to start the consultation right now. Please try again.";
const SAVE_OBSERVATIONS_FALLBACK_ERROR =
  "Unable to save observations right now. Please try again.";
const COMPLETE_FALLBACK_ERROR =
  "Unable to complete the consultation right now. Please try again.";
const SIGNED_URL_FALLBACK_ERROR =
  "Unable to open attachment right now. Please try again.";
const CONCURRENT_STATUS_ERROR =
  "Appointment status changed concurrently. Refresh and try again.";

function parseAppointmentIdPayload(
  input: FormData | StartConsultationInput,
): unknown {
  if (!(input instanceof FormData)) {
    return input;
  }
  return {
    appointmentId: input.get("appointmentId"),
  };
}

function parseSaveObservationsPayload(
  input: FormData | SaveObservationsInput,
): unknown {
  if (!(input instanceof FormData)) {
    return input;
  }
  return {
    appointmentId: input.get("appointmentId"),
    doctorObservations: input.get("doctorObservations"),
  };
}

function parseCompleteConsultationPayload(
  input: FormData | CompleteConsultationInput,
): unknown {
  if (!(input instanceof FormData)) {
    return input;
  }
  const rawObservations = input.get("doctorObservations");
  return {
    appointmentId: input.get("appointmentId"),
    doctorObservations:
      rawObservations === null ? undefined : rawObservations,
  };
}

function parseAttachmentSignedUrlPayload(
  input: FormData | GetDoctorAttachmentSignedUrlInput,
): unknown {
  if (!(input instanceof FormData)) {
    return input;
  }
  return {
    attachmentId: input.get("attachmentId"),
  };
}

function parseAppointmentRow(data: unknown): Appointment | null {
  const row = Array.isArray(data) ? (data[0] ?? null) : data;
  if (!row) {
    return null;
  }
  const parsed = appointmentSchema.safeParse(row);
  return parsed.success ? parsed.data : null;
}

function mapDoctorMutationError(
  error: PostgrestLikeError,
  fallback: string,
): string {
  switch (error.code) {
    case "42501":
      return DOCTOR_AUTH_ERROR;
    case "P0001":
      return error.message ?? fallback;
    default:
      return fallback;
  }
}

export async function startConsultationAction(
  input: FormData | StartConsultationInput,
): Promise<ActionResult<Appointment>> {
  const doctorCheck = await requireDoctorProfile();
  if (!doctorCheck.ok) {
    return doctorCheck;
  }

  const parsed = startConsultationSchema.safeParse(
    parseAppointmentIdPayload(input),
  );
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Select a valid appointment.",
    };
  }

  try {
    const supabase = await createClient();
    const { data: existing, error: fetchError } = await supabase
      .from("appointments")
      .select("id, status")
      .eq("id", parsed.data.appointmentId)
      .eq("doctor_id", doctorCheck.profile.id)
      .maybeSingle();

    if (fetchError) {
      logDoctorActionFailure(
        "startConsultation:fetch",
        doctorCheck.profile.id,
        fetchError,
      );
      return {
        ok: false,
        error: mapDoctorMutationError(fetchError, START_FALLBACK_ERROR),
      };
    }

    if (!existing) {
      return { ok: false, error: "Appointment not found." };
    }

    const currentStatus = appointmentSchema.shape.status.safeParse(
      existing.status,
    );
    if (
      !currentStatus.success ||
      !canTransitionAppointmentStatus(currentStatus.data, "in_progress")
    ) {
      return {
        ok: false,
        error: "Only scheduled appointments can be started.",
      };
    }

    const { data: updated, error: updateError } = await supabase
      .from("appointments")
      .update({ status: "in_progress" })
      .eq("id", parsed.data.appointmentId)
      .eq("doctor_id", doctorCheck.profile.id)
      .eq("status", "scheduled")
      .select(APPOINTMENT_SELECT_COLUMNS)
      .maybeSingle();

    if (updateError) {
      logDoctorActionFailure(
        "startConsultation:update",
        doctorCheck.profile.id,
        updateError,
      );
      return {
        ok: false,
        error: mapDoctorMutationError(updateError, START_FALLBACK_ERROR),
      };
    }

    if (!updated) {
      return { ok: false, error: CONCURRENT_STATUS_ERROR };
    }

    const appointment = parseAppointmentRow(updated);
    if (!appointment) {
      return { ok: false, error: START_FALLBACK_ERROR };
    }

    revalidatePath("/doctor");
    return { ok: true, data: appointment };
  } catch (error) {
    logDoctorActionFailure("startConsultation", doctorCheck.profile.id, error);
    return { ok: false, error: START_FALLBACK_ERROR };
  }
}

export async function saveDoctorObservationsAction(
  input: FormData | SaveObservationsInput,
): Promise<ActionResult<Appointment>> {
  const doctorCheck = await requireDoctorProfile();
  if (!doctorCheck.ok) {
    return doctorCheck;
  }

  const parsed = saveObservationsSchema.safeParse(
    parseSaveObservationsPayload(input),
  );
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Enter valid observations.",
    };
  }

  try {
    const supabase = await createClient();
    const { data: existing, error: fetchError } = await supabase
      .from("appointments")
      .select("id, status")
      .eq("id", parsed.data.appointmentId)
      .eq("doctor_id", doctorCheck.profile.id)
      .maybeSingle();

    if (fetchError) {
      logDoctorActionFailure(
        "saveObservations:fetch",
        doctorCheck.profile.id,
        fetchError,
      );
      return {
        ok: false,
        error: mapDoctorMutationError(
          fetchError,
          SAVE_OBSERVATIONS_FALLBACK_ERROR,
        ),
      };
    }

    if (!existing) {
      return { ok: false, error: "Appointment not found." };
    }

    if (
      existing.status !== "scheduled" &&
      existing.status !== "in_progress"
    ) {
      return {
        ok: false,
        error:
          "Observations can only be edited on scheduled or in-progress appointments.",
      };
    }

    const normalizedObservations =
      parsed.data.doctorObservations.length > 0
        ? parsed.data.doctorObservations
        : null;

    const { data: updated, error: updateError } = await supabase
      .from("appointments")
      .update({ doctor_observations: normalizedObservations })
      .eq("id", parsed.data.appointmentId)
      .eq("doctor_id", doctorCheck.profile.id)
      .in("status", ["scheduled", "in_progress"])
      .select(APPOINTMENT_SELECT_COLUMNS)
      .maybeSingle();

    if (updateError) {
      logDoctorActionFailure(
        "saveObservations:update",
        doctorCheck.profile.id,
        updateError,
      );
      return {
        ok: false,
        error: mapDoctorMutationError(
          updateError,
          SAVE_OBSERVATIONS_FALLBACK_ERROR,
        ),
      };
    }

    if (!updated) {
      return { ok: false, error: CONCURRENT_STATUS_ERROR };
    }

    const appointment = parseAppointmentRow(updated);
    if (!appointment) {
      return { ok: false, error: SAVE_OBSERVATIONS_FALLBACK_ERROR };
    }

    revalidatePath("/doctor");
    return { ok: true, data: appointment };
  } catch (error) {
    logDoctorActionFailure("saveObservations", doctorCheck.profile.id, error);
    return { ok: false, error: SAVE_OBSERVATIONS_FALLBACK_ERROR };
  }
}

export async function completeConsultationAction(
  input: FormData | CompleteConsultationInput,
): Promise<ActionResult<Appointment>> {
  const doctorCheck = await requireDoctorProfile();
  if (!doctorCheck.ok) {
    return doctorCheck;
  }

  const parsed = completeConsultationSchema.safeParse(
    parseCompleteConsultationPayload(input),
  );
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Select a valid appointment.",
    };
  }

  try {
    const supabase = await createClient();
    const { data: existing, error: fetchError } = await supabase
      .from("appointments")
      .select("id, status")
      .eq("id", parsed.data.appointmentId)
      .eq("doctor_id", doctorCheck.profile.id)
      .maybeSingle();

    if (fetchError) {
      logDoctorActionFailure(
        "completeConsultation:fetch",
        doctorCheck.profile.id,
        fetchError,
      );
      return {
        ok: false,
        error: mapDoctorMutationError(fetchError, COMPLETE_FALLBACK_ERROR),
      };
    }

    if (!existing) {
      return { ok: false, error: "Appointment not found." };
    }

    const currentStatus = appointmentSchema.shape.status.safeParse(
      existing.status,
    );
    if (
      !currentStatus.success ||
      !canTransitionAppointmentStatus(currentStatus.data, "completed")
    ) {
      return {
        ok: false,
        error: "Only in-progress appointments can be completed.",
      };
    }

    const updatePayload: {
      status: "completed";
      doctor_observations?: string | null;
    } = {
      status: "completed",
    };

    if (parsed.data.doctorObservations !== undefined) {
      updatePayload.doctor_observations =
        parsed.data.doctorObservations.length > 0
          ? parsed.data.doctorObservations
          : null;
    }

    const { data: updated, error: updateError } = await supabase
      .from("appointments")
      .update(updatePayload)
      .eq("id", parsed.data.appointmentId)
      .eq("doctor_id", doctorCheck.profile.id)
      .eq("status", "in_progress")
      .select(APPOINTMENT_SELECT_COLUMNS)
      .maybeSingle();

    if (updateError) {
      logDoctorActionFailure(
        "completeConsultation:update",
        doctorCheck.profile.id,
        updateError,
      );
      return {
        ok: false,
        error: mapDoctorMutationError(updateError, COMPLETE_FALLBACK_ERROR),
      };
    }

    if (!updated) {
      return { ok: false, error: CONCURRENT_STATUS_ERROR };
    }

    const appointment = parseAppointmentRow(updated);
    if (!appointment) {
      return { ok: false, error: COMPLETE_FALLBACK_ERROR };
    }

    revalidatePath("/doctor");
    return { ok: true, data: appointment };
  } catch (error) {
    logDoctorActionFailure(
      "completeConsultation",
      doctorCheck.profile.id,
      error,
    );
    return { ok: false, error: COMPLETE_FALLBACK_ERROR };
  }
}

export async function getDoctorAttachmentSignedUrlAction(
  input: FormData | GetDoctorAttachmentSignedUrlInput,
): Promise<ActionResult<{ signedUrl: string; fileName: string }>> {
  const doctorCheck = await requireDoctorProfile();
  if (!doctorCheck.ok) {
    return doctorCheck;
  }

  const parsed = getDoctorAttachmentSignedUrlSchema.safeParse(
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
    const { data: attachment, error: attachmentError } = await supabase
      .from("appointment_attachments")
      .select("id, appointment_id, storage_path, file_name")
      .eq("id", parsed.data.attachmentId)
      .maybeSingle();

    if (attachmentError) {
      logDoctorActionFailure(
        "getAttachmentSignedUrl:attachment",
        doctorCheck.profile.id,
        attachmentError,
      );
      return { ok: false, error: SIGNED_URL_FALLBACK_ERROR };
    }

    if (!attachment?.storage_path || !attachment.appointment_id) {
      return { ok: false, error: "Attachment not found." };
    }

    const { data: ownedAppointment, error: appointmentError } = await supabase
      .from("appointments")
      .select("id")
      .eq("id", attachment.appointment_id)
      .eq("doctor_id", doctorCheck.profile.id)
      .maybeSingle();

    if (appointmentError) {
      logDoctorActionFailure(
        "getAttachmentSignedUrl:appointment",
        doctorCheck.profile.id,
        appointmentError,
      );
      return { ok: false, error: SIGNED_URL_FALLBACK_ERROR };
    }

    if (!ownedAppointment) {
      return { ok: false, error: "Attachment not found." };
    }

    const { data: signedData, error: signedError } = await supabase.storage
      .from(CLINIC_FILES_BUCKET)
      .createSignedUrl(attachment.storage_path, SIGNED_URL_TTL_SECONDS);

    if (signedError || !signedData?.signedUrl) {
      logDoctorActionFailure(
        "getAttachmentSignedUrl:sign",
        doctorCheck.profile.id,
        signedError ?? new Error("Missing signedUrl"),
      );
      return { ok: false, error: SIGNED_URL_FALLBACK_ERROR };
    }

    return {
      ok: true,
      data: {
        signedUrl: signedData.signedUrl,
        fileName: attachment.file_name ?? "prescription",
      },
    };
  } catch (error) {
    logDoctorActionFailure(
      "getAttachmentSignedUrl",
      doctorCheck.profile.id,
      error,
    );
    return { ok: false, error: SIGNED_URL_FALLBACK_ERROR };
  }
}
