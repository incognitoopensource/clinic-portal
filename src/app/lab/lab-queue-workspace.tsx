"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { formatSlotDate, formatSlotTime } from "@/lib/admin/date-display";
import { useHasMounted } from "@/lib/admin/use-has-mounted";
import {
  saveLabResultNotesAction,
  updateLabOrderStatusAction,
  uploadLabReportAction,
} from "@/lib/lab/actions";
import {
  type LabOrder,
  type LabOrderStatus,
  MAX_CLINIC_FILE_BYTES,
  type Profile,
} from "@/lib/types/domain";

interface LabQueueWorkspaceProps {
  lab: Profile;
  orders: LabOrder[];
  profiles: Array<Pick<Profile, "id" | "full_name" | "role">>;
  loadError: string | null;
  skippedNotice: string | null;
  profileNotice: string | null;
  truncatedNotice: string | null;
}

const LAB_STATUS_STYLES: Record<LabOrderStatus, string> = {
  ordered: "bg-sky-50 text-sky-700 ring-sky-200",
  sample_collected: "bg-amber-50 text-amber-800 ring-amber-200",
  completed: "bg-emerald-50 text-emerald-700 ring-emerald-200",
};

const LAB_STATUS_LABELS: Record<LabOrderStatus, string> = {
  ordered: "Ordered",
  sample_collected: "Sample collected",
  completed: "Completed",
};

const LAB_STATUS_ORDER: Record<LabOrderStatus, number> = {
  ordered: 0,
  sample_collected: 1,
  completed: 2,
};

const REPORT_ACCEPT =
  ".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp";

type PendingKind = "collect" | "notes" | "report" | "complete";

interface PendingState {
  orderId: string;
  kind: PendingKind;
}

interface FeedbackState {
  tone: "success" | "error";
  message: string;
}

function sortQueue(orders: LabOrder[]): LabOrder[] {
  return [...orders].sort((a, b) => {
    const byStatus = LAB_STATUS_ORDER[a.status] - LAB_STATUS_ORDER[b.status];
    if (byStatus !== 0) {
      return byStatus;
    }
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });
}

function hasResult(order: LabOrder): boolean {
  return (
    (order.result_notes ?? "").trim().length > 0 ||
    (order.report_storage_path ?? "").trim().length > 0
  );
}

