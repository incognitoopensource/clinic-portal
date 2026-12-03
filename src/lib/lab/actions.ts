"use server";

import { revalidatePath } from "next/cache";
import {
  sanitizeFileName,
  validateClinicFileUpload,
} from "@/lib/clinic-files";
import {
  LAB_AUTH_ERROR,
  logLabActionFailure,
  type PostgrestLikeError,
  requireLabProfile,
} from "@/lib/lab/guard";
import {
  type SaveLabResultNotesInput,
  saveLabResultNotesSchema,
  type UpdateLabOrderStatusInput,
  updateLabOrderStatusSchema,
  uploadLabReportSchema,
} from "@/lib/lab/schemas";
import { LAB_ORDER_SELECT_COLUMNS } from "@/lib/lab/select-columns";
import { createClient } from "@/lib/supabase/server";
import {
  type ActionResult,
  canTransitionLabOrderStatus,
  type LabOrder,
  labOrderSchema,
  type LabOrderStatus,
} from "@/lib/types/domain";

const CLINIC_FILES_BUCKET = "clinic-files";

const UPDATE_FALLBACK_ERROR =
  "Unable to update the lab order right now. Please try again.";
const UPLOAD_FALLBACK_ERROR =
  "Unable to upload the lab report right now. Please try again.";
const ORDER_NOT_FOUND_ERROR = "Lab order not found.";
const CONCURRENT_STATUS_ERROR =
  "Order status changed concurrently. Refresh and try again.";
const COMPLETED_STATUS_ERROR =
  "Completed lab orders can no longer be updated.";
const COMPLETED_RESULT_ERROR =
  "Completed lab orders are locked. Results and the report can no longer be changed.";
const COMPLETION_REQUIRES_RESULT_ERROR =
  "Add result notes or attach a report before completing this test.";
const UPDATE_UNVERIFIED_ERROR =
  "The lab order was updated, but the new state could not be verified. Refresh to see it.";
const UPLOAD_UNVERIFIED_ERROR =
  "The report was uploaded, but its record could not be verified. Refresh to see it.";

const LAB_STATUS_LABELS: Record<LabOrderStatus, string> = {
  ordered: "Ordered",
  sample_collected: "Sample collected",
  completed: "Completed",
};

function buildTransitionError(
  from: LabOrderStatus,
  to: LabOrderStatus,
): string {
  const fromLabel = LAB_STATUS_LABELS[from];
  const article = /^[aeiou]/i.test(fromLabel) ? "an" : "a";
  return `Cannot move ${article} ${fromLabel} test to ${LAB_STATUS_LABELS[to]}. Tests move Ordered → Sample collected → Completed.`;
}

function parseOrderRow(data: unknown): LabOrder | null {
  const row = Array.isArray(data) ? (data[0] ?? null) : data;
  if (!row) {
    return null;
  }
  const parsed = labOrderSchema.safeParse(row);
  return parsed.success ? parsed.data : null;
}

function mapLabMutationError(
  error: PostgrestLikeError,
  fallback: string,
): string {
  switch (error.code) {
    case "42501":
      return LAB_AUTH_ERROR;
    case "P0001":
      return error.message ?? fallback;
    default:
      return fallback;
  }
}

function hasStoredResult(order: {
  result_notes: string | null;
  report_storage_path: string | null;
}): boolean {
  const notes = (order.result_notes ?? "").trim();
  const report = (order.report_storage_path ?? "").trim();
  return notes.length > 0 || report.length > 0;
}

function isCompletedStatus(status: string): boolean {
  return status === "completed";
}

/**
 * AD-2 & AD-6: the single atomic status path for a lab order. The guard
 * resolves the actor server-side, the read confirms the current status, and
 * the conditional update fails closed when the row moved in between.
 * `updated_by` is stamped in the same UPDATE because the
 * `guard_lab_order_update` trigger rejects a lab write that does not match
 * `auth.uid()`. Completion is gated here and re-checked by the database
 * trigger installed in migration `0008`.
 */
