"use server";

import { createClient } from "@/lib/supabase/server";
import {
  ADMIN_AUTH_ERROR,
  logActionFailure,
  type PostgrestLikeError,
  revalidateAdminPaths,
  requireAdminProfile,
} from "@/lib/admin/guard";
import {
  type AssignAppointmentInput,
  assignAppointmentSchema,
  type CancelAppointmentInput,
  cancelAppointmentSchema,
  type RescheduleAppointmentInput,
  rescheduleAppointmentSchema,
} from "@/lib/admin/schemas";
import {
  type ActionResult,
  type Appointment,
  appointmentSchema,
} from "@/lib/types/domain";

const APPOINTMENT_SELECT_COLUMNS =
  "id, slot_id, patient_id, doctor_id, status, reason_for_visit, medical_history, doctor_observations, booked_by, created_at, updated_at";

const APPOINTMENT_PATHS = [
  "/admin",
  "/admin/appointments",
  "/admin/slots",
] as const;

const SLOT_RACE_ERROR =
  "Another booking just took that slot. Refresh the appointment list and choose another slot.";
const ASSIGN_FALLBACK_ERROR =
  "Unable to assign the appointment right now. Please try again.";
const CANCEL_FALLBACK_ERROR =
  "Unable to cancel the appointment right now. Please try again.";
const RESCHEDULE_FALLBACK_ERROR =
  "Unable to reschedule the appointment right now. Please try again.";

function parseAssignPayload(
  input: FormData | AssignAppointmentInput,
): unknown {
  if (!(input instanceof FormData)) {
    return input;
  }
  return {
    slotId: input.get("slotId"),
    patientId: input.get("patientId"),
    note: input.get("note"),
  };
}

function parseCancelPayload(
  input: FormData | CancelAppointmentInput,
): unknown {
  if (!(input instanceof FormData)) {
    return input;
  }
  return { appointmentId: input.get("appointmentId") };
}

function parseReschedulePayload(
  input: FormData | RescheduleAppointmentInput,
): unknown {
  if (!(input instanceof FormData)) {
    return input;
  }
  return {
    appointmentId: input.get("appointmentId"),
    slotId: input.get("slotId"),
  };
}

/**
 * Composite-returning RPCs surface as a single object through PostgREST, but
 * tolerate the array shape too so the parsing stays stable.
 */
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

function mapAssignError(error: PostgrestLikeError): string {
  switch (error.code) {
    case "42501":
      return ADMIN_AUTH_ERROR;
    case "22023": {
      const message = error.message ?? "";
      if (/patient/i.test(message)) {
        return "Select an active patient before assigning this slot.";
      }
      return "Select an available slot for an active doctor before assigning the patient.";
    }
    case "P0002":
      return "That slot no longer exists. Refresh the appointment list and choose another slot.";
    case "P0001": {
      const message = error.message ?? "";
      if (/expired|already started|ends_at/i.test(message)) {
        return "That slot has already started. Choose another future slot.";
      }
      if (/doctor is not active/i.test(message)) {
        return "This slot's doctor is no longer active. Choose another slot.";
      }
      return "That slot is no longer available. Refresh and choose another slot.";
    }
    case "23505":
      return SLOT_RACE_ERROR;
    default:
      return ASSIGN_FALLBACK_ERROR;
  }
}

function mapCancelError(error: PostgrestLikeError): string {
  switch (error.code) {
    case "42501":
      return ADMIN_AUTH_ERROR;
    case "P0001":
      return "Only scheduled appointments can be cancelled from reception.";
    default:
      return CANCEL_FALLBACK_ERROR;
  }
}

function mapRescheduleError(error: PostgrestLikeError): string {
  const message = error.message ?? "";
  switch (error.code) {
    case "42501":
      return ADMIN_AUTH_ERROR;
    case "22023":
      if (/different doctor/i.test(message)) {
        return "Choose an available slot for the appointment's own doctor.";
      }
      if (/different slot/i.test(message)) {
        return "Select a different slot to reschedule this appointment.";
      }
      return "That slot cannot be used for this appointment.";
    case "P0002":
      return "The appointment or target slot no longer exists. Refresh and try again.";
    case "P0001":
      if (/Only scheduled appointments/i.test(message)) {
        return "Only scheduled appointments can be rescheduled.";
      }
      if (/already started|expired/i.test(message)) {
        return "That slot has already started. Choose another future slot.";
      }
      if (/doctor is not active/i.test(message)) {
        return "This appointment's doctor is no longer active, so it cannot be rescheduled.";
      }
      return "That slot is no longer available. Refresh and choose another slot.";
    case "23505":
      return SLOT_RACE_ERROR;
    default:
      return RESCHEDULE_FALLBACK_ERROR;
  }
}

