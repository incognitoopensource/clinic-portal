"use client";

import { useState } from "react";
import { formatSlotDate, formatSlotTime } from "@/lib/admin/date-display";
import { useHasMounted } from "@/lib/admin/use-has-mounted";
import {
  createLabOrderAction,
  createPharmacyOrderAction,
  getDoctorLabReportSignedUrlAction,
} from "@/lib/doctor/actions";
import {
  COMMON_LAB_TEST_PRESETS,
  MAX_LAB_TEST_NAME_LENGTH,
  MAX_ORDER_NOTES_LENGTH,
} from "@/lib/doctor/schemas";
import type {
  LabOrder,
  LabOrderStatus,
  MedicationLineItem,
  PharmacyOrder,
  PharmacyOrderStatus,
} from "@/lib/types/domain";

interface DoctorOrdersPanelProps {
  appointmentId: string;
  isActiveAppointment: boolean;
  pharmacyOrders: PharmacyOrder[];
  labOrders: LabOrder[];
  onFeedback: (
    feedback: { tone: "success" | "error"; message: string } | null,
  ) => void;
  onOrderCreated: () => void;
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

const LAB_STATUS_STYLES: Record<LabOrderStatus, string> = {
  ordered: "bg-sky-50 text-sky-700 ring-sky-200",
  sample_collected: "bg-amber-50 text-amber-800 ring-amber-200",
  completed: "bg-emerald-50 text-emerald-700 ring-emerald-200",
};

const LAB_STATUS_LABELS: Record<LabOrderStatus, string> = {
  ordered: "Ordered",
  sample_collected: "Sample Collected",
  completed: "Completed",
};

interface MedicationRowState {
  rowKey: string;
  item: MedicationLineItem;
}

let nextMedicationRowKey = 0;

function createEmptyMedicationRow(): MedicationRowState {
  nextMedicationRowKey += 1;
  return {
    rowKey: `med-row-${nextMedicationRowKey}`,
    item: {
      medicineName: "",
      dosage: "",
      frequency: "",
      duration: "",
      instructions: "",
    },
  };
}

export function DoctorOrdersPanel({
  appointmentId,
  isActiveAppointment,
  pharmacyOrders,
  labOrders,
  onFeedback,
  onOrderCreated,
}: DoctorOrdersPanelProps) {
  const hasMounted = useHasMounted();

  const [rows, setRows] = useState<MedicationRowState[]>(() => [
    createEmptyMedicationRow(),
  ]);
  const [pharmacyNotes, setPharmacyNotes] = useState("");
  const [submittingPharmacy, setSubmittingPharmacy] = useState(false);

  const [testName, setTestName] = useState("");
  const [clinicalNotes, setClinicalNotes] = useState("");
  const [submittingLab, setSubmittingLab] = useState(false);
  const [openingLabOrderId, setOpeningLabOrderId] = useState<string | null>(
    null,
  );

  function updateItemField(
    rowKey: string,
    field: keyof MedicationLineItem,
    value: string,
  ) {
    setRows((prev) =>
      prev.map((row) =>
        row.rowKey === rowKey
          ? { ...row, item: { ...row.item, [field]: value } }
          : row,
      ),
    );
  }

  function handleAddMedicationRow() {
    setRows((prev) => [...prev, createEmptyMedicationRow()]);
  }

  function handleRemoveMedicationRow(rowKey: string) {
    setRows((prev) =>
      prev.length <= 1 ? prev : prev.filter((row) => row.rowKey !== rowKey),
    );
  }

  async function handleSubmitPharmacyOrder(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if (!isActiveAppointment || submittingPharmacy) {
      return;
    }

    setSubmittingPharmacy(true);
    onFeedback(null);
    try {
      const result = await createPharmacyOrderAction({
        appointmentId,
        items: rows.map((row) => row.item),
        notes: pharmacyNotes,
      });

      if (!result.ok) {
        onFeedback({ tone: "error", message: result.error });
        return;
      }

      setRows([createEmptyMedicationRow()]);
      setPharmacyNotes("");
      onFeedback({
        tone: "success",
        message: "Pharmacy order issued and queued for fulfillment.",
      });
      onOrderCreated();
    } catch {
      onFeedback({
        tone: "error",
        message: "Unable to issue the pharmacy order right now. Please try again.",
      });
    } finally {
      setSubmittingPharmacy(false);
    }
  }

  async function handleSubmitLabOrder(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if (!isActiveAppointment || submittingLab) {
      return;
    }

    setSubmittingLab(true);
    onFeedback(null);
    try {
      const result = await createLabOrderAction({
        appointmentId,
        testName,
        clinicalNotes,
      });

      if (!result.ok) {
        onFeedback({ tone: "error", message: result.error });
        return;
      }

      setTestName("");
      setClinicalNotes("");
      onFeedback({
        tone: "success",
        message: "Lab order issued and queued for sample collection.",
      });
      onOrderCreated();
    } catch {
      onFeedback({
        tone: "error",
        message: "Unable to issue the lab order right now. Please try again.",
      });
    } finally {
      setSubmittingLab(false);
    }
  }

  async function handleOpenLabReport(labOrderId: string) {
    if (openingLabOrderId !== null) {
      return;
    }
    setOpeningLabOrderId(labOrderId);
    onFeedback(null);
    try {
      const result = await getDoctorLabReportSignedUrlAction({ labOrderId });
      if (!result.ok) {
        onFeedback({ tone: "error", message: result.error });
        return;
      }

      const opened = window.open(
        result.data.signedUrl,
        "_blank",
        "noopener,noreferrer",
      );
      if (!opened) {
        onFeedback({
          tone: "error",
          message:
            "Popup blocked by your browser. Please allow popups for this site to view the lab report.",
        });
      }
    } catch {
      onFeedback({
        tone: "error",
        message: "Unable to open lab report right now. Please try again.",
      });
    } finally {
      setOpeningLabOrderId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-200 p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Pharmacy Orders ({pharmacyOrders.length})
          </h3>
          {!isActiveAppointment ? (
            <span className="text-xs text-slate-500">
              Read-only for completed or cancelled appointments
            </span>
          ) : null}
        </div>

        {isActiveAppointment ? (
          <form onSubmit={handleSubmitPharmacyOrder} className="mt-4 space-y-3">
            <div className="space-y-3">
              {rows.map(({ rowKey, item }, index) => (
                <div
                  key={rowKey}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 p-3"
                >
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">
                      Medication #{index + 1}
                    </span>
                    {rows.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => handleRemoveMedicationRow(rowKey)}
                        className="text-xs font-medium text-rose-600 hover:text-rose-700"
                      >
                        Remove
                      </button>
                    ) : null}
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      required
                      value={item.medicineName}
                      onChange={(e) =>
                        updateItemField(rowKey, "medicineName", e.target.value)
                      }
                      placeholder="Medicine name (e.g. Amoxicillin)"
                      aria-label={`Medication ${index + 1} name`}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                    <input
                      type="text"
                      required
                      value={item.dosage}
                      onChange={(e) =>
                        updateItemField(rowKey, "dosage", e.target.value)
                      }
                      placeholder="Dosage (e.g. 500mg)"
                      aria-label={`Medication ${index + 1} dosage`}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                    <input
                      type="text"
                      required
                      value={item.frequency}
                      onChange={(e) =>
                        updateItemField(rowKey, "frequency", e.target.value)
                      }
                      placeholder="Frequency (e.g. Twice daily)"
                      aria-label={`Medication ${index + 1} frequency`}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                    <input
                      type="text"
                      required
                      value={item.duration}
                      onChange={(e) =>
                        updateItemField(rowKey, "duration", e.target.value)
                      }
                      placeholder="Duration (e.g. 5 days)"
                      aria-label={`Medication ${index + 1} duration`}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <input
                    type="text"
                    value={item.instructions ?? ""}
                    onChange={(e) =>
                      updateItemField(rowKey, "instructions", e.target.value)
                    }
                    placeholder="Instructions (optional, e.g. Take after meals)"
                    aria-label={`Medication ${index + 1} instructions`}
                    className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              ))}
            </div>

            <div>
              <label
                htmlFor={`pharmacy-notes-${appointmentId}`}
                className="block text-xs font-medium text-slate-600"
              >
                Pharmacy Notes (optional)
              </label>
              <textarea
                id={`pharmacy-notes-${appointmentId}`}
                rows={2}
                maxLength={MAX_ORDER_NOTES_LENGTH}
                value={pharmacyNotes}
                onChange={(e) => setPharmacyNotes(e.target.value)}
                placeholder="Dispensing notes or allergies to watch for..."
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={submittingPharmacy}
                onClick={handleAddMedicationRow}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                + Add Medication
              </button>

              <button
                type="submit"
                disabled={submittingPharmacy}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submittingPharmacy ? "Issuing..." : "Issue Pharmacy Order"}
              </button>
            </div>
          </form>
        ) : null}

