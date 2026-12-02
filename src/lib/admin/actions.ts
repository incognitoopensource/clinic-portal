"use server";

import { revalidatePath } from "next/cache";
import { getSessionProfile } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import {
  type ActionResult,
  type Profile,
  profileSchema,
  type Slot,
  slotSchema,
} from "@/lib/types/domain";
import {
  type CreateDoctorSlotsInput,
  createDoctorSlotsSchema,
  type SlotMutationInput,
  slotMutationSchema,
  type UpdateStaffProfileInput,
  updateStaffProfileSchema,
} from "@/lib/admin/schemas";
import {
  findOverlappingSlotWindow,
  generateSlotWindows,
} from "@/lib/admin/slots";

const PROFILE_SELECT_COLUMNS =
  "id, email, full_name, role, status, specialty, phone, created_at, updated_at";

const SLOT_SELECT_COLUMNS =
  "id, doctor_id, starts_at, ends_at, status, notes, created_by, created_at, updated_at";

const ADMIN_AUTH_ERROR = "Only active clinic admins can perform this action.";

type AdminGuardResult =
  | { ok: true; profile: Profile }
  | { ok: false; error: string };

interface PostgrestLikeError {
  code?: string;
  message?: string;
}

async function requireAdminProfile(): Promise<AdminGuardResult> {
  const profile = await getSessionProfile();
  if (!profile || profile.role !== "admin" || profile.status !== "active") {
    return { ok: false, error: ADMIN_AUTH_ERROR };
  }
  return { ok: true, profile };
}

function getOptionalFormString(
  formData: FormData,
  key: string,
): string | undefined {
  const value = formData.get(key);
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseStaffPayload(input: FormData | UpdateStaffProfileInput): unknown {
  if (!(input instanceof FormData)) {
    return input;
  }
  return {
    profileId: input.get("profileId"),
    role: input.get("role"),
    status: input.get("status"),
    specialty: input.get("specialty"),
  };
}

function parseCreateSlotsPayload(
  input: FormData | CreateDoctorSlotsInput,
): unknown {
  if (!(input instanceof FormData)) {
    return input;
  }
  return {
    doctorId: input.get("doctorId"),
    date: input.get("date"),
    startTime: input.get("startTime"),
    endTime: input.get("endTime"),
    mode: getOptionalFormString(input, "mode") ?? "interval",
    intervalMinutes: getOptionalFormString(input, "intervalMinutes"),
    timezoneOffsetMinutes:
      getOptionalFormString(input, "timezoneOffsetMinutes") ?? 0,
    notes: input.get("notes"),
  };
}

function parseSlotMutationPayload(input: FormData | SlotMutationInput): unknown {
  if (!(input instanceof FormData)) {
    return input;
  }
  return {
    slotId: input.get("slotId"),
  };
}

function mapSlotDbError(
  error: PostgrestLikeError,
  fallbackMessage: string,
): string {
  switch (error.code) {
    case "23P01":
      return "One or more slots overlap an existing slot for this doctor.";
    case "23505":
      return "A slot already exists for this doctor at the selected time.";
    case "23503":
      return "This slot is linked to an existing or historical appointment and cannot be deleted. Block it instead to prevent new bookings.";
    case "22023":
      return "Slots can only be created for an active doctor profile.";
    case "P0001":
      return "Booked slots cannot be modified or deleted while an active appointment exists.";
    case "42501":
      return ADMIN_AUTH_ERROR;
    default:
      return fallbackMessage;
  }
}

function revalidateAdminPaths(paths: readonly string[]) {
  for (const target of paths) {
    revalidatePath(target);
  }
}

/**
 * Updates a clinic user's `role`, `status`, and optional doctor `specialty`.
 * Enforces AD-1/AD-2 via active admin verification and prevents self-lockout.
 */
export async function updateStaffProfileAction(
  input: FormData | UpdateStaffProfileInput,
): Promise<ActionResult<Profile>> {
  const adminCheck = await requireAdminProfile();
  if (!adminCheck.ok) {
    return adminCheck;
  }

  const parsed = updateStaffProfileSchema.safeParse(parseStaffPayload(input));
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        "Invalid staff role update details.",
    };
  }

  const { profileId, role, status, specialty } = parsed.data;

  if (profileId === adminCheck.profile.id) {
    if (role !== "admin") {
      return {
        ok: false,
        error: "You cannot demote your own administrator role.",
      };
    }
    if (status !== "active") {
      return {
        ok: false,
        error: "You cannot deactivate your own administrator account.",
      };
    }
  }

  const normalizedSpecialty = role === "doctor" ? specialty : null;

  try {
    const supabase = await createClient();
    const { data: updatedRow, error } = await supabase
      .from("profiles")
      .update({
        role,
        status,
        specialty: normalizedSpecialty,
      })
      .eq("id", profileId)
      .select(PROFILE_SELECT_COLUMNS)
      .maybeSingle();

    if (error) {
      return {
        ok: false,
        error: mapSlotDbError(
          error,
          "Unable to update staff profile right now. Please try again.",
        ),
      };
    }

    if (!updatedRow) {
      return { ok: false, error: "Staff profile not found." };
    }

    const parsedProfile = profileSchema.safeParse(updatedRow);
    if (!parsedProfile.success) {
      return {
        ok: false,
        error: "Updated staff profile returned unexpected data.",
      };
    }

    revalidateAdminPaths(["/admin", "/admin/staff", "/admin/slots"]);
    return { ok: true, data: parsedProfile.data };
  } catch {
    return {
      ok: false,
      error: "Unable to update staff profile right now. Please try again.",
    };
  }
}

