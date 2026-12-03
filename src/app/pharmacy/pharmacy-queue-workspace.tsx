"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { formatSlotDate, formatSlotTime } from "@/lib/admin/date-display";
import { useHasMounted } from "@/lib/admin/use-has-mounted";
import { advancePharmacyOrderStatusAction } from "@/lib/pharmacy/actions";
import {
  PHARMACY_ORDER_TRANSITIONS,
  type PharmacyOrder,
  type PharmacyOrderStatus,
  type Profile,
} from "@/lib/types/domain";

interface PharmacyQueueWorkspaceProps {
  pharmacy: Profile;
  orders: PharmacyOrder[];
  profiles: Array<Pick<Profile, "id" | "full_name" | "role">>;
  loadError: string | null;
  skippedNotice: string | null;
  namesNotice: string | null;
  truncationNotice: string | null;
}

const PHARMACY_STATUS_STYLES: Record<PharmacyOrderStatus, string> = {
  pending: "bg-sky-50 text-sky-700 ring-sky-200",
  preparing: "bg-amber-50 text-amber-800 ring-amber-200",
  delivered: "bg-emerald-50 text-emerald-700 ring-emerald-200",
};

const PHARMACY_STATUS_LABELS: Record<PharmacyOrderStatus, string> = {
  pending: "Pending",
  preparing: "Preparing",
  delivered: "Delivered",
};

interface NextAction {
  status: PharmacyOrderStatus;
  label: string;
  pendingLabel: string;
}

const NEXT_ACTION_LABELS: Partial<Record<PharmacyOrderStatus, NextAction>> = {
  preparing: {
    status: "preparing",
    label: "Start preparing",
    pendingLabel: "Starting...",
  },
  delivered: {
    status: "delivered",
    label: "Mark delivered",
    pendingLabel: "Delivering...",
  },
};

function resolveNextAction(status: PharmacyOrderStatus): NextAction | null {
  const target = PHARMACY_ORDER_TRANSITIONS[status][0];
  const action = target ? NEXT_ACTION_LABELS[target] : undefined;
  return action ?? null;
}