export async function updateLabOrderStatusAction(
  input: UpdateLabOrderStatusInput,
): Promise<ActionResult<LabOrder>> {
  const labCheck = await requireLabProfile();
  if (!labCheck.ok) {
    return labCheck;
  }

  const parsed = updateLabOrderStatusSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Select a valid lab order.",
    };
  }

  try {
    const supabase = await createClient();
    const { data: existing, error: fetchError } = await supabase
      .from("lab_orders")
      .select("id, status, result_notes, report_storage_path")
      .eq("id", parsed.data.orderId)
      .maybeSingle();

    if (fetchError) {
      logLabActionFailure(
        "updateStatus:fetch",
        labCheck.profile.id,
        fetchError,
      );
      return {
        ok: false,
        error: mapLabMutationError(fetchError, UPDATE_FALLBACK_ERROR),
      };
    }

    if (!existing) {
      return { ok: false, error: ORDER_NOT_FOUND_ERROR };
    }

    const currentStatus = labOrderSchema.shape.status.safeParse(
      existing.status,
    );
    if (!currentStatus.success) {
      return { ok: false, error: UPDATE_FALLBACK_ERROR };
    }

    if (isCompletedStatus(currentStatus.data)) {
      return { ok: false, error: COMPLETED_STATUS_ERROR };
    }

    if (
      !canTransitionLabOrderStatus(currentStatus.data, parsed.data.status)
    ) {
      return {
        ok: false,
        error: buildTransitionError(currentStatus.data, parsed.data.status),
      };
    }

    if (parsed.data.status === "completed" && !hasStoredResult(existing)) {
      return { ok: false, error: COMPLETION_REQUIRES_RESULT_ERROR };
    }

    const { data: updated, error: updateError } = await supabase
      .from("lab_orders")
      .update({
        status: parsed.data.status,
        updated_by: labCheck.profile.id,
      })
      .eq("id", parsed.data.orderId)
      .eq("status", currentStatus.data)
      .select(LAB_ORDER_SELECT_COLUMNS)
      .maybeSingle();

    if (updateError) {
      logLabActionFailure(
        "updateStatus:update",
        labCheck.profile.id,
        updateError,
      );
      return {
        ok: false,
        error: mapLabMutationError(updateError, UPDATE_FALLBACK_ERROR),
      };
    }

    if (!updated) {
      return { ok: false, error: CONCURRENT_STATUS_ERROR };
    }

    const order = parseOrderRow(updated);
    if (!order) {
      logLabActionFailure(
        "updateStatus:parse",
        labCheck.profile.id,
        new Error("Updated lab order failed schema validation"),
      );
      revalidatePath("/lab");
      return { ok: false, error: UPDATE_UNVERIFIED_ERROR };
    }

    revalidatePath("/lab");
    return { ok: true, data: order };
  } catch (error) {
    logLabActionFailure("updateStatus", labCheck.profile.id, error);
    return { ok: false, error: UPDATE_FALLBACK_ERROR };
  }
}

/**
 * Stores free-text result notes on an `ordered` or `sample_collected` lab
 * order. Blank input clears the field. Completed orders are frozen by the
 * action, the conditional update, and the `0008` trigger.
 */
export async function saveLabResultNotesAction(
  input: SaveLabResultNotesInput,
): Promise<ActionResult<LabOrder>> {
  const labCheck = await requireLabProfile();
  if (!labCheck.ok) {
    return labCheck;
  }

  const parsed = saveLabResultNotesSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Enter valid lab result notes.",
    };
  }

  try {
    const supabase = await createClient();
    const { data: existing, error: fetchError } = await supabase
      .from("lab_orders")
      .select("id, status, updated_at")
      .eq("id", parsed.data.orderId)
      .maybeSingle();

    if (fetchError) {
      logLabActionFailure("saveResultNotes:fetch", labCheck.profile.id, fetchError);
      return {
        ok: false,
        error: mapLabMutationError(fetchError, UPDATE_FALLBACK_ERROR),
      };
    }

    if (!existing) {
      return { ok: false, error: ORDER_NOT_FOUND_ERROR };
    }

    const currentStatus = labOrderSchema.shape.status.safeParse(
      existing.status,
    );
    if (!currentStatus.success) {
      return { ok: false, error: UPDATE_FALLBACK_ERROR };
    }

    if (isCompletedStatus(currentStatus.data)) {
      return { ok: false, error: COMPLETED_RESULT_ERROR };
    }

    const { data: updated, error: updateError } = await supabase
      .from("lab_orders")
      .update({
        result_notes: parsed.data.resultNotes,
        updated_by: labCheck.profile.id,
      })
      .eq("id", parsed.data.orderId)
      .eq("status", currentStatus.data)
      .eq("updated_at", existing.updated_at)
      .select(LAB_ORDER_SELECT_COLUMNS)
      .maybeSingle();

    if (updateError) {
      logLabActionFailure(
        "saveResultNotes:update",
        labCheck.profile.id,
        updateError,
      );
      return {
        ok: false,
        error: mapLabMutationError(updateError, UPDATE_FALLBACK_ERROR),
      };
    }

    if (!updated) {
      return { ok: false, error: CONCURRENT_STATUS_ERROR };
    }

    const order = parseOrderRow(updated);
    if (!order) {
      logLabActionFailure(
        "saveResultNotes:parse",
        labCheck.profile.id,
        new Error("Updated lab order failed schema validation"),
      );
      revalidatePath("/lab");
      return { ok: false, error: UPDATE_UNVERIFIED_ERROR };
    }

    revalidatePath("/lab");
    return { ok: true, data: order };
  } catch (error) {
    logLabActionFailure("saveResultNotes", labCheck.profile.id, error);
    return { ok: false, error: UPDATE_FALLBACK_ERROR };
  }
}

