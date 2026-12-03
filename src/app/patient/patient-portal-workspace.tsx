"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  formatDurationMinutes,
  formatSlotDate,
  formatSlotTime,
  getLocalDateKey,
} from "@/lib/admin/date-display";
import { useHasMounted } from "@/lib/admin/use-has-mounted";
import {
  bookPatientSlotAction,
  cancelPatientAppointmentAction,
  deletePatientAttachmentAction,
  getPatientAttachmentSignedUrlAction,
  getPatientLabReportSignedUrlAction,
  uploadPatientPrescriptionAction,
} from "@/lib/patient/actions";
import {
  type Appointment,
  type AppointmentAttachment,
  type AppointmentStatus,
  type LabOrder,
  type LabOrderStatus,
  MAX_CLINIC_FILE_BYTES,
  type PharmacyOrder,
  type PharmacyOrderStatus,
  type Profile,
  type Slot,
} from "@/lib/types/domain";

export interface PatientPortalWorkspaceProps {
  patientName: string;
  doctors: Profile[];
  availableSlots: Slot[];
  appointments: Appointment[];
  appointmentSlots: Slot[];
  attachments?: AppointmentAttachment[];
  pharmacyOrders?: PharmacyOrder[];
  labOrders?: LabOrder[];
  loadError?: string | null;
}

const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  scheduled: "Scheduled",
  in_progress: "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
};

const APPOINTMENT_STATUS_CLASSES: Record<AppointmentStatus, string> = {
  scheduled: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  in_progress: "bg-indigo-50 text-indigo-800 ring-indigo-200",
  completed: "bg-slate-100 text-slate-700 ring-slate-300",
  cancelled: "bg-rose-50 text-rose-800 ring-rose-200",
};

const STATUS_SORT_WEIGHT: Record<AppointmentStatus, number> = {
  scheduled: 0,
  in_progress: 1,
  completed: 2,
  cancelled: 3,
};

const PHARMACY_STATUS_LABELS: Record<PharmacyOrderStatus, string> = {
  pending: "Pending",
  preparing: "Preparing",
  delivered: "Delivered",
};

const PHARMACY_STATUS_CLASSES: Record<PharmacyOrderStatus, string> = {
  pending: "bg-amber-50 text-amber-800 ring-amber-200",
  preparing: "bg-indigo-50 text-indigo-800 ring-indigo-200",
  delivered: "bg-emerald-50 text-emerald-800 ring-emerald-200",
};

const LAB_STATUS_LABELS: Record<LabOrderStatus, string> = {
  ordered: "Ordered",
  sample_collected: "Sample collected",
  completed: "Completed",
};