export function PharmacyQueueWorkspace({
  pharmacy,
  orders,
  profiles,
  loadError,
  skippedNotice,
  namesNotice,
  truncationNotice,
}: PharmacyQueueWorkspaceProps) {
  const router = useRouter();
  const hasMounted = useHasMounted();

  const [prevOrders, setPrevOrders] = useState<PharmacyOrder[]>(orders);
  const [queue, setQueue] = useState<PharmacyOrder[]>(orders);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null);

  if (orders !== prevOrders) {
    setPrevOrders(orders);
    setQueue(orders);
  }

  const patientNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const profile of profiles) {
      if (profile.role === "patient") {
        names.set(profile.id, profile.full_name);
      }
    }
    return names;
  }, [profiles]);

  const doctorNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const profile of profiles) {
      if (profile.role === "doctor") {
        names.set(profile.id, profile.full_name);
      }
    }
    return names;
  }, [profiles]);

  const statusCounts = useMemo(() => {
    const counts: Record<PharmacyOrderStatus, number> = {
      pending: 0,
      preparing: 0,
      delivered: 0,
    };
    for (const order of queue) {
      counts[order.status] += 1;
    }
    return counts;
  }, [queue]);

  async function handleAdvance(
    order: PharmacyOrder,
    nextStatus: PharmacyOrderStatus,
  ) {
    if (pendingOrderId !== null) {
      return;
    }

    setPendingOrderId(order.id);
    setFeedback(null);
    try {
      const result = await advancePharmacyOrderStatusAction({
        orderId: order.id,
        status: nextStatus,
      });

      if (!result.ok) {
        setFeedback({ tone: "error", message: result.error });
        router.refresh();
        return;
      }

      const updated = result.data;
      setQueue((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      setFeedback({
        tone: "success",
        message: `Medication order marked as ${PHARMACY_STATUS_LABELS[updated.status]}.`,
      });
      router.refresh();
    } catch {
      setFeedback({
        tone: "error",
        message:
          "Unable to update the medication order right now. Please try again.",
      });
    } finally {
      setPendingOrderId(null);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
              Medication Fulfillment
            </p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
              Fulfillment queue
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
              Every medication order issued by clinic doctors, newest first.
              Review the prescribed medicines, then start preparing an order and
              mark it delivered once the handoff is complete.
            </p>
          </div>

          {loadError ? (
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600 ring-1 ring-slate-300">
              Queue unavailable
            </span>
          ) : (
            <div className="flex flex-wrap gap-2">
              <span className="inline-flex items-center rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-700 ring-1 ring-sky-200">
                Pending: {statusCounts.pending}
              </span>
              <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                Preparing: {statusCounts.preparing}
              </span>
              <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                Delivered: {statusCounts.delivered}
              </span>
            </div>
          )}
        </div>

        <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
          Signed in as {pharmacy.full_name} · {pharmacy.email}
        </p>
      </section>

      {loadError ? (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          {loadError}
        </div>
      ) : null}

      {loadError
        ? null
        : [skippedNotice, namesNotice, truncationNotice]
            .filter((notice): notice is string => Boolean(notice))
            .map((notice) => (
              <div
                key={notice}
                role="status"
                className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
              >
                {notice}
              </div>
            ))}

      {feedback ? (
        <div
          role={feedback.tone === "error" ? "alert" : "status"}
          aria-live={feedback.tone === "error" ? "assertive" : "polite"}
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {feedback.message}
        </div>
      ) : null}

      {loadError ? null : queue.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <p className="text-sm font-medium text-slate-900">
            No medication orders in the queue
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Orders appear here as soon as a doctor issues a prescription during a
            consultation. Nothing needs dispensing right now.
          </p>
        </div>
      ) : (
        <ul aria-label="Medication orders" className="space-y-4">
          {queue.map((order) => {
            const patientName =
              patientNames.get(order.patient_id) ?? "Unknown patient";
            const doctorName =
              doctorNames.get(order.doctor_id) ?? "Unknown doctor";
            const nextAction = resolveNextAction(order.status);
            const isPending = pendingOrderId === order.id;

            return (
              <li
                key={order.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${
                          PHARMACY_STATUS_STYLES[order.status]
                        }`}
                      >
                        {PHARMACY_STATUS_LABELS[order.status]}
                      </span>
                      <span className="text-sm font-semibold text-slate-900">
                        {patientName}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      Prescribed by {doctorName}
                    </p>
                  </div>

                  <div className="text-right text-xs text-slate-500">
                    <p>
                      Ordered: {formatSlotDate(order.created_at, hasMounted)} ·{" "}
                      {formatSlotTime(order.created_at, hasMounted)}
                    </p>
                    <p className="mt-0.5">
                      Updated: {formatSlotDate(order.updated_at, hasMounted)} ·{" "}
                      {formatSlotTime(order.updated_at, hasMounted)}
                    </p>
                  </div>
                </div>

                <ul className="mt-3 space-y-1.5">
                  {order.items.map((item, index) => (
                    <li
                      key={`${order.id}-item-${index}`}
                      className="text-sm text-slate-800"
                    >
                      <span className="font-medium text-slate-900">
                        {item.medicineName}
                      </span>{" "}
                      — {item.dosage}, {item.frequency}, {item.duration}
                      {item.instructions ? (
                        <span className="block text-xs text-slate-600">
                          Instructions: {item.instructions}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>

                {order.notes ? (
                  <p className="mt-2 text-xs text-slate-600">
                    Notes: {order.notes}
                  </p>
                ) : null}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <span className="text-xs text-slate-500">
                    {order.status === "delivered"
                      ? "Delivered — no further action in v1."
                      : "Medicines and prescribing doctor are read-only."}
                  </span>

                  {nextAction ? (
                    <button
                      type="button"
                      disabled={pendingOrderId !== null}
                      onClick={() => handleAdvance(order, nextAction.status)}
                      className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isPending ? nextAction.pendingLabel : nextAction.label}
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