export function LabQueueWorkspace({
  lab,
  orders,
  profiles,
  loadError,
  skippedNotice,
  profileNotice,
  truncatedNotice,
}: LabQueueWorkspaceProps) {
  const router = useRouter();
  const hasMounted = useHasMounted();

  const [prevOrders, setPrevOrders] = useState<LabOrder[]>(orders);
  const [queue, setQueue] = useState<LabOrder[]>(orders);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [pending, setPending] = useState<PendingState | null>(null);
  const [notesDrafts, setNotesDrafts] = useState<Record<string, string>>({});
  const [selectedFiles, setSelectedFiles] = useState<Record<string, File | null>>(
    {},
  );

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

  const sortedQueue = useMemo(() => sortQueue(queue), [queue]);

  const statusCounts = useMemo(() => {
    const counts: Record<LabOrderStatus, number> = {
      ordered: 0,
      sample_collected: 0,
      completed: 0,
    };
    for (const order of queue) {
      counts[order.status] += 1;
    }
    return counts;
  }, [queue]);

  function replaceOrder(updated: LabOrder) {
    setQueue((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item)),
    );
  }

  function notesValue(order: LabOrder): string {
    const draft = notesDrafts[order.id];
    return draft === undefined ? (order.result_notes ?? "") : draft;
  }

  async function handleCollect(order: LabOrder) {
    if (pending !== null) {
      return;
    }

    setPending({ orderId: order.id, kind: "collect" });
    setFeedback(null);
    try {
      const result = await updateLabOrderStatusAction({
        orderId: order.id,
        status: "sample_collected",
      });

      if (!result.ok) {
        setFeedback({ tone: "error", message: result.error });
        return;
      }

      replaceOrder(result.data);
      setFeedback({
        tone: "success",
        message: `Sample collected for ${order.test_name}.`,
      });
      router.refresh();
    } catch {
      setFeedback({
        tone: "error",
        message: "Unable to update the lab order right now. Please try again.",
      });
    } finally {
      setPending(null);
    }
  }

  async function handleSaveNotes(order: LabOrder) {
    if (pending !== null) {
      return;
    }

    setPending({ orderId: order.id, kind: "notes" });
    setFeedback(null);
    try {
      const result = await saveLabResultNotesAction({
        orderId: order.id,
        resultNotes: notesValue(order),
      });

      if (!result.ok) {
        setFeedback({ tone: "error", message: result.error });
        return;
      }

      replaceOrder(result.data);
      setNotesDrafts((prev) => ({
        ...prev,
        [order.id]: result.data.result_notes ?? "",
      }));
      setFeedback({
        tone: "success",
        message: `Result notes saved for ${order.test_name}.`,
      });
      router.refresh();
    } catch {
      setFeedback({
        tone: "error",
        message: "Unable to save result notes right now. Please try again.",
      });
    } finally {
      setPending(null);
    }
  }

  function handleFileChange(order: LabOrder, file: File | null) {
    if (!file) {
      setSelectedFiles((prev) => ({ ...prev, [order.id]: null }));
      return;
    }

    if (file.size > MAX_CLINIC_FILE_BYTES) {
      setSelectedFiles((prev) => ({ ...prev, [order.id]: null }));
      setFeedback({
        tone: "error",
        message: "Report file must be 10 MB or smaller.",
      });
      return;
    }

    setFeedback(null);
    setSelectedFiles((prev) => ({ ...prev, [order.id]: file }));
  }

  async function handleUploadReport(order: LabOrder) {
    if (pending !== null) {
      return;
    }

    const file = selectedFiles[order.id] ?? null;
    if (!file) {
      setFeedback({
        tone: "error",
        message: "Select a report file to upload first.",
      });
      return;
    }

    const formData = new FormData();
    formData.set("orderId", order.id);
    formData.set("file", file);

    setPending({ orderId: order.id, kind: "report" });
    setFeedback(null);
    try {
      const result = await uploadLabReportAction(formData);

      if (!result.ok) {
        setFeedback({ tone: "error", message: result.error });
        return;
      }

      replaceOrder(result.data);
      setSelectedFiles((prev) => ({ ...prev, [order.id]: null }));
      setFeedback({
        tone: "success",
        message: `Report attached to ${order.test_name}.`,
      });
      router.refresh();
    } catch {
      setFeedback({
        tone: "error",
        message: "Unable to upload the lab report right now. Please try again.",
      });
    } finally {
      setPending(null);
    }
  }

  async function handleComplete(order: LabOrder) {
    if (pending !== null) {
      return;
    }

    setPending({ orderId: order.id, kind: "complete" });
    setFeedback(null);
    try {
      const result = await updateLabOrderStatusAction({
        orderId: order.id,
        status: "completed",
      });

      if (!result.ok) {
        setFeedback({ tone: "error", message: result.error });
        return;
      }

      replaceOrder(result.data);
      setFeedback({
        tone: "success",
        message: `${order.test_name} marked completed. Results are now locked.`,
      });
      router.refresh();
    } catch {
      setFeedback({
        tone: "error",
        message: "Unable to complete the lab order right now. Please try again.",
      });
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-amber-700">
              Lab Fulfillment
            </p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
              Test queue
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
              Every diagnostic test ordered by clinic doctors, grouped by
              progress. Collect the sample, record the result, attach the
              private report, then mark the test completed.
            </p>
          </div>

          {loadError ? (
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600 ring-1 ring-slate-300">
              Queue unavailable
            </span>
          ) : (
            <div className="flex flex-wrap gap-2">
              <span className="inline-flex items-center rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-700 ring-1 ring-sky-200">
                Ordered: {statusCounts.ordered}
              </span>
              <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                Sample collected: {statusCounts.sample_collected}
              </span>
              <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                Completed: {statusCounts.completed}
              </span>
            </div>
          )}
        </div>

        <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
          Signed in as {lab.full_name} · {lab.email}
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

      {!loadError
        ? [truncatedNotice, skippedNotice, profileNotice]
            .filter((notice): notice is string => Boolean(notice))
            .map((notice) => (
              <div
                key={notice}
                role="status"
                className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
              >
                {notice}
              </div>
            ))
        : null}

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

      {loadError ? null : sortedQueue.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <p className="text-sm font-medium text-slate-900">
            No lab tests in the queue
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Tests appear here as soon as a doctor orders one during a
            consultation. Nothing needs processing right now.
          </p>
        </div>
      ) : (
        <ul aria-label="Lab test orders" className="space-y-4">
          {sortedQueue.map((order) => {
            const patientName =
              patientNames.get(order.patient_id) ?? "Unknown patient";
            const doctorName =
              doctorNames.get(order.doctor_id) ?? "Unknown doctor";
            const isCompleted = order.status === "completed";
            const isPendingOrder = pending?.orderId === order.id;
            const pendingKind = isPendingOrder ? pending?.kind : null;
            const canComplete = hasResult(order);
            const selectedFile = selectedFiles[order.id] ?? null;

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
                          LAB_STATUS_STYLES[order.status]
                        }`}
                      >
                        {LAB_STATUS_LABELS[order.status]}
                      </span>
                      <span className="text-sm font-semibold text-slate-900">
                        {order.test_name}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      {patientName} · Ordered by {doctorName}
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

                {order.clinical_notes ? (
                  <p className="mt-3 text-xs text-slate-600">
                    <span className="font-medium text-slate-700">
                      Clinical notes:
                    </span>{" "}
                    {order.clinical_notes}
                  </p>
                ) : null}

                <div className="mt-3 border-t border-slate-100 pt-3">
                  {isCompleted ? (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Result notes
                      </p>
                      <p className="text-sm text-slate-800">
                        {order.result_notes ?? "No result notes recorded."}
                      </p>
                    </div>
                  ) : (
                    <div>
                      <label
                        htmlFor={`lab-result-notes-${order.id}`}
                        className="block text-xs font-medium text-slate-700"
                      >
                        Result notes
                      </label>
                      <textarea
                        id={`lab-result-notes-${order.id}`}
                        value={notesValue(order)}
                        disabled={pending !== null}
                        onChange={(event) => {
                          const value = event.currentTarget.value;
                          setNotesDrafts((prev) => ({
                            ...prev,
                            [order.id]: value,
                          }));
                        }}
                        placeholder="Summarise the findings, reference ranges, or follow-up advice."
                        rows={3}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30 disabled:cursor-not-allowed disabled:bg-slate-50"
                      />
                      <div className="mt-2 flex justify-end">
                        <button
                          type="button"
                          disabled={pending !== null}
                          onClick={() => handleSaveNotes(order)}
                          className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {pendingKind === "notes" ? "Saving..." : "Save results"}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p className="text-xs font-medium text-slate-700">
                      Report{" "}
                      <span className="font-normal text-slate-500">
                        (PDF, PNG, JPEG, or WebP · 10 MB max)
                      </span>
                    </p>

                    {order.report_storage_path ? (
                      <p className="mt-1 truncate text-xs text-slate-600">
                        Attached: {order.report_file_name ?? "Lab report"}
                      </p>
                    ) : (
                      <p className="mt-1 text-xs text-slate-500">
                        No report attached yet.
                      </p>
                    )}

                    {isCompleted ? (
                      <p className="mt-2 text-[11px] text-slate-500">
                        Reports are locked once the test is completed.
                      </p>
                    ) : (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <input
                          key={`${order.id}-report`}
                          id={`lab-report-file-${order.id}`}
                          type="file"
                          accept={REPORT_ACCEPT}
                          aria-label="Lab report file"
                          disabled={pending !== null}
                          onChange={(event) => {
                            const file =
                              event.currentTarget.files?.[0] ?? null;
                            if (
                              file &&
                              file.size > MAX_CLINIC_FILE_BYTES
                            ) {
                              event.currentTarget.value = "";
                            }
                            handleFileChange(order, file);
                          }}
                          className="block w-full max-w-xs text-xs text-slate-700 file:mr-2 file:rounded-md file:border-0 file:bg-slate-200 file:px-2.5 file:py-1.5 file:text-xs file:font-semibold file:text-slate-700 hover:file:bg-slate-300 disabled:cursor-not-allowed disabled:opacity-60"
                        />
                        <button
                          type="button"
                          disabled={pending !== null || !selectedFile}
                          onClick={() => handleUploadReport(order)}
                          className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {pendingKind === "report"
                            ? "Uploading..."
                            : order.report_storage_path
                              ? "Replace report"
                              : "Upload report"}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <span className="text-xs text-slate-500">
                      {isCompleted
                        ? "Completed — results and the report are locked."
                        : canComplete
                          ? "Test name and clinical notes are read-only."
                          : "Add result notes or a report before completing."}
                    </span>

                    {order.status === "ordered" ? (
                      <button
                        type="button"
                        disabled={pending !== null}
                        onClick={() => handleCollect(order)}
                        className="inline-flex items-center justify-center rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {pendingKind === "collect"
                          ? "Saving..."
                          : "Mark sample collected"}
                      </button>
                    ) : null}

                    {order.status === "sample_collected" ? (
                      <button
                        type="button"
                        disabled={pending !== null}
                        onClick={() => handleComplete(order)}
                        className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {pendingKind === "complete"
                          ? "Completing..."
                          : "Mark completed"}
                      </button>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