const LAB_STATUS_CLASSES: Record<LabOrderStatus, string> = {
  ordered: "bg-amber-50 text-amber-800 ring-amber-200",
  sample_collected: "bg-indigo-50 text-indigo-800 ring-indigo-200",
  completed: "bg-emerald-50 text-emerald-800 ring-emerald-200",
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const EMPTY_ATTACHMENTS: AppointmentAttachment[] = [];
const EMPTY_PHARMACY_ORDERS: PharmacyOrder[] = [];
const EMPTY_LAB_ORDERS: LabOrder[] = [];

export function PatientPortalWorkspace({
  patientName,
  doctors,
  availableSlots,
  appointments,
  appointmentSlots,
  attachments = EMPTY_ATTACHMENTS,
  pharmacyOrders = EMPTY_PHARMACY_ORDERS,
  labOrders = EMPTY_LAB_ORDERS,
  loadError = null,
}: PatientPortalWorkspaceProps) {
  const router = useRouter();
  const hasMounted = useHasMounted();

  const [prevAvailableSlots, setPrevAvailableSlots] =
    useState<Slot[]>(availableSlots);
  const [openSlots, setOpenSlots] = useState<Slot[]>(availableSlots);

  const [prevAppointments, setPrevAppointments] =
    useState<Appointment[]>(appointments);
  const [myAppointments, setMyAppointments] =
    useState<Appointment[]>(appointments);

  const [prevAppointmentSlots, setPrevAppointmentSlots] =
    useState<Slot[]>(appointmentSlots);
  const [knownSlots, setKnownSlots] = useState<Slot[]>(appointmentSlots);

  const [prevAttachments, setPrevAttachments] =
    useState<AppointmentAttachment[]>(attachments);
  const [myAttachments, setMyAttachments] =
    useState<AppointmentAttachment[]>(attachments);

  if (availableSlots !== prevAvailableSlots) {
    setPrevAvailableSlots(availableSlots);
    setOpenSlots(availableSlots);
  }
  if (appointments !== prevAppointments) {
    setPrevAppointments(appointments);
    setMyAppointments(appointments);
  }
  if (appointmentSlots !== prevAppointmentSlots) {
    setPrevAppointmentSlots(appointmentSlots);
    setKnownSlots(appointmentSlots);
  }
  if (attachments !== prevAttachments) {
    setPrevAttachments(attachments);
    setMyAttachments(attachments);
  }

  const [doctorFilter, setDoctorFilter] = useState<string>("all");
  const [dateFilter, setDateFilter] = useState<string>("");

  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [reasonForVisit, setReasonForVisit] = useState<string>("");
  const [medicalHistory, setMedicalHistory] = useState<string>("");
  const [isBooking, startBooking] = useTransition();

  const [cancellingIds, setCancellingIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [uploadingAppointmentIds, setUploadingAppointmentIds] = useState<
    Set<string>
  >(() => new Set());
  const [deletingAttachmentIds, setDeletingAttachmentIds] = useState<
    Set<string>
  >(() => new Set());
  const [openingFileIds, setOpeningFileIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const doctorMap = useMemo(() => {
    const map = new Map<string, Profile>();
    for (const doctor of doctors) {
      map.set(doctor.id, doctor);
    }
    return map;
  }, [doctors]);

  const slotMap = useMemo(() => {
    const map = new Map<string, Slot>();
    for (const slot of knownSlots) {
      map.set(slot.id, slot);
    }
    for (const slot of openSlots) {
      map.set(slot.id, slot);
    }
    return map;
  }, [knownSlots, openSlots]);

  const filteredSlots = useMemo(() => {
    return openSlots.filter((slot) => {
      if (!doctorMap.has(slot.doctor_id)) {
        return false;
      }
      if (doctorFilter !== "all" && slot.doctor_id !== doctorFilter) {
        return false;
      }
      if (dateFilter !== "") {
        const slotDate = getLocalDateKey(slot.starts_at, hasMounted);
        if (slotDate !== dateFilter) {
          return false;
        }
      }
      return true;
    });
  }, [openSlots, doctorMap, doctorFilter, dateFilter, hasMounted]);

  const selectedSlot = useMemo(() => {
    if (!selectedSlotId) {
      return null;
    }
    return filteredSlots.find((slot) => slot.id === selectedSlotId) ?? null;
  }, [filteredSlots, selectedSlotId]);

  const sortedAppointments = useMemo(() => {
    return [...myAppointments].sort((a, b) => {
      const weightDiff =
        STATUS_SORT_WEIGHT[a.status] - STATUS_SORT_WEIGHT[b.status];
      if (weightDiff !== 0) {
        return weightDiff;
      }
      const slotA = slotMap.get(a.slot_id);
      const slotB = slotMap.get(b.slot_id);
      if (slotA && slotB) {
        return Date.parse(slotA.starts_at) - Date.parse(slotB.starts_at);
      }
      return Date.parse(b.created_at) - Date.parse(a.created_at);
    });
  }, [myAppointments, slotMap]);

  const activeDoctorOpenSlotCount = useMemo(
    () => openSlots.filter((slot) => doctorMap.has(slot.doctor_id)).length,
    [openSlots, doctorMap],
  );

  const scheduledCount = useMemo(
    () => myAppointments.filter((a) => a.status === "scheduled").length,
    [myAppointments],
  );

  const attachmentsByAppointment = useMemo(() => {
    const map = new Map<string, AppointmentAttachment[]>();
    for (const attachment of myAttachments) {
      const list = map.get(attachment.appointment_id) ?? [];
      list.push(attachment);
      map.set(attachment.appointment_id, list);
    }
    return map;
  }, [myAttachments]);

  const pharmacyOrdersByAppointment = useMemo(() => {
    const map = new Map<string, PharmacyOrder[]>();
    for (const order of pharmacyOrders) {
      const list = map.get(order.appointment_id) ?? [];
      list.push(order);
      map.set(order.appointment_id, list);
    }
    return map;
  }, [pharmacyOrders]);

  const labOrdersByAppointment = useMemo(() => {
    const map = new Map<string, LabOrder[]>();
    for (const order of labOrders) {
      const list = map.get(order.appointment_id) ?? [];
      list.push(order);
      map.set(order.appointment_id, list);
    }
    return map;
  }, [labOrders]);

  function handleSelectSlot(slotId: string) {
    setSelectedSlotId(slotId);
    setFeedback(null);
  }

  function handleClearSelection() {
    setSelectedSlotId(null);
    setReasonForVisit("");
    setMedicalHistory("");
  }

  function handleBookSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedSlot) {
      return;
    }

    setFeedback(null);
    startBooking(async () => {
      try {
        const result = await bookPatientSlotAction({
          slotId: selectedSlot.id,
          reasonForVisit,
          medicalHistory,
        });

        if (!result.ok) {
          setFeedback({ type: "error", message: result.error });
          router.refresh();
          return;
        }

        const bookedDoctor = doctorMap.get(selectedSlot.doctor_id);
        setOpenSlots((prev) =>
          prev.filter((slot) => slot.id !== selectedSlot.id),
        );
        setMyAppointments((prev) => [result.data, ...prev]);
        setSelectedSlotId(null);
        setReasonForVisit("");
        setMedicalHistory("");
        setFeedback({
          type: "success",
          message: `Appointment booked with ${bookedDoctor?.full_name ?? "your doctor"} for ${formatSlotDate(selectedSlot.starts_at, hasMounted)} at ${formatSlotTime(selectedSlot.starts_at, hasMounted)}.`,
        });
        router.refresh();
      } catch {
        setFeedback({
          type: "error",
          message:
            "Unable to book the appointment right now. Please try again.",
        });
      }
    });
  }

  async function handleCancelAppointment(appointment: Appointment) {
    setFeedback(null);
    setCancellingIds((prev) => new Set(prev).add(appointment.id));

    try {
      const result = await cancelPatientAppointmentAction({
        appointmentId: appointment.id,
      });

      if (!result.ok) {
        setFeedback({ type: "error", message: result.error });
        router.refresh();
        return;
      }

      setMyAppointments((prev) =>
        prev.map((item) => (item.id === appointment.id ? result.data : item)),
      );
      setFeedback({
        type: "success",
        message:
          "Appointment cancelled. The time slot has been released back to the clinic schedule.",
      });
      router.refresh();
    } catch {
      setFeedback({
        type: "error",
        message:
          "Unable to cancel the appointment right now. Please try again.",
      });
    } finally {
      setCancellingIds((prev) => {
        const next = new Set(prev);
        next.delete(appointment.id);
        return next;
      });
    }
  }

  async function handleUploadPrescription(
    event: React.FormEvent<HTMLFormElement>,
    appointmentId: string,
  ) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    formData.set("appointmentId", appointmentId);

    const selectedFile = formData.get("file");
    if (!(selectedFile instanceof File) || selectedFile.size <= 0) {
      setFeedback({
        type: "error",
        message: "Selected file is empty. Please choose a valid prescription file.",
      });
      return;
    }
    if (selectedFile.size > MAX_CLINIC_FILE_BYTES) {
      setFeedback({
        type: "error",
        message: "Prescription file must be 10 MB or smaller.",
      });
      return;
    }

    setFeedback(null);
    setUploadingAppointmentIds((prev) => new Set(prev).add(appointmentId));

    try {
      const result = await uploadPatientPrescriptionAction(formData);
      if (!result.ok) {
        setFeedback({ type: "error", message: result.error });
        return;
      }

      setMyAttachments((prev) => [result.data, ...prev]);
      form.reset();
      setFeedback({
        type: "success",
        message: `Uploaded "${result.data.file_name}" to your appointment.`,
      });
      router.refresh();
    } catch {
      setFeedback({
        type: "error",
        message: "Unable to upload prescription file right now. Please try again.",
      });
    } finally {
      setUploadingAppointmentIds((prev) => {
        const next = new Set(prev);
        next.delete(appointmentId);
        return next;
      });
    }
  }

  async function handleDeleteAttachment(attachment: AppointmentAttachment) {
    setFeedback(null);
    setDeletingAttachmentIds((prev) => new Set(prev).add(attachment.id));

    try {
      const result = await deletePatientAttachmentAction({
        attachmentId: attachment.id,
      });
      if (!result.ok) {
        setFeedback({ type: "error", message: result.error });
        router.refresh();
        return;
      }

      setMyAttachments((prev) =>
        prev.filter((item) => item.id !== attachment.id),
      );
      setFeedback({
        type: "success",
        message: `Removed "${attachment.file_name}".`,
      });
      router.refresh();
    } catch {
      setFeedback({
        type: "error",
        message: "Unable to delete attachment right now. Please try again.",
      });
    } finally {
      setDeletingAttachmentIds((prev) => {
        const next = new Set(prev);
        next.delete(attachment.id);
        return next;
      });
    }
  }

  async function handleOpenSignedFile(
    key: string,
    fetchSignedUrl: () => Promise<
      { ok: true; data: { signedUrl: string } } | { ok: false; error: string }
    >,
  ) {
    setFeedback(null);
    setOpeningFileIds((prev) => new Set(prev).add(key));

    try {
      const result = await fetchSignedUrl();
      if (!result.ok) {
        setFeedback({ type: "error", message: result.error });
        return;
      }

      const opened = window.open(
        result.data.signedUrl,
        "_blank",
        "noopener,noreferrer",
      );
      if (!opened) {
        setFeedback({
          type: "error",
          message:
            "Popup blocked by your browser. Please allow popups for this site to view the file.",
        });
      }
    } catch {
      setFeedback({
        type: "error",
        message: "Unable to open file right now. Please try again.",
      });
    } finally {
      setOpeningFileIds((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  }

  const hasActiveFilters = doctorFilter !== "all" || dateFilter !== "";

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
              Patient Workspace
            </p>
            <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">
              Welcome, {patientName}
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-slate-600">
              Browse available doctor slots, book your consultation, and manage
              your upcoming appointments.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5">
              <p className="text-xs font-medium text-slate-500">
                Open Slots
              </p>
              <p className="mt-0.5 text-lg font-semibold text-slate-900">
                {activeDoctorOpenSlotCount}
              </p>
            </div>
            <div className="rounded-xl border border-teal-200 bg-teal-50/60 px-4 py-2.5">
              <p className="text-xs font-medium text-teal-800">
                Upcoming Scheduled
              </p>
              <p className="mt-0.5 text-lg font-semibold text-teal-900">
                {scheduledCount}
              </p>
            </div>
          </div>
        </div>
      </section>

      {loadError ? (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          {loadError}
        </div>
      ) : null}

      {feedback ? (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="shrink-0 text-xs font-semibold underline hover:no-underline"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <section className="space-y-4 lg:col-span-7">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Available Doctor Slots
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Filter by doctor or date and select a slot to book.
                </p>
              </div>
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={() => {
                    setDoctorFilter("all");
                    setDateFilter("");
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Clear filters
                </button>
              ) : null}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="patient-doctor-filter"
                  className="block text-xs font-medium text-slate-700"
                >
                  Doctor
                </label>
                <select
                  id="patient-doctor-filter"
                  value={doctorFilter}
                  onChange={(event) => setDoctorFilter(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                >
                  <option value="all">All active doctors</option>
                  {doctors.map((doctor) => (
                    <option key={doctor.id} value={doctor.id}>
                      {doctor.full_name}
                      {doctor.specialty ? ` (${doctor.specialty})` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="patient-date-filter"
                  className="block text-xs font-medium text-slate-700"
                >
                  Date
                </label>
                <input
                  id="patient-date-filter"
                  type="date"
                  value={dateFilter}
                  onChange={(event) => setDateFilter(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                />
              </div>
            </div>

            {selectedSlot ? (
              <form
                onSubmit={handleBookSubmit}
                className="mt-5 rounded-xl border border-teal-200 bg-teal-50/40 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-teal-800">
                      Confirm Booking
                    </p>
                    <p className="mt-1 text-sm font-semibold text-slate-900">
                      {doctorMap.get(selectedSlot.doctor_id)?.full_name ??
                        "Clinic Doctor"}
                    </p>
                    <p className="text-xs text-slate-600">
                      {formatSlotDate(selectedSlot.starts_at, hasMounted)} ·{" "}
                      {formatSlotTime(selectedSlot.starts_at, hasMounted)} –{" "}
                      {formatSlotTime(selectedSlot.ends_at, hasMounted)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearSelection}
                    disabled={isBooking}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Change slot
                  </button>
                </div>

                <div className="mt-4 space-y-3">
                  <div>
                    <label
                      htmlFor="reason-for-visit"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Reason for visit <span className="text-rose-600">*</span>
                    </label>
                    <textarea
                      id="reason-for-visit"
                      name="reasonForVisit"
                      required
                      maxLength={500}
                      rows={2}
                      value={reasonForVisit}
                      onChange={(event) =>
                        setReasonForVisit(event.target.value)
                      }
                      placeholder="Briefly describe your symptoms or reason for consultation"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="medical-history"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Relevant medical history (optional)
                    </label>
                    <textarea
                      id="medical-history"
                      name="medicalHistory"
                      maxLength={2000}
                      rows={2}
                      value={medicalHistory}
                      onChange={(event) =>
                        setMedicalHistory(event.target.value)
                      }
                      placeholder="Allergies, current medications, or chronic conditions"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                    />
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={handleClearSelection}
                    disabled={isBooking}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isBooking || reasonForVisit.trim().length === 0}
                    className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-teal-800 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isBooking ? "Booking..." : "Confirm Booking"}
                  </button>
                </div>
              </form>
            ) : null}

            <div className="mt-4 space-y-3">
              {filteredSlots.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center">
                  <p className="text-sm font-medium text-slate-700">
                    No available slots match your current filters.
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Try choosing another doctor or clearing the date filter.
                  </p>
                </div>
              ) : (
                filteredSlots.map((slot) => {
                  const doctor = doctorMap.get(slot.doctor_id);
                  const duration = formatDurationMinutes(
                    slot.starts_at,
                    slot.ends_at,
                  );
                  const isSelected = selectedSlotId === slot.id;

                  return (
                    <article
                      key={slot.id}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 transition ${
                        isSelected
                          ? "border-teal-500 bg-teal-50/40 ring-1 ring-teal-500"
                          : "border-slate-200 bg-white hover:border-slate-300"
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-slate-900">
                            {doctor?.full_name ?? "Clinic Doctor"}
                          </h3>
                          {doctor?.specialty ? (
                            <span className="inline-flex items-center rounded-full bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-800 ring-1 ring-teal-200">
                              {doctor.specialty}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-xs font-medium text-slate-700">
                          {formatSlotDate(slot.starts_at, hasMounted)} ·{" "}
                          {formatSlotTime(slot.starts_at, hasMounted)} –{" "}
                          {formatSlotTime(slot.ends_at, hasMounted)}
                          {duration > 0 ? ` (${duration} min)` : ""}
                        </p>
                        {slot.notes ? (
                          <p className="text-xs text-slate-500">{slot.notes}</p>
                        ) : null}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSelectSlot(slot.id)}
                        disabled={isBooking}
                        aria-pressed={isSelected}
                        aria-label={`${isSelected ? "Selected" : "Book"} slot with ${doctor?.full_name ?? "Clinic Doctor"} on ${formatSlotDate(slot.starts_at, hasMounted)} at ${formatSlotTime(slot.starts_at, hasMounted)}`}
                        className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-teal-600 focus:ring-offset-1 ${
                          isSelected
                            ? "bg-teal-800 text-white"
                            : "bg-teal-700 text-white hover:bg-teal-800"
                        }`}
                      >
                        {isSelected ? "Selected" : "Book Slot"}
                      </button>
                    </article>
                  );
                })
              )}
            </div>
          </div>
        </section>

        <section className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">
              My Appointments
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Your scheduled, active, and past clinic visits.
            </p>

            <div className="mt-4 space-y-3">
              {sortedAppointments.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center">
                  <p className="text-sm font-medium text-slate-700">
                    You have no appointments yet.
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Select an open slot from the list to book your first visit.
                  </p>
                </div>
              ) : (
                sortedAppointments.map((appointment) => {
                  const doctor = doctorMap.get(appointment.doctor_id);
                  const slot = slotMap.get(appointment.slot_id);
                  const isCancelling = cancellingIds.has(appointment.id);
                  const canManageAttachments =
                    appointment.status === "scheduled" ||
                    appointment.status === "in_progress";
                  const isUploading = uploadingAppointmentIds.has(
                    appointment.id,
                  );
                  const appointmentAttachments =
                    attachmentsByAppointment.get(appointment.id) ?? [];
                  const appointmentPharmacyOrders =
                    pharmacyOrdersByAppointment.get(appointment.id) ?? [];
                  const appointmentLabOrders =
                    labOrdersByAppointment.get(appointment.id) ?? [];

                  return (
                    <article
                      key={appointment.id}
                      className="rounded-xl border border-slate-200 bg-white p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold text-slate-900">
                            {doctor?.full_name ?? "Clinic Doctor"}
                          </h3>
                          {doctor?.specialty ? (
                            <p className="text-xs text-slate-500">
                              {doctor.specialty}
                            </p>
                          ) : null}
                        </div>
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${
                            APPOINTMENT_STATUS_CLASSES[appointment.status]
                          }`}
                        >
                          {APPOINTMENT_STATUS_LABELS[appointment.status]}
                        </span>
                      </div>

                      {slot ? (
                        <p className="mt-2 text-xs font-medium text-slate-700">
                          {formatSlotDate(slot.starts_at, hasMounted)} ·{" "}
                          {formatSlotTime(slot.starts_at, hasMounted)} –{" "}
                          {formatSlotTime(slot.ends_at, hasMounted)}
                        </p>
                      ) : (
                        <p className="mt-2 text-xs text-slate-500">
                          Slot schedule unavailable
                        </p>
                      )}

                      {appointment.reason_for_visit ? (
                        <p className="mt-2 text-xs text-slate-600">
                          <span className="font-medium text-slate-800">
                            Reason:
                          </span>{" "}
                          {appointment.reason_for_visit}
                        </p>
                      ) : null}

                      {appointment.medical_history ? (
                        <p className="mt-1 text-xs text-slate-600">
                          <span className="font-medium text-slate-800">
                            History:
                          </span>{" "}
                          {appointment.medical_history}
                        </p>
                      ) : null}

                      {appointment.doctor_observations ? (
                        <p className="mt-1 rounded-lg bg-slate-50 p-2 text-xs text-slate-700">
                          <span className="font-medium text-slate-900">
                            Doctor notes:
                          </span>{" "}
                          {appointment.doctor_observations}
                        </p>
                      ) : null}

                      {(canManageAttachments ||
                        appointmentAttachments.length > 0) ? (
                        <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                          <p className="text-xs font-semibold text-slate-800">
                            Prior Prescriptions
                          </p>

                          {appointmentAttachments.length > 0 ? (
                            <ul className="space-y-1.5">
                              {appointmentAttachments.map((attachment) => {
                                const isDeleting = deletingAttachmentIds.has(
                                  attachment.id,
                                );
                                const isOpening = openingFileIds.has(
                                  `att:${attachment.id}`,
                                );

                                return (
                                  <li
                                    key={attachment.id}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <p className="truncate font-medium text-slate-800">
                                        {attachment.file_name}
                                      </p>
                                      <p className="text-[11px] text-slate-500">
                                        {formatFileSize(attachment.size_bytes)}
                                      </p>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={isOpening || isDeleting}
                                        onClick={() =>
                                          handleOpenSignedFile(
                                            `att:${attachment.id}`,
                                            () =>
                                              getPatientAttachmentSignedUrlAction(
                                                {
                                                  attachmentId: attachment.id,
                                                },
                                              ),
                                          )
                                        }
                                        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                                      >
                                        {isOpening ? "Opening..." : "View"}
                                      </button>
                                      {canManageAttachments ? (
                                        <button
                                          type="button"
                                          disabled={isDeleting || isOpening}
                                          onClick={() =>
                                            handleDeleteAttachment(attachment)
                                          }
                                          className="rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                                        >
                                          {isDeleting ? "Deleting..." : "Delete"}
                                        </button>
                                      ) : null}
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>
                          ) : (
                            <p className="text-xs text-slate-500">
                              No prior prescriptions uploaded yet.
                            </p>
                          )}

                          {canManageAttachments ? (
                            <form
                              onSubmit={(event) =>
                                handleUploadPrescription(event, appointment.id)
                              }
                              className="space-y-1 pt-1"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  type="file"
                                  name="file"
                                  required
                                  accept=".pdf,image/png,image/jpeg,image/webp"
                                  disabled={isUploading}
                                  aria-label={`Upload prior prescription for appointment with ${doctor?.full_name ?? "Clinic Doctor"}`}
                                  className="min-w-0 flex-1 text-xs text-slate-600 file:mr-2 file:rounded-md file:border file:border-slate-300 file:bg-white file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-50"
                                />
                                <button
                                  type="submit"
                                  disabled={isUploading}
                                  className="shrink-0 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {isUploading ? "Uploading..." : "Upload Rx"}
                                </button>
                              </div>
                              <p className="text-[11px] text-slate-500">
                                PDF, PNG, JPEG, or WebP up to 10 MB.
                              </p>
                            </form>
                          ) : null}
                        </div>
                      ) : null}

                      {appointmentPharmacyOrders.length > 0 ? (
                        <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                          <p className="text-xs font-semibold text-slate-800">
                            Pharmacy Orders
                          </p>
                          <div className="space-y-2">
                            {appointmentPharmacyOrders.map((order) => (
                              <div
                                key={order.id}
                                className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-medium text-slate-800">
                                    Prescription Medications
                                  </span>
                                  <span
                                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${PHARMACY_STATUS_CLASSES[order.status]}`}
                                  >
                                    {PHARMACY_STATUS_LABELS[order.status]}
                                  </span>
                                </div>
                                <ul className="mt-1.5 space-y-1 text-slate-700">
                                  {order.items.map((item, idx) => (
                                    <li key={`${order.id}-item-${idx}`}>
                                      <span className="font-medium text-slate-900">
                                        {item.medicineName}
                                      </span>{" "}
                                      · {item.dosage} · {item.frequency} ·{" "}
                                      {item.duration}
                                      {item.instructions
                                        ? ` (${item.instructions})`
                                        : ""}
                                    </li>
                                  ))}
                                </ul>
                                {order.notes ? (
                                  <p className="mt-1 text-[11px] text-slate-500">
                                    Note: {order.notes}
                                  </p>
                                ) : null}
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      {appointmentLabOrders.length > 0 ? (
                        <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                          <p className="text-xs font-semibold text-slate-800">
                            Lab Orders
                          </p>
                          <div className="space-y-2">
                            {appointmentLabOrders.map((order) => {
                              const isOpeningReport = openingFileIds.has(
                                `lab:${order.id}`,
                              );
                              return (
                                <div
                                  key={order.id}
                                  className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-semibold text-slate-900">
                                      {order.test_name}
                                    </span>
                                    <span
                                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${LAB_STATUS_CLASSES[order.status]}`}
                                    >
                                      {LAB_STATUS_LABELS[order.status]}
                                    </span>
                                  </div>
                                  {order.clinical_notes ? (
                                    <p className="mt-1 text-slate-600">
                                      <span className="font-medium text-slate-700">
                                        Clinical notes:
                                      </span>{" "}
                                      {order.clinical_notes}
                                    </p>
                                  ) : null}
                                  {order.result_notes ? (
                                    <p className="mt-1 text-slate-700">
                                      <span className="font-medium text-slate-900">
                                        Result notes:
                                      </span>{" "}
                                      {order.result_notes}
                                    </p>
                                  ) : null}
                                  {order.report_storage_path ? (
                                    <div className="mt-2">
                                      <button
                                        type="button"
                                        disabled={isOpeningReport}
                                        onClick={() =>
                                          handleOpenSignedFile(
                                            `lab:${order.id}`,
                                            () =>
                                              getPatientLabReportSignedUrlAction(
                                                { labOrderId: order.id },
                                              ),
                                          )
                                        }
                                        className="rounded-md border border-teal-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-50"
                                      >
                                        {isOpeningReport
                                          ? "Opening report..."
                                          : order.report_file_name
                                            ? `View Report (${order.report_file_name})`
                                            : "View Report"}
                                      </button>
                                    </div>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}

                      {appointment.status === "scheduled" ? (
                        <div className="mt-3 flex justify-end border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            onClick={() => handleCancelAppointment(appointment)}
                            disabled={isCancelling}
                            aria-label={`Cancel appointment with ${doctor?.full_name ?? "Clinic Doctor"}${slot ? ` on ${formatSlotDate(slot.starts_at, hasMounted)} at ${formatSlotTime(slot.starts_at, hasMounted)}` : ""}`}
                            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 focus:outline-none focus:ring-2 focus:ring-rose-500 focus:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {isCancelling
                              ? "Cancelling..."
                              : "Cancel Appointment"}
                          </button>
                        </div>
                      ) : null}
                    </article>
                  );
                })
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