/**
 * Assigns an active patient to an available slot through the atomic
 * `book_appointment_slot` RPC (`AD-3`). The optional reception note lands in
 * `reason_for_visit`.
 */
export async function assignAppointmentAction(
  input: FormData | AssignAppointmentInput,
): Promise<ActionResult<Appointment>> {
  const adminCheck = await requireAdminProfile();
  if (!adminCheck.ok) {
    return adminCheck;
  }

  const parsed = assignAppointmentSchema.safeParse(parseAssignPayload(input));
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Invalid appointment details.",
    };
  }

  const { slotId, patientId, note } = parsed.data;

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("book_appointment_slot", {
      p_slot_id: slotId,
      p_patient_id: patientId,
      p_reason_for_visit: note,
      p_medical_history: null,
    });

    if (error) {
      logActionFailure("assignAppointment", adminCheck.profile.id, error);
      return { ok: false, error: mapAssignError(error) };
    }

    const appointment = parseAppointmentRow(data);
    if (!appointment) {
      return {
        ok: false,
        error: "The created appointment returned unexpected data.",
      };
    }

    revalidateAdminPaths(APPOINTMENT_PATHS);
    return { ok: true, data: appointment };
  } catch (error) {
    logActionFailure("assignAppointment", adminCheck.profile.id, error);
    return { ok: false, error: ASSIGN_FALLBACK_ERROR };
  }
}

/**
 * Cancels a `scheduled` appointment with a single compare-and-set update. The
 * AD-6 status guard and `release_slot_on_appointment_cancel` trigger keep
 * illegal transitions and slot release inside the same statement.
 */
export async function cancelAppointmentAction(
  input: FormData | CancelAppointmentInput,
): Promise<ActionResult<Appointment>> {
  const adminCheck = await requireAdminProfile();
  if (!adminCheck.ok) {
    return adminCheck;
  }

  const parsed = cancelAppointmentSchema.safeParse(parseCancelPayload(input));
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
      .eq("status", "scheduled")
      .select(APPOINTMENT_SELECT_COLUMNS)
      .maybeSingle();

    if (error) {
      logActionFailure("cancelAppointment", adminCheck.profile.id, error);
      return { ok: false, error: mapCancelError(error) };
    }

    if (!data) {
      return {
        ok: false,
        error:
          "Only scheduled appointments can be cancelled from reception. Refresh the appointment list and try again.",
      };
    }

    const appointment = parseAppointmentRow(data);
    if (!appointment) {
      return {
        ok: false,
        error: "The cancelled appointment returned unexpected data.",
      };
    }

    revalidateAdminPaths(APPOINTMENT_PATHS);
    return { ok: true, data: appointment };
  } catch (error) {
    logActionFailure("cancelAppointment", adminCheck.profile.id, error);
    return { ok: false, error: CANCEL_FALLBACK_ERROR };
  }
}

/**
 * Moves a `scheduled` appointment to another available future slot of the same
 * doctor through the atomic `reschedule_appointment_slot` RPC. The appointment
 * row (and its attachments/history) is preserved.
 */
export async function rescheduleAppointmentAction(
  input: FormData | RescheduleAppointmentInput,
): Promise<ActionResult<Appointment>> {
  const adminCheck = await requireAdminProfile();
  if (!adminCheck.ok) {
    return adminCheck;
  }

  const parsed = rescheduleAppointmentSchema.safeParse(
    parseReschedulePayload(input),
  );
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Invalid reschedule details.",
    };
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc(
      "reschedule_appointment_slot",
      {
        p_appointment_id: parsed.data.appointmentId,
        p_slot_id: parsed.data.slotId,
      },
    );

    if (error) {
      logActionFailure("rescheduleAppointment", adminCheck.profile.id, error);
      return { ok: false, error: mapRescheduleError(error) };
    }

    const appointment = parseAppointmentRow(data);
    if (!appointment) {
      return {
        ok: false,
        error: "The rescheduled appointment returned unexpected data.",
      };
    }

    revalidateAdminPaths(APPOINTMENT_PATHS);
    return { ok: true, data: appointment };
  } catch (error) {
    logActionFailure("rescheduleAppointment", adminCheck.profile.id, error);
    return { ok: false, error: RESCHEDULE_FALLBACK_ERROR };
  }
}
