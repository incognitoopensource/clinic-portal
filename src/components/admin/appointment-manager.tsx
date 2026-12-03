"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  assignAppointmentAction,
  cancelAppointmentAction,
  rescheduleAppointmentAction,
} from "@/lib/admin/appointment-actions";
import {
  type AppointmentListItem,
  buildAppointmentListItems,
  filterAppointmentItems,
  getActiveDoctors,
  getActivePatients,
  getAppointmentStatusCounts,
  getAvailableSlotsForDoctor,
  getDoctorDirectory,
} from "@/lib/admin/appointments";
import { formatSlotDate, formatSlotTime } from "@/lib/admin/date-display";
import { useHasMounted } from "@/lib/admin/use-has-mounted";
import {
  APPOINTMENT_STATUSES,
  type Appointment,
  type AppointmentStatus,
  type Profile,
  type Slot,
} from "@/lib/types/domain";

interface AppointmentManagerProps {
  initialAppointments: Appointment[];
  initialSlots: Slot[];
  availableSlots: Slot[];
  profiles: Profile[];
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

const FILTER_STATUSES: ReadonlyArray<"all" | AppointmentStatus> = [
  "all",
  ...APPOINTMENT_STATUSES,
];

export function AppointmentManager({
  initialAppointments,
  initialSlots,
  availableSlots,
  profiles,
  loadError = null,
}: AppointmentManagerProps) {
  const router = useRouter();
  const hasMounted = useHasMounted();

  const [prevInitialAppointments, setPrevInitialAppointments] =
    useState<Appointment[]>(initialAppointments);
  const [appointments, setAppointments] = useState<Appointment[]>(
    initialAppointments,
  );
  const [prevInitialSlots, setPrevInitialSlots] = useState<Slot[]>(initialSlots);
  const [slots, setSlots] = useState<Slot[]>(initialSlots);
  const [prevAvailableSlots, setPrevAvailableSlots] =
    useState<Slot[]>(availableSlots);
  const [openSlots, setOpenSlots] = useState<Slot[]>(availableSlots);

  // A refreshed server render is authoritative; local optimistic rows are
  // replaced instead of merged so concurrent reception changes never linger.
  if (initialAppointments !== prevInitialAppointments) {
    setPrevInitialAppointments(initialAppointments);
    setAppointments(initialAppointments);
  }
  if (initialSlots !== prevInitialSlots) {
    setPrevInitialSlots(initialSlots);
    setSlots(initialSlots);
  }
  if (availableSlots !== prevAvailableSlots) {
    setPrevAvailableSlots(availableSlots);
    setOpenSlots(availableSlots);
  }

  const [doctorFilter, setDoctorFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | AppointmentStatus>(
    "all",
  );
  const [dateFilter, setDateFilter] = useState<string>("");

  const [assignDoctorId, setAssignDoctorId] = useState<string>("");
  const [assignPatientId, setAssignPatientId] = useState<string>("");
  const [assignSlotId, setAssignSlotId] = useState<string>("");
  const [assignNote, setAssignNote] = useState<string>("");
  const [isAssigning, startAssigning] = useTransition();

  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [busyAppointmentIds, setBusyAppointmentIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [rescheduleAppointmentId, setRescheduleAppointmentId] = useState<
    string | null
  >(null);
  const [rescheduleSlotId, setRescheduleSlotId] = useState<string>("");

  const profileMap = useMemo(() => {
    const map = new Map<string, Profile>();
    for (const profile of profiles) {
      map.set(profile.id, profile);
    }
    return map;
  }, [profiles]);

  const entries = useMemo(
    () => buildAppointmentListItems(appointments, slots),
    [appointments, slots],
  );

  const doctorDirectory = useMemo(
    () =>
      getDoctorDirectory(
        profiles,
        appointments.map((appointment) => appointment.doctor_id),
      ),
    [profiles, appointments],
  );

  const activeDoctors = useMemo(
    () => getActiveDoctors(doctorDirectory),
    [doctorDirectory],
  );

  const activePatients = useMemo(() => getActivePatients(profiles), [profiles]);

  const scopedEntries = useMemo(
    () =>
      filterAppointmentItems(
        entries,
        { doctorId: doctorFilter, date: dateFilter, status: "all" },
        hasMounted,
      ),
    [entries, doctorFilter, dateFilter, hasMounted],
  );

  const statusCounts = useMemo(
    () => getAppointmentStatusCounts(scopedEntries),
    [scopedEntries],
  );

  const visibleEntries = useMemo(
    () =>
      filterAppointmentItems(
        scopedEntries,
        { doctorId: "all", date: "", status: statusFilter },
        hasMounted,
      ),
    [scopedEntries, statusFilter, hasMounted],
  );

  const effectiveAssignDoctorId = activeDoctors.some(
    (doctor) => doctor.id === assignDoctorId,
  )
    ? assignDoctorId
    : (activeDoctors[0]?.id ?? "");

  const assignableSlots = useMemo(
    () => getAvailableSlotsForDoctor(openSlots, effectiveAssignDoctorId),
    [openSlots, effectiveAssignDoctorId],
  );

  const effectiveAssignSlotId = assignableSlots.some(
    (slot) => slot.id === assignSlotId,
  )
    ? assignSlotId
    : (assignableSlots[0]?.id ?? "");

  const effectiveAssignPatientId = activePatients.some(
    (patient) => patient.id === assignPatientId,
  )
    ? assignPatientId
    : "";

  const rescheduleEntry: AppointmentListItem | null =
    rescheduleAppointmentId === null
      ? null
      : (visibleEntries.find(
          (entry) => entry.appointment.id === rescheduleAppointmentId,
        ) ?? null);

  const rescheduleOptions = useMemo(
    () =>
      rescheduleEntry
        ? getAvailableSlotsForDoctor(
            openSlots,
            rescheduleEntry.appointment.doctor_id,
          )
        : [],
    [openSlots, rescheduleEntry],
  );

  const effectiveRescheduleSlotId = rescheduleOptions.some(
    (slot) => slot.id === rescheduleSlotId,
  )
    ? rescheduleSlotId
    : (rescheduleOptions[0]?.id ?? "");

  // Server renders in UTC; the browser re-renders in its own zone. Naming the
  // zone keeps the switch from silently changing what a time means.
  const timeZoneLabel = useMemo(() => {
    if (!hasMounted) {
      return "UTC";
    }
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "local time";
  }, [hasMounted]);

  function describeSlot(slot: Slot | null | undefined): string {
    if (!slot) {
      return "the selected slot";
    }
    return `${formatSlotDate(slot.starts_at, hasMounted)} at ${formatSlotTime(
      slot.starts_at,
      hasMounted,
    )}`;
  }

  function markSlotStatus(slotId: string, status: Slot["status"]) {
    setSlots((prev) =>
      prev.map((slot) => (slot.id === slotId ? { ...slot, status } : slot)),
    );
  }

  // Target slots can come from the availability picker rather than the
  // appointment join, so insert them before marking them booked. Otherwise a
  // freshly booked row would read as "slot unavailable" until the refresh.
  function upsertSlot(slot: Slot, status: Slot["status"]) {
    const next = { ...slot, status };
    setSlots((prev) =>
      prev.some((existing) => existing.id === next.id)
        ? prev.map((existing) => (existing.id === next.id ? next : existing))
        : [...prev, next],
    );
  }

  function setRowBusy(appointmentId: string, busy: boolean) {
    setBusyAppointmentIds((prev) => {
      const next = new Set(prev);
      if (busy) {
        next.add(appointmentId);
      } else {
        next.delete(appointmentId);
      }
      return next;
    });
  }

  function handleAssign(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);

    if (!effectiveAssignDoctorId) {
      setFeedback({
        type: "error",
        message: "Select an active doctor before assigning a patient.",
      });
      return;
    }
    if (!effectiveAssignPatientId) {
      setFeedback({
        type: "error",
        message: "Select an active patient before assigning this slot.",
      });
      return;
    }
    if (!effectiveAssignSlotId) {
      setFeedback({
        type: "error",
        message: "Select an available future slot before assigning.",
      });
      return;
    }

    const selectedSlot = assignableSlots.find(
      (slot) => slot.id === effectiveAssignSlotId,
    );
    const selectedPatient = activePatients.find(
      (patient) => patient.id === effectiveAssignPatientId,
    );
    const selectedDoctor = activeDoctors.find(
      (doctor) => doctor.id === effectiveAssignDoctorId,
    );

    startAssigning(async () => {
      try {
        const result = await assignAppointmentAction({
          slotId: effectiveAssignSlotId,
          patientId: effectiveAssignPatientId,
          note: assignNote.trim() || null,
        });

        if (!result.ok) {
          setFeedback({ type: "error", message: result.error });
          return;
        }

        const assigned = result.data;
        setAppointments((prev) => [assigned, ...prev]);
        if (selectedSlot) {
          upsertSlot(selectedSlot, "booked");
        } else {
          markSlotStatus(assigned.slot_id, "booked");
        }
        setOpenSlots((prev) =>
          prev.filter((slot) => slot.id !== assigned.slot_id),
        );
        setAssignSlotId("");
        setAssignNote("");
        setFeedback({
          type: "success",
          message: `Assigned ${selectedPatient?.full_name ?? "the patient"} to ${
            selectedDoctor?.full_name ?? "the doctor"
          } on ${describeSlot(selectedSlot)}.`,
        });
        router.refresh();
      } catch {
        setFeedback({
          type: "error",
          message: "Unable to assign the appointment right now.",
        });
      }
    });
  }

  function openReschedule(appointment: Appointment) {
    setFeedback(null);
    setRescheduleAppointmentId(appointment.id);
    const options = getAvailableSlotsForDoctor(
      openSlots,
      appointment.doctor_id,
    );
    setRescheduleSlotId(options[0]?.id ?? "");
  }

  function handleReschedule(entry: AppointmentListItem) {
    setFeedback(null);

    const targetSlot = rescheduleOptions.find(
      (slot) => slot.id === effectiveRescheduleSlotId,
    );
    if (!targetSlot) {
      setFeedback({
        type: "error",
        message:
          "No other available future slot exists for this doctor. Create or unblock a slot first.",
      });
      return;
    }

    const patient = profileMap.get(entry.appointment.patient_id);
    const doctor = profileMap.get(entry.appointment.doctor_id);
    const confirmed =
      typeof window === "undefined" ||
      window.confirm(
        `Move ${patient?.full_name ?? "this patient"}'s appointment with ${
          doctor?.full_name ?? "this doctor"
        } from ${describeSlot(entry.slot)} to ${describeSlot(targetSlot)}?`,
      );
    if (!confirmed) {
      return;
    }

    setRowBusy(entry.appointment.id, true);
    void (async () => {
      try {
        const result = await rescheduleAppointmentAction({
          appointmentId: entry.appointment.id,
          slotId: targetSlot.id,
        });

        if (!result.ok) {
          setFeedback({ type: "error", message: result.error });
          return;
        }

        const updated = result.data;
        setAppointments((prev) =>
          prev.map((appointment) =>
            appointment.id === updated.id ? updated : appointment,
          ),
        );
        markSlotStatus(entry.appointment.slot_id, "available");
        upsertSlot(targetSlot, "booked");
        setOpenSlots((prev) =>
          prev.filter((slot) => slot.id !== updated.slot_id),
        );
        setRescheduleAppointmentId(null);
        setRescheduleSlotId("");
        setFeedback({
          type: "success",
          message: `Rescheduled ${patient?.full_name ?? "the appointment"} to ${describeSlot(
            targetSlot,
          )} with ${doctor?.full_name ?? "the same doctor"}.`,
        });
        router.refresh();
      } catch {
        setFeedback({
          type: "error",
          message: "Unable to reschedule the appointment right now.",
        });
      } finally {
        setRowBusy(entry.appointment.id, false);
      }
    })();
  }

  function handleCancel(entry: AppointmentListItem) {
    setFeedback(null);

    const patient = profileMap.get(entry.appointment.patient_id);
    const doctor = profileMap.get(entry.appointment.doctor_id);
    const confirmed =
      typeof window === "undefined" ||
      window.confirm(
        `Cancel ${patient?.full_name ?? "this patient"}'s appointment with ${
          doctor?.full_name ?? "this doctor"
        } on ${describeSlot(entry.slot)}? The slot returns to the available schedule.`,
      );
    if (!confirmed) {
      return;
    }

    setRowBusy(entry.appointment.id, true);
    void (async () => {
      try {
        const result = await cancelAppointmentAction({
          appointmentId: entry.appointment.id,
        });

        if (!result.ok) {
          setFeedback({ type: "error", message: result.error });
          return;
        }

        const updated = result.data;
        setAppointments((prev) =>
          prev.map((appointment) =>
            appointment.id === updated.id ? updated : appointment,
          ),
        );
        markSlotStatus(entry.appointment.slot_id, "available");
        if (rescheduleAppointmentId === updated.id) {
          setRescheduleAppointmentId(null);
        }
        setFeedback({
          type: "success",
          message: `Cancelled ${patient?.full_name ?? "the appointment"} on ${describeSlot(
            entry.slot,
          )}. The slot is available again.`,
        });
        router.refresh();
      } catch {
        setFeedback({
          type: "error",
          message: "Unable to cancel the appointment right now.",
        });
      } finally {
        setRowBusy(entry.appointment.id, false);
      }
    })();
  }

  function renderRowActions(entry: AppointmentListItem) {
    const isScheduled = entry.appointment.status === "scheduled";
    const isBusy = busyAppointmentIds.has(entry.appointment.id);
    const isRescheduleOpen = rescheduleAppointmentId === entry.appointment.id;

    if (!isScheduled) {
      return (
        <span className="text-xs text-slate-500">
          {entry.appointment.status === "cancelled"
            ? "Cancelled — read-only"
            : "Visit in progress or completed — read-only"}
        </span>
      );
    }

    return (
      <div className="flex flex-col items-stretch gap-2 sm:items-end">
        <div className="inline-flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={() =>
              isRescheduleOpen
                ? setRescheduleAppointmentId(null)
                : openReschedule(entry.appointment)
            }
            className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isRescheduleOpen ? "Keep slot" : "Reschedule"}
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => handleCancel(entry)}
            className="inline-flex items-center justify-center rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isBusy ? "Working..." : "Cancel"}
          </button>
        </div>

        {isRescheduleOpen ? (
          <div className="w-full rounded-xl border border-slate-200 bg-white p-3 text-left sm:max-w-xs">
            {rescheduleOptions.length === 0 ? (
              <p className="text-xs text-amber-800">
                No other available future slot exists for this doctor. Create
                or unblock a slot in{" "}
                <Link href="/admin/slots" className="font-semibold underline">
                  Doctor Slots
                </Link>
                .
              </p>
            ) : (
              <div className="space-y-2">
                <label className="block text-[11px] font-medium text-slate-600">
                  New slot for this doctor
                  <select
                    aria-label={`New slot for ${profileMap.get(entry.appointment.patient_id)?.full_name ?? "this appointment"}`}
                    value={effectiveRescheduleSlotId}
                    disabled={isBusy}
                    onChange={(event) => setRescheduleSlotId(event.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:bg-slate-100"
                  >
                    {rescheduleOptions.map((slot) => (
                      <option key={slot.id} value={slot.id}>
                        {formatSlotDate(slot.starts_at, hasMounted)} ·{" "}
                        {formatSlotTime(slot.starts_at, hasMounted)} –{" "}
                        {formatSlotTime(slot.ends_at, hasMounted)}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleReschedule(entry)}
                  className="inline-flex w-full items-center justify-center rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isBusy ? "Rescheduling..." : "Move appointment"}
                </button>
              </div>
            )}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
              Appointment Coordination
            </p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
              Clinic Appointment Console
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
              Review every doctor&apos;s appointments, assign an active patient
              to an available slot, and cancel or reschedule scheduled visits
              without touching the database.
            </p>
          </div>
          <div className="flex flex-col items-start gap-1 sm:items-end">
            <div className="flex flex-wrap gap-2">
              {APPOINTMENT_STATUSES.map((status) => (
                <span
                  key={status}
                  className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${APPOINTMENT_STATUS_CLASSES[status]}`}
                >
                  {APPOINTMENT_STATUS_LABELS[status]}: {statusCounts[status]}
                </span>
              ))}
            </div>
            <p className="text-[11px] text-slate-500">
              Counts reflect the selected doctor and date.
            </p>
          </div>
        </div>

        {activeDoctors.length === 0 ? (
          <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">No active doctors found</p>
            <p className="mt-1">
              Promote an account to the Doctor role and create slots before
              assigning patients.
            </p>
            <Link
              href="/admin/staff"
              className="mt-3 inline-flex items-center rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800"
            >
              Go to Staff Roles
            </Link>
          </div>
        ) : (
          <form
            onSubmit={handleAssign}
            className="mt-5 space-y-4 border-t border-slate-100 pt-5"
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  htmlFor="assign-doctor"
                  className="block text-xs font-medium text-slate-700"
                >
                  Doctor
                </label>
                <select
                  id="assign-doctor"
                  value={effectiveAssignDoctorId}
                  disabled={isAssigning}
                  onChange={(event) => {
                    setAssignDoctorId(event.target.value);
                    setAssignSlotId("");
                  }}
                  className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:bg-slate-100"
                >
                  {activeDoctors.map((doctor) => (
                    <option key={doctor.id} value={doctor.id}>
                      {doctor.full_name}
                      {doctor.specialty ? ` (${doctor.specialty})` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="assign-patient"
                  className="block text-xs font-medium text-slate-700"
                >
                  Patient
                </label>
                <select
                  id="assign-patient"
                  value={effectiveAssignPatientId}
                  disabled={isAssigning || activePatients.length === 0}
                  onChange={(event) => setAssignPatientId(event.target.value)}
                  className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:cursor-not-allowed disabled:bg-slate-100"
                >
                  <option value="">Select an active patient</option>
                  {activePatients.map((patient) => (
                    <option key={patient.id} value={patient.id}>
                      {patient.full_name} ({patient.email})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="assign-slot"
                  className="block text-xs font-medium text-slate-700"
                >
                  Available slot
                </label>
                <select
                  id="assign-slot"
                  value={effectiveAssignSlotId}
                  disabled={isAssigning || assignableSlots.length === 0}
                  onChange={(event) => setAssignSlotId(event.target.value)}
                  className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:cursor-not-allowed disabled:bg-slate-100"
                >
                  {assignableSlots.length === 0 ? (
                    <option value="">No available future slots</option>
                  ) : null}
                  {assignableSlots.map((slot) => (
                    <option key={slot.id} value={slot.id}>
                      {formatSlotDate(slot.starts_at, hasMounted)} ·{" "}
                      {formatSlotTime(slot.starts_at, hasMounted)} –{" "}
                      {formatSlotTime(slot.ends_at, hasMounted)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="assign-note"
                  className="block text-xs font-medium text-slate-700"
                >
                  Reception note (optional)
                </label>
                <input
                  id="assign-note"
                  type="text"
                  maxLength={500}
                  value={assignNote}
                  disabled={isAssigning}
                  onChange={(event) => setAssignNote(event.target.value)}
                  placeholder="e.g. Walk-in follow-up"
                  className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:bg-slate-100"
                />
              </div>
            </div>

            {assignableSlots.length === 0 ? (
              <p className="text-xs text-amber-800">
                No available future slots for this doctor. Create or unblock a
                slot in{" "}
                <Link href="/admin/slots" className="font-semibold underline">
                  Doctor Slots
                </Link>
                .
              </p>
            ) : null}
            {activePatients.length === 0 ? (
              <p className="text-xs text-amber-800">
                No active patient accounts are available to assign.
              </p>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-slate-600">
                Assignment uses the atomic booking RPC, so a slot can never be
                double-booked.
              </p>
              <button
                type="submit"
                disabled={
                  isAssigning ||
                  assignableSlots.length === 0 ||
                  activePatients.length === 0
                }
                className="inline-flex w-full items-center justify-center rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
              >
                {isAssigning ? "Assigning..." : "Assign patient to slot"}
              </button>
            </div>
          </form>
        )}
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
          aria-live={feedback.type === "error" ? "assertive" : "polite"}
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {feedback.message}
        </div>
      ) : null}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Clinic Appointments
            </h2>
            <p className="text-xs text-slate-500">
              Showing {visibleEntries.length} of {appointments.length} loaded
              appointments · times shown in{" "}
              <span suppressHydrationWarning>{timeZoneLabel}</span>
            </p>
          </div>

          <div className="grid w-full gap-3 sm:w-auto sm:grid-cols-3">
            <div>
              <label
                htmlFor="appointment-filter-doctor"
                className="block text-xs font-medium text-slate-700"
              >
                Doctor
              </label>
              <select
                id="appointment-filter-doctor"
                value={doctorFilter}
                onChange={(event) => setDoctorFilter(event.target.value)}
                className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              >
                <option value="all">All doctors</option>
                {doctorDirectory.map((doctor) => (
                  <option key={doctor.id} value={doctor.id}>
                    {doctor.full_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="appointment-filter-status"
                className="block text-xs font-medium text-slate-700"
              >
                Status
              </label>
              <select
                id="appointment-filter-status"
                value={statusFilter}
                onChange={(event) =>
                  setStatusFilter(
                    event.target.value as "all" | AppointmentStatus,
                  )
                }
                className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              >
                {FILTER_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status === "all"
                      ? "All statuses"
                      : APPOINTMENT_STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="appointment-filter-date"
                className="block text-xs font-medium text-slate-700"
              >
                Date
              </label>
              <div className="mt-1 flex items-center gap-1.5">
                <input
                  id="appointment-filter-date"
                  type="date"
                  value={dateFilter}
                  onChange={(event) => setDateFilter(event.target.value)}
                  className="block w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                />
                {dateFilter ? (
                  <button
                    type="button"
                    onClick={() => setDateFilter("")}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Clear
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {visibleEntries.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm font-medium text-slate-900">
              No appointments match the selected filters
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {appointments.length === 0
                ? "Assign a patient to an available slot above to create the first appointment."
                : "Reset the doctor, date, or status filters to see more appointments."}
            </p>
          </div>
        ) : (
          <>
            {/* Mobile card layout (prevents horizontal overflow at 375px) */}
            <div className="mt-4 space-y-3 md:hidden">
              {visibleEntries.map((entry) => {
                const patient = profileMap.get(entry.appointment.patient_id);
                const doctor = profileMap.get(entry.appointment.doctor_id);

                return (
                  <article
                    key={entry.appointment.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p
                          suppressHydrationWarning
                          className="text-sm font-semibold text-slate-900"
                        >
                          {entry.slot
                            ? formatSlotDate(entry.slot.starts_at, hasMounted)
                            : "Slot unavailable"}
                        </p>
                        {entry.slot ? (
                          <p
                            suppressHydrationWarning
                            className="text-xs text-slate-600"
                          >
                            {formatSlotTime(entry.slot.starts_at, hasMounted)} –{" "}
                            {formatSlotTime(entry.slot.ends_at, hasMounted)}
                          </p>
                        ) : null}
                      </div>
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${APPOINTMENT_STATUS_CLASSES[entry.appointment.status]}`}
                      >
                        {APPOINTMENT_STATUS_LABELS[entry.appointment.status]}
                      </span>
                    </div>

                    <div className="mt-2.5 space-y-1 text-xs text-slate-700">
                      <p className="text-sm font-medium text-slate-900">
                        {patient?.full_name ?? "Patient"}
                      </p>
                      <p className="break-all text-slate-500">
                        {patient?.email ?? "Patient record unavailable"}
                      </p>
                      <p>
                        <span className="text-slate-500">Doctor:</span>{" "}
                        <span className="font-medium text-slate-900">
                          {doctor?.full_name ?? "Doctor"}
                        </span>
                        {doctor?.specialty ? ` · ${doctor.specialty}` : ""}
                      </p>
                      {entry.appointment.reason_for_visit ? (
                        <p className="break-words text-slate-600">
                          Note: {entry.appointment.reason_for_visit}
                        </p>
                      ) : null}
                    </div>

                    <div className="mt-3">{renderRowActions(entry)}</div>
                  </article>
                );
              })}
            </div>

            {/* Desktop table layout */}
            <div className="mt-4 hidden overflow-x-auto md:block">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <caption className="sr-only">
                  Clinic appointments for the current filters, times shown in{" "}
                  <span suppressHydrationWarning>{timeZoneLabel}</span>
                </caption>
                <thead>
                  <tr className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <th scope="col" className="py-3 pr-4">
                      Patient
                    </th>
                    <th scope="col" className="py-3 pr-4">
                      Doctor
                    </th>
                    <th scope="col" className="py-3 pr-4">
                      Slot
                    </th>
                    <th scope="col" className="py-3 pr-4">
                      Status
                    </th>
                    <th scope="col" className="py-3 text-right">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleEntries.map((entry) => {
                    const patient = profileMap.get(
                      entry.appointment.patient_id,
                    );
                    const doctor = profileMap.get(entry.appointment.doctor_id);

                    return (
                      <tr key={entry.appointment.id} className="align-top">
                        <td className="max-w-xs py-3.5 pr-4">
                          <p className="font-medium text-slate-900">
                            {patient?.full_name ?? "Patient"}
                          </p>
                          <p className="break-all text-xs text-slate-500">
                            {patient?.email ?? "Patient record unavailable"}
                          </p>
                          {entry.appointment.reason_for_visit ? (
                            <p className="mt-1 break-words text-xs text-slate-600">
                              Note: {entry.appointment.reason_for_visit}
                            </p>
                          ) : null}
                        </td>

                        <td className="py-3.5 pr-4">
                          <p className="font-medium text-slate-900">
                            {doctor?.full_name ?? "Doctor"}
                          </p>
                          {doctor?.specialty ? (
                            <p className="text-xs text-slate-500">
                              {doctor.specialty}
                            </p>
                          ) : null}
                        </td>

                        <td className="py-3.5 pr-4">
                          {entry.slot ? (
                            <>
                              <p
                                suppressHydrationWarning
                                className="font-medium text-slate-900"
                              >
                                {formatSlotDate(
                                  entry.slot.starts_at,
                                  hasMounted,
                                )}
                              </p>
                              <p
                                suppressHydrationWarning
                                className="text-xs text-slate-600"
                              >
                                {formatSlotTime(
                                  entry.slot.starts_at,
                                  hasMounted,
                                )}{" "}
                                –{" "}
                                {formatSlotTime(entry.slot.ends_at, hasMounted)}
                              </p>
                            </>
                          ) : (
                            <span className="text-xs text-slate-400">
                              Slot unavailable
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 pr-4">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${APPOINTMENT_STATUS_CLASSES[entry.appointment.status]}`}
                          >
                            {APPOINTMENT_STATUS_LABELS[entry.appointment.status]}
                          </span>
                        </td>

                        <td className="py-3.5 text-right">
                          {renderRowActions(entry)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