async function removeStoredReport(
  supabase: Awaited<ReturnType<typeof createClient>>,
  actorId: string,
  storagePath: string,
  action: string,
) {
  const { error: removeError } = await supabase.storage
    .from(CLINIC_FILES_BUCKET)
    .remove([storagePath]);
  if (removeError) {
    logLabActionFailure(action, actorId, removeError);
  }
}

/**
 * AD-4: uploads a validated PDF/image report to the private `clinic-files`
 * bucket under `lab-reports/{orderId}/`, then records its path, display name,
 * and MIME type on the lab order. The Storage object is removed again when the
 * metadata write fails, and a superseded pre-completion report is deleted once
 * the replacement lands.
 */
export async function uploadLabReportAction(
  input: FormData,
): Promise<ActionResult<LabOrder>> {
  const labCheck = await requireLabProfile();
  if (!labCheck.ok) {
    return labCheck;
  }

  if (!(input instanceof FormData)) {
    return { ok: false, error: "Invalid report upload payload." };
  }

  const parsedInput = uploadLabReportSchema.safeParse({
    orderId: input.get("orderId"),
  });
  if (!parsedInput.success) {
    return {
      ok: false,
      error: parsedInput.error.issues[0]?.message ?? "Select a valid lab order.",
    };
  }

  const fileCheck = await validateClinicFileUpload(input.get("file"), "report");
  if (!fileCheck.ok) {
    return fileCheck;
  }

  const { orderId } = parsedInput.data;
  const { file, mimeType } = fileCheck;

  try {
    const supabase = await createClient();
    const { data: existing, error: fetchError } = await supabase
      .from("lab_orders")
      .select("id, status, result_notes, report_storage_path")
      .eq("id", orderId)
      .maybeSingle();

    if (fetchError) {
      logLabActionFailure("uploadReport:fetch", labCheck.profile.id, fetchError);
      return {
        ok: false,
        error: mapLabMutationError(fetchError, UPLOAD_FALLBACK_ERROR),
      };
    }

    if (!existing) {
      return { ok: false, error: ORDER_NOT_FOUND_ERROR };
    }

    if (isCompletedStatus(existing.status)) {
      return { ok: false, error: COMPLETED_RESULT_ERROR };
    }

    const safeName = sanitizeFileName(file.name, "report");
    const storagePath = `lab-reports/${orderId}/${crypto.randomUUID()}-${safeName}`;

    const { error: storageError } = await supabase.storage
      .from(CLINIC_FILES_BUCKET)
      .upload(storagePath, file, {
        contentType: mimeType,
        upsert: false,
      });

    if (storageError) {
      logLabActionFailure(
        "uploadReport:storage",
        labCheck.profile.id,
        storageError,
      );
      return {
        ok: false,
        error: mapLabMutationError(storageError, UPLOAD_FALLBACK_ERROR),
      };
    }

    let updateQuery = supabase
      .from("lab_orders")
      .update({
        report_storage_path: storagePath,
        report_file_name: safeName,
        report_mime_type: mimeType,
        updated_by: labCheck.profile.id,
      })
      .eq("id", orderId)
      .eq("status", existing.status);

    updateQuery = existing.report_storage_path
      ? updateQuery.eq("report_storage_path", existing.report_storage_path)
      : updateQuery.is("report_storage_path", null);

    let updated: unknown = null;
    let updateError: PostgrestLikeError | null = null;
    try {
      const result = await updateQuery
        .select(LAB_ORDER_SELECT_COLUMNS)
        .maybeSingle();
      updated = result.data;
      updateError = result.error;
    } catch (error) {
      await removeStoredReport(
        supabase,
        labCheck.profile.id,
        storagePath,
        "uploadReportRollback",
      );
      throw error;
    }

    if (updateError || !updated) {
      await removeStoredReport(
        supabase,
        labCheck.profile.id,
        storagePath,
        "uploadReportRollback",
      );
      if (updateError) {
        logLabActionFailure(
          "uploadReport:update",
          labCheck.profile.id,
          updateError,
        );
        return {
          ok: false,
          error: mapLabMutationError(updateError, UPLOAD_FALLBACK_ERROR),
        };
      }
      return { ok: false, error: CONCURRENT_STATUS_ERROR };
    }

    const order = parseOrderRow(updated);
    if (!order) {
      logLabActionFailure(
        "uploadReport:parse",
        labCheck.profile.id,
        new Error("Updated lab order failed schema validation"),
      );
      revalidatePath("/lab");
      return { ok: false, error: UPLOAD_UNVERIFIED_ERROR };
    }

    const supersededPath = existing.report_storage_path;
    if (supersededPath && supersededPath !== storagePath) {
      await removeStoredReport(
        supabase,
        labCheck.profile.id,
        supersededPath,
        "uploadReportCleanup",
      );
    }

    revalidatePath("/lab");
    return { ok: true, data: order };
  } catch (error) {
    logLabActionFailure("uploadReport", labCheck.profile.id, error);
    return { ok: false, error: UPLOAD_FALLBACK_ERROR };
  }
}
