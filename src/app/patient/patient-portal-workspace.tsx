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
} from "@/lib/patient/actions";
import type {
  Appointment,
  AppointmentStatus,
  Profile,
  Slot,
} from "@/lib/types/domain";

export interface PatientPortalWorkspaceProps {
  patientName: string;
  doctors: Profile[];
  availableSlots: Slot[];
  appointments: Appointment[];
  appointmentSlots: Slot[];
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

export function PatientPortalWorkspace({
  patientName,
  doctors,
  availableSlots,
  appointments,
  appointmentSlots,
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

  const [doctorFilter, setDoctorFilter] = useState<string>("all");
  const [dateFilter, setDateFilter] = useState<string>("");

  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [reasonForVisit, setReasonForVisit] = useState<string>("");
  const [medicalHistory, setMedicalHistory] = useState<string>("");
  const [isBooking, startBooking] = useTransition();

  const [cancellingIds, setCancellingIds] = useState<Set<string>>(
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
