"use server";

import { revalidatePath } from "next/cache";
import {
  logPharmacyActionFailure,
  PHARMACY_AUTH_ERROR,
  type PostgrestLikeError,
  requirePharmacyProfile,
} from "@/lib/pharmacy/guard";
import {
  type AdvancePharmacyOrderStatusInput,
  advancePharmacyOrderStatusSchema,
} from "@/lib/pharmacy/schemas";
import { createClient } from "@/lib/supabase/server";
import {
  type ActionResult,
  canTransitionPharmacyOrderStatus,
  type PharmacyOrder,
  pharmacyOrderSchema,
  type PharmacyOrderStatus,
} from "@/lib/types/domain";

const PHARMACY_ORDER_SELECT_COLUMNS =
  "id, appointment_id, patient_id, doctor_id, status, items, notes, updated_by, created_at, updated_at";

const UPDATE_FALLBACK_ERROR =
  "Unable to update the medication order right now. Please try again.";
const ORDER_NOT_FOUND_ERROR = "Medication order not found.";
const CONCURRENT_STATUS_ERROR =
  "Order status changed concurrently. Refresh and try again.";
const UPDATE_UNVERIFIED_ERROR =
  "The medication order was updated, but the result could not be verified. Please refresh to confirm its new status.";

const STATUS_LABELS: Record<PharmacyOrderStatus, string> = {
  pending: "Pending",
  preparing: "Preparing",
  delivered: "Delivered",
};

function buildTransitionError(
  from: PharmacyOrderStatus,
  to: PharmacyOrderStatus,
): string {
  return `Cannot move a ${STATUS_LABELS[from]} order to ${STATUS_LABELS[to]}. Orders move Pending → Preparing → Delivered.`;
}

function parseOrderRow(data: unknown): PharmacyOrder | null {
  const row = Array.isArray(data) ? (data[0] ?? null) : data;
  if (!row) {
    return null;
  }
  const parsed = pharmacyOrderSchema.safeParse(row);
  return parsed.success ? parsed.data : null;
}

function mapPharmacyMutationError(
  error: PostgrestLikeError,
  fallback: string,
): string {
  switch (error.code) {
    case "42501":
      return PHARMACY_AUTH_ERROR;
    case "P0001":
      return error.message ?? fallback;
    default:
      return fallback;
  }
}

/**
 * AD-2 & AD-6: the single atomic advancement path for a medication order.
 * The guard resolves the actor server-side, the read confirms the current
 * status, and the conditional update fails closed when the row moved in
 * between. `updated_by` is stamped in the same UPDATE because the
 * `guard_pharmacy_order_update` trigger rejects a pharmacy write that does
 * not match `auth.uid()`.
 */
export async function advancePharmacyOrderStatusAction(
  input: AdvancePharmacyOrderStatusInput,
): Promise<ActionResult<PharmacyOrder>> {
  const pharmacyCheck = await requirePharmacyProfile();
  if (!pharmacyCheck.ok) {
    return pharmacyCheck;
  }

  const parsed = advancePharmacyOrderStatusSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Select a valid medication order.",
    };
  }

  try {
    const supabase = await createClient();
    const { data: existing, error: fetchError } = await supabase
      .from("pharmacy_orders")
      .select("id, status")
      .eq("id", parsed.data.orderId)
      .maybeSingle();

    if (fetchError) {
      logPharmacyActionFailure(
        "advanceStatus:fetch",
        pharmacyCheck.profile.id,
        fetchError,
      );
      return {
        ok: false,
        error: mapPharmacyMutationError(fetchError, UPDATE_FALLBACK_ERROR),
      };
    }

    if (!existing) {
      return { ok: false, error: ORDER_NOT_FOUND_ERROR };
    }

    const currentStatus = pharmacyOrderSchema.shape.status.safeParse(
      existing.status,
    );
    if (
      !currentStatus.success ||
      !canTransitionPharmacyOrderStatus(
        currentStatus.data,
        parsed.data.status,
      )
    ) {
      if (!currentStatus.success) {
        return { ok: false, error: UPDATE_FALLBACK_ERROR };
      }
      return {
        ok: false,
        error: buildTransitionError(currentStatus.data, parsed.data.status),
      };
    }

    const { data: updated, error: updateError } = await supabase
      .from("pharmacy_orders")
      .update({
        status: parsed.data.status,
        updated_by: pharmacyCheck.profile.id,
      })
      .eq("id", parsed.data.orderId)
      .eq("status", currentStatus.data)
      .select(PHARMACY_ORDER_SELECT_COLUMNS)
      .maybeSingle();

    if (updateError) {
      logPharmacyActionFailure(
        "advanceStatus:update",
        pharmacyCheck.profile.id,
        updateError,
      );
      return {
        ok: false,
        error: mapPharmacyMutationError(updateError, UPDATE_FALLBACK_ERROR),
      };
    }

    if (!updated) {
      return { ok: false, error: CONCURRENT_STATUS_ERROR };
    }

    const order = parseOrderRow(updated);
    if (!order) {
      logPharmacyActionFailure(
        "advanceStatus:parse",
        pharmacyCheck.profile.id,
        new Error("Updated pharmacy order failed schema validation"),
      );
      revalidatePath("/pharmacy");
      return { ok: false, error: UPDATE_UNVERIFIED_ERROR };
    }

    revalidatePath("/pharmacy");
    return { ok: true, data: order };
  } catch (error) {
    logPharmacyActionFailure(
      "advanceStatus",
      pharmacyCheck.profile.id,
      error,
    );
    return { ok: false, error: UPDATE_FALLBACK_ERROR };
  }
}
