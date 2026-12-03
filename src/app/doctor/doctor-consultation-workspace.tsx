"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { DoctorOrdersPanel } from "@/app/doctor/doctor-orders-panel";
import {
  formatDurationMinutes,
  formatSlotDate,
  formatSlotTime,
  getLocalDateKey,
} from "@/lib/admin/date-display";
import { useHasMounted } from "@/lib/admin/use-has-mounted";
import {
  completeConsultationAction,
  getDoctorAttachmentSignedUrlAction,
  saveDoctorObservationsAction,
  startConsultationAction,
} from "@/lib/doctor/actions";
import { MAX_DOCTOR_OBSERVATIONS_LENGTH } from "@/lib/doctor/schemas";
import type {
  Appointment,
  AppointmentAttachment,
  AppointmentStatus,
  LabOrder,
  PharmacyOrder,
  Profile,
  Slot,
} from "@/lib/types/domain";

interface DoctorConsultationWorkspaceProps {
  doctor: Profile;
  appointments: Appointment[];
  slots: Slot[];
  patients: Profile[];
  attachments: AppointmentAttachment[];
  pharmacyOrders: PharmacyOrder[];
  labOrders: LabOrder[];
  loadError: string | null;
  truncatedNotice: string | null;
}

type StatusFilter = "all" | AppointmentStatus;

