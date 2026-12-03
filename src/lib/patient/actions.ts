"use server";

import { revalidatePath } from "next/cache";
import {
  logPatientActionFailure,
  PATIENT_AUTH_ERROR,
  type PostgrestLikeError,
  requirePatientProfile,
} from "@/lib/patient/guard";
import {
  type BookSlotInput,
  bookSlotInputSchema,
  type CancelAppointmentInput,
  cancelAppointmentInputSchema,
} from "@/lib/patient/schemas";
import { createClient } from "@/lib/supabase/server";
import {
  type ActionResult,
  type Appointment,
  appointmentSchema,
} from "@/lib/types/domain";

const APPOINTMENT_SELECT_COLUMNS =
  "id, slot_id, patient_id, doctor_id, status, reason_for_visit, medical_history, doctor_observations, booked_by, created_at, updated_at";

const SLOT_CONFLICT_ERROR =
  "Another booking just took that slot. Refresh and choose another slot.";
const BOOK_FALLBACK_ERROR =
  "Unable to book the appointment right now. Please try again.";
const CANCEL_FALLBACK_ERROR =
  "Unable to cancel the appointment right now. Please try again.";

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