/**
 * Generates and inserts single or contiguous interval `available` slots for
 * an active doctor (`AD-5`), rejecting past windows, non-divisible ranges,
 * non-doctor targets, and overlapping slots.
 */
export async function createDoctorSlotsAction(
  input: FormData | CreateDoctorSlotsInput,
): Promise<ActionResult<Slot[]>> {
  const adminCheck = await requireAdminProfile();
  if (!adminCheck.ok) {
    return adminCheck;
  }

  const parsed = createDoctorSlotsSchema.safeParse(
    parseCreateSlotsPayload(input),
  );
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Invalid slot schedule details.",
    };
  }

  const {
    doctorId,
    date,
    startTime,
    endTime,
    mode,
    intervalMinutes,
    timezoneOffsetMinutes,
    notes,
  } = parsed.data;

  const windowsResult = generateSlotWindows({
    date,
    startTime,
    endTime,
    mode,
    intervalMinutes,
    timezoneOffsetMinutes,
  });
  if (!windowsResult.ok) {
    return windowsResult;
  }

  const windows = windowsResult.data;
  if (windows.length === 0) {
    return { ok: false, error: "No slots could be generated for that range." };
  }

  try {
    const supabase = await createClient();

    const { data: doctorProfile, error: doctorError } = await supabase
      .from("profiles")
      .select("id, role, status")
      .eq("id", doctorId)
      .maybeSingle();

    if (doctorError) {
      return {
        ok: false,
        error: "Unable to verify selected doctor. Please try again.",
      };
    }

    if (
      !doctorProfile ||
      doctorProfile.role !== "doctor" ||
      doctorProfile.status !== "active"
    ) {
      return {
        ok: false,
        error: "Slots can only be created for an active doctor profile.",
      };
    }

    const rangeStart = windows[0]!.startsAt;
    const rangeEnd = windows[windows.length - 1]!.endsAt;

    const { data: existingSlots, error: overlapQueryError } = await supabase
      .from("slots")
      .select("id, starts_at, ends_at")
      .eq("doctor_id", doctorId)
      .lt("starts_at", rangeEnd)
      .gt("ends_at", rangeStart);

    if (overlapQueryError) {
      return {
        ok: false,
        error: "Unable to check existing doctor schedule for overlaps.",
      };
    }

    const conflict = findOverlappingSlotWindow(windows, existingSlots ?? []);
    if (conflict) {
      return {
        ok: false,
        error: "One or more slots overlap an existing slot for this doctor.",
      };
    }

    const rowsToInsert = windows.map((window) => ({
      doctor_id: doctorId,
      starts_at: window.startsAt,
      ends_at: window.endsAt,
      status: "available" as const,
      notes: notes ?? null,
      created_by: adminCheck.profile.id,
    }));

    const { data: insertedRows, error: insertError } = await supabase
      .from("slots")
      .insert(rowsToInsert)
      .select(SLOT_SELECT_COLUMNS);

    if (insertError) {
      return {
        ok: false,
        error: mapSlotDbError(
          insertError,
          "Unable to create slots right now. Please try again.",
        ),
      };
    }

    const parsedSlots: Slot[] = [];
    for (const row of insertedRows ?? []) {
      const slotParsed = slotSchema.safeParse(row);
      if (!slotParsed.success) {
        return {
          ok: false,
          error: "Created slots returned unexpected data.",
        };
      }
      parsedSlots.push(slotParsed.data);
    }

    revalidateAdminPaths(["/admin", "/admin/slots"]);
    return { ok: true, data: parsedSlots };
  } catch {
    return {
      ok: false,
      error: "Unable to create slots right now. Please try again.",
    };
  }
}

/**
 * Flips an unbooked slot between `available` and `blocked`.
 * Rejects `booked` slots both pre-update and via Postgres `P0001`.
 */