        {pharmacyOrders.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">
            No pharmacy orders issued for this appointment.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {pharmacyOrders.map((order) => (
              <li
                key={order.id}
                className="rounded-lg border border-slate-200 bg-slate-50 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${
                      PHARMACY_STATUS_STYLES[order.status]
                    }`}
                  >
                    {PHARMACY_STATUS_LABELS[order.status]}
                  </span>
                  <span className="text-xs text-slate-500">
                    {formatSlotDate(order.created_at, hasMounted)} ·{" "}
                    {formatSlotTime(order.created_at, hasMounted)}
                  </span>
                </div>

                <ul className="mt-2 space-y-1.5">
                  {order.items.map((item, idx) => (
                    <li key={idx} className="text-sm text-slate-800">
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
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-lg border border-slate-200 p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Lab Orders ({labOrders.length})
          </h3>
          {!isActiveAppointment ? (
            <span className="text-xs text-slate-500">
              Read-only for completed or cancelled appointments
            </span>
          ) : null}
        </div>

        {isActiveAppointment ? (
          <form onSubmit={handleSubmitLabOrder} className="mt-4 space-y-3">
            <div>
              <span className="block text-xs font-medium text-slate-600">
                Common Lab Tests
              </span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {COMMON_LAB_TEST_PRESETS.map((preset) => {
                  const selected = testName.trim() === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setTestName(preset)}
                      className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                        selected
                          ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor={`lab-test-name-${appointmentId}`}
                className="block text-xs font-medium text-slate-600"
              >
                Test Name
              </label>
              <input
                id={`lab-test-name-${appointmentId}`}
                type="text"
                required
                maxLength={MAX_LAB_TEST_NAME_LENGTH}
                value={testName}
                onChange={(e) => setTestName(e.target.value)}
                placeholder="Select a preset above or type a custom test name"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor={`lab-clinical-notes-${appointmentId}`}
                className="block text-xs font-medium text-slate-600"
              >
                Clinical Notes (optional)
              </label>
              <textarea
                id={`lab-clinical-notes-${appointmentId}`}
                rows={2}
                maxLength={MAX_ORDER_NOTES_LENGTH}
                value={clinicalNotes}
                onChange={(e) => setClinicalNotes(e.target.value)}
                placeholder="Fasting requirement, suspected condition, or urgency..."
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submittingLab}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submittingLab ? "Issuing..." : "Issue Lab Order"}
              </button>
            </div>
          </form>
        ) : null}

        {labOrders.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">
            No lab orders issued for this appointment.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {labOrders.map((order) => (
              <li
                key={order.id}
                className="rounded-lg border border-slate-200 bg-slate-50 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      {order.test_name}
                    </span>
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${
                        LAB_STATUS_STYLES[order.status]
                      }`}
                    >
                      {LAB_STATUS_LABELS[order.status]}
                    </span>
                  </div>
                  <span className="text-xs text-slate-500">
                    {formatSlotDate(order.created_at, hasMounted)} ·{" "}
                    {formatSlotTime(order.created_at, hasMounted)}
                  </span>
                </div>

                {order.clinical_notes ? (
                  <p className="mt-2 text-xs text-slate-600">
                    Clinical Notes: {order.clinical_notes}
                  </p>
                ) : null}

                {order.result_notes ? (
                  <p className="mt-1.5 text-xs text-slate-800">
                    <span className="font-semibold">Result Notes:</span>{" "}
                    {order.result_notes}
                  </p>
                ) : null}

                {order.report_storage_path ? (
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <span className="truncate text-xs text-slate-500">
                      {order.report_file_name ?? "Lab report attached"}
                    </span>
                    <button
                      type="button"
                      disabled={openingLabOrderId !== null}
                      onClick={() => handleOpenLabReport(order.id)}
                      className="rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {openingLabOrderId === order.id
                        ? "Opening..."
                        : "View Lab Report"}
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