const STATUS_FILTER_OPTIONS: ReadonlyArray<{
  value: StatusFilter;
  label: string;
}> = [
  { value: "all", label: "All" },
  { value: "scheduled", label: "Scheduled" },
  { value: "in_progress", label: "In Progress" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

const STATUS_BADGE_STYLES: Record<AppointmentStatus, string> = {
  scheduled: "bg-sky-50 text-sky-700 ring-sky-200",
  in_progress: "bg-amber-50 text-amber-800 ring-amber-200",
  completed: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  cancelled: "bg-slate-100 text-slate-600 ring-slate-200",
};

const STATUS_LABELS: Record<AppointmentStatus, string> = {
  scheduled: "Scheduled",
  in_progress: "In Progress",
  completed: "Completed",
  cancelled: "Cancelled",
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DoctorConsultationWorkspace({
  doctor,
  appointments,
  slots,
  patients,
  attachments,
  pharmacyOrders,
  labOrders,
  loadError,
  truncatedNotice,
}: DoctorConsultationWorkspaceProps) {
  const router = useRouter();
  const hasMounted = useHasMounted();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [dateFilter, setDateFilter] = useState<string>("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftsById, setDraftsById] = useState<Record<string, string>>({});
  const [actionPending, setActionPending] = useState<
    "start" | "save" | "complete" | null
  >(null);
  const [openingAttachmentId, setOpeningAttachmentId] = useState<string | null>(
    null,
  );
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  const slotsById = useMemo(
    () => new Map(slots.map((slot) => [slot.id, slot])),
    [slots],
  );
  const patientsById = useMemo(
    () => new Map(patients.map((patient) => [patient.id, patient])),
    [patients],
  );
  const attachmentsByAppointmentId = useMemo(() => {
    const grouped = new Map<string, AppointmentAttachment[]>();
    for (const attachment of attachments) {
      const existing = grouped.get(attachment.appointment_id) ?? [];
      existing.push(attachment);
      grouped.set(attachment.appointment_id, existing);
    }
    return grouped;
  }, [attachments]);

  const pharmacyOrdersByAppointmentId = useMemo(() => {
    const grouped = new Map<string, PharmacyOrder[]>();
    for (const order of pharmacyOrders) {
      const existing = grouped.get(order.appointment_id) ?? [];
      existing.push(order);
      grouped.set(order.appointment_id, existing);
    }
    return grouped;
  }, [pharmacyOrders]);

  const labOrdersByAppointmentId = useMemo(() => {
    const grouped = new Map<string, LabOrder[]>();
    for (const order of labOrders) {
      const existing = grouped.get(order.appointment_id) ?? [];
      existing.push(order);
      grouped.set(order.appointment_id, existing);
    }
    return grouped;
  }, [labOrders]);

  const statusCounts = useMemo(() => {
    const counts: Record<AppointmentStatus, number> = {
      scheduled: 0,
      in_progress: 0,
      completed: 0,
      cancelled: 0,
    };
    for (const appointment of appointments) {
      counts[appointment.status] += 1;
    }
    return counts;
  }, [appointments]);

  const sortedAppointments = useMemo(() => {
    return [...appointments].sort((a, b) => {
      const slotA = slotsById.get(a.slot_id);
      const slotB = slotsById.get(b.slot_id);
      const timeA = slotA ? Date.parse(slotA.starts_at) : Date.parse(a.created_at);
      const timeB = slotB ? Date.parse(slotB.starts_at) : Date.parse(b.created_at);
      return timeA - timeB;
    });
  }, [appointments, slotsById]);

  const filteredAppointments = useMemo(() => {
    return sortedAppointments.filter((appointment) => {
      if (statusFilter !== "all" && appointment.status !== statusFilter) {
        return false;
      }
      if (dateFilter) {
        const slot = slotsById.get(appointment.slot_id);
        if (!slot) {
          return false;
        }
        const dateKey = getLocalDateKey(slot.starts_at, hasMounted);
        if (dateKey !== dateFilter) {
          return false;
        }
      }
      return true;
    });
  }, [sortedAppointments, statusFilter, dateFilter, slotsById, hasMounted]);

  const selectedAppointment = useMemo(() => {
    if (filteredAppointments.length === 0) {
      return null;
    }
    return (
      filteredAppointments.find((item) => item.id === selectedId) ??
      filteredAppointments[0] ??
      null
    );
  }, [filteredAppointments, selectedId]);

  const observationsDraft = selectedAppointment
    ? (draftsById[selectedAppointment.id] ??
      selectedAppointment.doctor_observations ??
      "")
    : "";

  const selectedSlot = selectedAppointment
    ? slotsById.get(selectedAppointment.slot_id) ?? null
    : null;
  const selectedPatient = selectedAppointment
    ? patientsById.get(selectedAppointment.patient_id) ?? null
    : null;
  const selectedAttachments = selectedAppointment
    ? attachmentsByAppointmentId.get(selectedAppointment.id) ?? []
    : [];
  const selectedPharmacyOrders = selectedAppointment
    ? pharmacyOrdersByAppointmentId.get(selectedAppointment.id) ?? []
    : [];
  const selectedLabOrders = selectedAppointment
    ? labOrdersByAppointmentId.get(selectedAppointment.id) ?? []
    : [];

  const isObservationEditable =
    selectedAppointment?.status === "scheduled" ||
    selectedAppointment?.status === "in_progress";

  function handleSelectToday() {
    setDateFilter(getLocalDateKey(new Date().toISOString(), hasMounted));
  }

  async function handleStartConsultation() {
    if (!selectedAppointment) {
      return;
    }
    setActionPending("start");
    setFeedback(null);
    try {
      const result = await startConsultationAction({
        appointmentId: selectedAppointment.id,
      });

      if (!result.ok) {
        setFeedback({ tone: "error", message: result.error });
        return;
      }

      setFeedback({
        tone: "success",
        message: "Consultation started. Status updated to In Progress.",
      });
      router.refresh();
    } catch {
      setFeedback({
        tone: "error",
        message: "Unable to start the consultation right now. Please try again.",
      });
    } finally {
      setActionPending(null);
    }
  }

  async function handleSaveObservations() {
    if (!selectedAppointment) {
      return;
    }
    setActionPending("save");
    setFeedback(null);
    try {
      const result = await saveDoctorObservationsAction({
        appointmentId: selectedAppointment.id,
        doctorObservations: observationsDraft,
      });

      if (!result.ok) {
        setFeedback({ tone: "error", message: result.error });
        return;
      }

      setDraftsById((prev) => {
        const next = { ...prev };
        delete next[selectedAppointment.id];
        return next;
      });
      setFeedback({
        tone: "success",
        message: "Clinical observations saved.",
      });
      router.refresh();
    } catch {
      setFeedback({
        tone: "error",
        message: "Unable to save observations right now. Please try again.",
      });
    } finally {
      setActionPending(null);
    }
  }

  async function handleCompleteConsultation() {
    if (!selectedAppointment) {
      return;
    }
    setActionPending("complete");
    setFeedback(null);
    try {
      const result = await completeConsultationAction({
        appointmentId: selectedAppointment.id,
        doctorObservations: observationsDraft,
      });

      if (!result.ok) {
        setFeedback({ tone: "error", message: result.error });
        return;
      }

      setDraftsById((prev) => {
        const next = { ...prev };
        delete next[selectedAppointment.id];
        return next;
      });
      setFeedback({
        tone: "success",
        message: "Consultation marked as Completed.",
      });
      router.refresh();
    } catch {
      setFeedback({
        tone: "error",
        message:
          "Unable to complete the consultation right now. Please try again.",
      });
    } finally {
      setActionPending(null);
    }
  }

  async function handleOpenAttachment(attachmentId: string) {
    setOpeningAttachmentId(attachmentId);
    setFeedback(null);
    try {
      const result = await getDoctorAttachmentSignedUrlAction({ attachmentId });

      if (!result.ok) {
        setFeedback({ tone: "error", message: result.error });
        return;
      }

      const opened = window.open(
        result.data.signedUrl,
        "_blank",
        "noopener,noreferrer",
      );
      if (!opened) {
        setFeedback({
          tone: "error",
          message:
            "Popup blocked by your browser. Please allow popups for this site to view the prescription file.",
        });
      }
    } catch {
      setFeedback({
        tone: "error",
        message: "Unable to open attachment right now. Please try again.",
      });
    } finally {
      setOpeningAttachmentId((current) =>
        current === attachmentId ? null : current,
      );
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">
              Consultation Workspace · {doctor.full_name}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {doctor.specialty ? `${doctor.specialty} · ` : ""}
              Manage your scheduled patient queue, review prior prescriptions,
              and record clinical observations.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:flex sm:items-center sm:gap-3">
            <div className="rounded-lg border border-sky-100 bg-sky-50/70 px-3 py-2 text-center">
              <div className="text-xs font-medium text-sky-700">Scheduled</div>
              <div className="text-lg font-semibold text-sky-900">
                {statusCounts.scheduled}
              </div>
            </div>
            <div className="rounded-lg border border-amber-100 bg-amber-50/70 px-3 py-2 text-center">
              <div className="text-xs font-medium text-amber-700">
                In Progress
              </div>
              <div className="text-lg font-semibold text-amber-900">
                {statusCounts.in_progress}
              </div>
            </div>
            <div className="rounded-lg border border-emerald-100 bg-emerald-50/70 px-3 py-2 text-center">
              <div className="text-xs font-medium text-emerald-700">
                Completed
              </div>
              <div className="text-lg font-semibold text-emerald-900">
                {statusCounts.completed}
              </div>
            </div>
          </div>
        </div>
      </section>

      {loadError ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {loadError}
        </div>
      ) : null}

      {truncatedNotice ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {truncatedNotice}
        </div>
      ) : null}

      {feedback ? (
        <div
          role={feedback.tone === "error" ? "alert" : "status"}
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {feedback.message}
        </div>
      ) : null}

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-2">
            {STATUS_FILTER_OPTIONS.map((option) => {
              const active = statusFilter === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatusFilter(option.value)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    active
                      ? "bg-indigo-600 text-white shadow-xs"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="doctor-date-filter"
              className="text-xs font-medium text-slate-600"
            >
              Date
            </label>
            <input
              id="doctor-date-filter"
              type="date"
              value={dateFilter}
              onChange={(event) => setDateFilter(event.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleSelectToday}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Today
            </button>
            {dateFilter ? (
              <button
                type="button"
                onClick={() => setDateFilter("")}
                className="rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
              >
                Clear Date
              </button>
            ) : null}
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(300px,380px)_1fr]">
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">
              Patient Queue ({filteredAppointments.length})
            </h2>
          </div>

          {filteredAppointments.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-500">
              No appointments match the current filters.
            </div>
          ) : (
            <ul className="space-y-2.5">
              {filteredAppointments.map((appointment) => {
                const slot = slotsById.get(appointment.slot_id);
                const patient = patientsById.get(appointment.patient_id);
                const attachmentCount =
                  attachmentsByAppointmentId.get(appointment.id)?.length ?? 0;
                const isSelected = selectedAppointment?.id === appointment.id;

                return (
                  <li key={appointment.id}>
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      disabled={actionPending !== null}
                      onClick={() => {
                        setSelectedId(appointment.id);
                        setFeedback(null);
                      }}
                      className={`w-full rounded-xl border p-3.5 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${
                        isSelected
                          ? "border-indigo-500 bg-indigo-50/50 ring-1 ring-indigo-500"
                          : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-medium text-slate-900">
                          {patient?.full_name ?? "Patient"}
                        </span>
                        <span
                          className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_BADGE_STYLES[appointment.status]}`}
                        >
                          {STATUS_LABELS[appointment.status]}
                        </span>
                      </div>

                      {slot ? (
                        <div className="mt-1.5 text-xs text-slate-600">
                          {formatSlotDate(slot.starts_at, hasMounted)} ·{" "}
                          {formatSlotTime(slot.starts_at, hasMounted)} –{" "}
                          {formatSlotTime(slot.ends_at, hasMounted)} (
                          {formatDurationMinutes(slot.starts_at, slot.ends_at)}m)
                        </div>
                      ) : null}

                      {appointment.reason_for_visit ? (
                        <p className="mt-2 line-clamp-2 text-xs text-slate-600">
                          {appointment.reason_for_visit}
                        </p>
                      ) : null}

                      {attachmentCount > 0 ? (
                        <div className="mt-2 text-xs font-medium text-indigo-700">
                          {attachmentCount} prior Rx{" "}
                          {attachmentCount === 1 ? "file" : "files"}
                        </div>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          {!selectedAppointment ? (
            <div className="flex min-h-64 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-500">
              Select an appointment from the queue to review clinical details
              and record observations.
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-lg font-semibold text-slate-900">
                      {selectedPatient?.full_name ?? "Patient"}
                    </h2>
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_BADGE_STYLES[selectedAppointment.status]}`}
                    >
                      {STATUS_LABELS[selectedAppointment.status]}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
                    {selectedPatient?.email ? (
                      <span>{selectedPatient.email}</span>
                    ) : null}
                    {selectedPatient?.phone ? (
                      <span>{selectedPatient.phone}</span>
                    ) : null}
                  </div>
                  {selectedSlot ? (
                    <div className="mt-1.5 text-sm font-medium text-slate-700">
                      {formatSlotDate(selectedSlot.starts_at, hasMounted)} ·{" "}
                      {formatSlotTime(selectedSlot.starts_at, hasMounted)} –{" "}
                      {formatSlotTime(selectedSlot.ends_at, hasMounted)} (
                      {formatDurationMinutes(
                        selectedSlot.starts_at,
                        selectedSlot.ends_at,
                      )}{" "}
                      min)
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-wrap gap-2">
                  {selectedAppointment.status === "scheduled" ? (
                    <button
                      type="button"
                      disabled={actionPending !== null}
                      onClick={handleStartConsultation}
                      className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {actionPending === "start"
                        ? "Starting..."
                        : "Start Consultation"}
                    </button>
                  ) : null}

                  {selectedAppointment.status === "in_progress" ? (
                    <button
                      type="button"
                      disabled={actionPending !== null}
                      onClick={handleCompleteConsultation}
                      className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {actionPending === "complete"
                        ? "Completing..."
                        : "Complete Consultation"}
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Reason for Visit
                  </h3>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">
                    {selectedAppointment.reason_for_visit ||
                      "No reason provided."}
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Medical History
                  </h3>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">
                    {selectedAppointment.medical_history ||
                      "No medical history provided."}
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Prior Prescriptions ({selectedAttachments.length})
                </h3>
                {selectedAttachments.length === 0 ? (
                  <p className="mt-2 text-sm text-slate-500">
                    No prior prescription files uploaded for this appointment.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {selectedAttachments.map((attachment) => (
                      <li
                        key={attachment.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-slate-900">
                            {attachment.file_name}
                          </div>
                          <div className="text-xs text-slate-500">
                            {attachment.mime_type} ·{" "}
                            {formatBytes(attachment.size_bytes)}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={openingAttachmentId === attachment.id}
                          onClick={() => handleOpenAttachment(attachment.id)}
                          className="rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {openingAttachmentId === attachment.id
                            ? "Opening..."
                            : "View File"}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 p-4">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="doctor-observations"
                    className="text-xs font-semibold uppercase tracking-wide text-slate-600"
                  >
                    Doctor Observations
                  </label>
                  <span className="text-xs text-slate-500">
                    {observationsDraft.length} / {MAX_DOCTOR_OBSERVATIONS_LENGTH}
                  </span>
                </div>

                <textarea
                  id="doctor-observations"
                  rows={5}
                  maxLength={MAX_DOCTOR_OBSERVATIONS_LENGTH}
                  disabled={!isObservationEditable || actionPending !== null}
                  value={observationsDraft}
                  onChange={(event) => {
                    const value = event.target.value;
                    setDraftsById((prev) => ({
                      ...prev,
                      [selectedAppointment.id]: value,
                    }));
                  }}
                  placeholder={
                    isObservationEditable
                      ? "Enter clinical findings, vitals, assessment, and consultation notes..."
                      : "Observations are locked for completed or cancelled appointments."
                  }
                  className="mt-2 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-600"
                />

                <div className="mt-3 flex items-center justify-between gap-3">
                  <p className="text-xs text-slate-500">
                    {isObservationEditable
                      ? "Editable while appointment is scheduled or in progress."
                      : "Read-only after consultation completion or cancellation."}
                  </p>
                  {isObservationEditable ? (
                    <button
                      type="button"
                      disabled={actionPending !== null}
                      onClick={handleSaveObservations}
                      className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 shadow-xs transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {actionPending === "save"
                        ? "Saving..."
                        : "Save Observations"}
                    </button>
                  ) : null}
                </div>
              </div>

              <DoctorOrdersPanel
                key={selectedAppointment.id}
                appointmentId={selectedAppointment.id}
                isActiveAppointment={Boolean(isObservationEditable)}
                pharmacyOrders={selectedPharmacyOrders}
                labOrders={selectedLabOrders}
                onFeedback={setFeedback}
                onOrderCreated={() => router.refresh()}
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