export async function toggleSlotBlockAction(
  input: FormData | SlotMutationInput,
): Promise<ActionResult<Slot>> {
  const adminCheck = await requireAdminProfile();
  if (!adminCheck.ok) {
    return adminCheck;
  }

  const parsed = slotMutationSchema.safeParse(parseSlotMutationPayload(input));
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid slot identifier.",
    };
  }

  try {
    const supabase = await createClient();
    const { data: existingRow, error: fetchError } = await supabase
      .from("slots")
      .select(SLOT_SELECT_COLUMNS)
      .eq("id", parsed.data.slotId)
      .maybeSingle();

    if (fetchError) {
      return {
        ok: false,
        error: "Unable to load slot details. Please try again.",
      };
    }

    if (!existingRow) {
      return { ok: false, error: "Slot not found." };
    }

    const existingParsed = slotSchema.safeParse(existingRow);
    if (!existingParsed.success) {
      return { ok: false, error: "Slot record is invalid." };
    }

    if (existingParsed.data.status === "booked") {
      return {
        ok: false,
        error:
          "Booked slots cannot be blocked or unblocked while an appointment is active.",
      };
    }

    const { data: doctorProfile, error: doctorError } = await supabase
      .from("profiles")
      .select("id, role, status")
      .eq("id", existingParsed.data.doctor_id)
      .maybeSingle();

    if (doctorError) {
      return {
        ok: false,
        error: "Unable to verify slot doctor profile. Please try again.",
      };
    }

    if (
      !doctorProfile ||
      doctorProfile.role !== "doctor" ||
      doctorProfile.status !== "active"
    ) {
      return {
        ok: false,
        error:
          "Slots for an inactive or non-doctor profile cannot be updated. Reactivate the doctor or delete the unbooked slot instead.",
      };
    }

    const nextStatus =
      existingParsed.data.status === "available" ? "blocked" : "available";

    const { data: updatedRow, error: updateError } = await supabase
      .from("slots")
      .update({ status: nextStatus })
      .eq("id", existingParsed.data.id)
      .eq("status", existingParsed.data.status)
      .select(SLOT_SELECT_COLUMNS)
      .maybeSingle();

    if (updateError) {
      return {
        ok: false,
        error: mapSlotDbError(
          updateError,
          "Unable to update slot status. Please try again.",
        ),
      };
    }

    if (!updatedRow) {
      return {
        ok: false,
        error: "Slot status changed concurrently. Please refresh and try again.",
      };
    }

    const parsedUpdated = slotSchema.safeParse(updatedRow);
    if (!parsedUpdated.success) {
      return {
        ok: false,
        error: "Updated slot returned unexpected data.",
      };
    }

    revalidateAdminPaths(["/admin", "/admin/slots"]);
    return { ok: true, data: parsedUpdated.data };
  } catch {
    return {
      ok: false,
      error: "Unable to update slot status. Please try again.",
    };
  }
}

/**
 * Deletes an unbooked (`available` or `blocked`) slot if it has no linked
 * appointments. Rejects `booked` slots and maps FK `23503` cleanly.
 */
export async function deleteSlotAction(
  input: FormData | SlotMutationInput,
): Promise<ActionResult<Slot>> {
  const adminCheck = await requireAdminProfile();
  if (!adminCheck.ok) {
    return adminCheck;
  }

  const parsed = slotMutationSchema.safeParse(parseSlotMutationPayload(input));
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid slot identifier.",
    };
  }

  try {
    const supabase = await createClient();
    const { data: existingRow, error: fetchError } = await supabase
      .from("slots")
      .select(SLOT_SELECT_COLUMNS)
      .eq("id", parsed.data.slotId)
      .maybeSingle();

    if (fetchError) {
      return {
        ok: false,
        error: "Unable to load slot details. Please try again.",
      };
    }

    if (!existingRow) {
      return { ok: false, error: "Slot not found." };
    }

    const existingParsed = slotSchema.safeParse(existingRow);
    if (!existingParsed.success) {
      return { ok: false, error: "Slot record is invalid." };
    }

    if (existingParsed.data.status === "booked") {
      return {
        ok: false,
        error:
          "Booked slots cannot be deleted. Cancel the appointment first.",
      };
    }

    const { data: deletedRow, error: deleteError } = await supabase
      .from("slots")
      .delete()
      .eq("id", existingParsed.data.id)
      .neq("status", "booked")
      .select(SLOT_SELECT_COLUMNS)
      .maybeSingle();

    if (deleteError) {
      return {
        ok: false,
        error: mapSlotDbError(
          deleteError,
          "Unable to delete slot. Please try again.",
        ),
      };
    }

    if (!deletedRow) {
      return {
        ok: false,
        error:
          "Slot could not be deleted because it was modified or booked concurrently.",
      };
    }

    const parsedDeleted = slotSchema.safeParse(deletedRow);
    if (!parsedDeleted.success) {
      return {
        ok: false,
        error: "Deleted slot returned unexpected data.",
      };
    }

    revalidateAdminPaths(["/admin", "/admin/slots"]);
    return { ok: true, data: parsedDeleted.data };
  } catch {
    return {
      ok: false,
      error: "Unable to delete slot. Please try again.",
    };
  }
}
