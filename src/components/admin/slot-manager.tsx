"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createDoctorSlotsAction,
  deleteSlotAction,
  toggleSlotBlockAction,
} from "@/lib/admin/actions";
import {
  SLOT_INTERVAL_OPTIONS,
  type SlotIntervalMinutes,
  type SlotMode,
} from "@/lib/admin/schemas";
import { generateSlotWindows } from "@/lib/admin/slots";
import {
  type Profile,
  SLOT_STATUSES,
  type Slot,
  type SlotStatus,
} from "@/lib/types/domain";

interface SlotManagerProps {
  activeDoctors: Profile[];
  doctorDirectory: Profile[];
  initialSlots: Slot[];
  defaultDate: string;
  loadError?: string | null;
}

const SLOT_STATUS_LABELS: Record<SlotStatus, string> = {
  available: "Available",
  blocked: "Blocked",
  booked: "Booked",
};

const SLOT_STATUS_CLASSES: Record<SlotStatus, string> = {
  available: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  blocked: "bg-amber-50 text-amber-800 ring-amber-200",
  booked: "bg-indigo-50 text-indigo-800 ring-indigo-200",
};

function getLocalDateKey(isoString: string, useLocal: boolean): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  if (!useLocal) {
    return isoString.slice(0, 10);
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatSlotDate(isoString: string, useLocal: boolean): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: useLocal ? undefined : "UTC",
  }).format(date);
}

function formatSlotTime(isoString: string, useLocal: boolean): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: useLocal ? undefined : "UTC",
  }).format(date);
}

function formatDurationMinutes(startIso: string, endIso: string): number {
  const diffMs = Date.parse(endIso) - Date.parse(startIso);
  if (Number.isNaN(diffMs) || diffMs <= 0) {
    return 0;
  }
  return Math.round(diffMs / 60_000);
}

const emptySubscribe = () => () => {};

function useHasMounted(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

export function SlotManager({
  activeDoctors,
  doctorDirectory,
  initialSlots,
  defaultDate,
  loadError = null,
}: SlotManagerProps) {
  const router = useRouter();
  const hasMounted = useHasMounted();

  const [prevInitialSlots, setPrevInitialSlots] = useState<Slot[]>(initialSlots);
  const [slots, setSlots] = useState<Slot[]>(initialSlots);
  if (initialSlots !== prevInitialSlots) {
    setPrevInitialSlots(initialSlots);
    setSlots(initialSlots);
  }
  const [doctorId, setDoctorId] = useState<string>(
    activeDoctors[0]?.id ?? "",
  );
  const [date, setDate] = useState<string>(defaultDate);
  const [mode, setMode] = useState<SlotMode>("interval");
  const [startTime, setStartTime] = useState<string>("09:00");
  const [endTime, setEndTime] = useState<string>("12:00");
  const [intervalMinutes, setIntervalMinutes] =
    useState<SlotIntervalMinutes>(30);
  const [notes, setNotes] = useState<string>("");

  const [doctorFilter, setDoctorFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | SlotStatus>("all");
  const [dateFilter, setDateFilter] = useState<string>("");

  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [busySlotIds, setBusySlotIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [isCreating, startCreating] = useTransition();

  const doctorMap = useMemo(() => {
    const map = new Map<string, Profile>();
    for (const doctor of doctorDirectory) {
      map.set(doctor.id, doctor);
    }
    return map;
  }, [doctorDirectory]);

  const statusCounts = useMemo(() => {
    const counts: Record<SlotStatus, number> = {
      available: 0,
      blocked: 0,
      booked: 0,
    };
    for (const slot of slots) {
      counts[slot.status] += 1;
    }
    return counts;
  }, [slots]);

  const filteredSlots = useMemo(() => {
    return [...slots]
      .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
      .filter((slot) => {
        if (doctorFilter !== "all" && slot.doctor_id !== doctorFilter) {
          return false;
        }
        if (statusFilter !== "all" && slot.status !== statusFilter) {
          return false;
        }
        if (
          dateFilter &&
          getLocalDateKey(slot.starts_at, hasMounted) !== dateFilter
        ) {
          return false;
        }
        return true;
      });
  }, [slots, doctorFilter, statusFilter, dateFilter, hasMounted]);

  const previewResult = useMemo(() => {
    if (!hasMounted) {
      return null;
    }
    const parsedProbe = new Date(`${date}T${startTime}:00`);
    const tzOffset = Number.isNaN(parsedProbe.getTime())
      ? 0
      : parsedProbe.getTimezoneOffset();
    return generateSlotWindows({
      date,
      startTime,
      endTime,
      mode,
      intervalMinutes: mode === "interval" ? intervalMinutes : undefined,
      timezoneOffsetMinutes: tzOffset,
    });
  }, [hasMounted, date, startTime, endTime, mode, intervalMinutes]);

  function handleCreateSlots(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);

    if (!doctorId) {
      setFeedback({
        type: "error",
        message: "Select an active doctor before creating slots.",
      });
      return;
    }

    const probeDate = new Date(`${date}T${startTime}:00`);
    const timezoneOffsetMinutes = Number.isNaN(probeDate.getTime())
      ? 0
      : probeDate.getTimezoneOffset();

    startCreating(async () => {
      try {
        const result = await createDoctorSlotsAction({
          doctorId,
          date,
          startTime,
          endTime,
          mode,
          intervalMinutes: mode === "interval" ? intervalMinutes : undefined,
          timezoneOffsetMinutes,
          notes: notes.trim() || null,
        });

        if (!result.ok) {
          setFeedback({ type: "error", message: result.error });
          return;
        }

        const created = result.data;
        const selectedDoctor = doctorMap.get(doctorId);
        setSlots((prev) => [...prev, ...created]);
        setNotes("");
        setFeedback({
          type: "success",
          message: `Created ${created.length} ${
            created.length === 1 ? "slot" : "slots"
          } for ${selectedDoctor?.full_name ?? "selected doctor"}.`,
        });
        router.refresh();
      } catch {
        setFeedback({
          type: "error",
          message: "Unable to create slots right now. Please try again.",
        });
      }
    });
  }

  async function handleToggleBlock(slot: Slot) {
    setFeedback(null);
    setBusySlotIds((prev) => {
      const next = new Set(prev);
      next.add(slot.id);
      return next;
    });

    try {
      const result = await toggleSlotBlockAction({ slotId: slot.id });
      if (!result.ok) {
        setFeedback({ type: "error", message: result.error });
        return;
      }

      const updated = result.data;
      setSlots((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      setFeedback({
        type: "success",
        message: `Slot ${formatSlotDate(updated.starts_at, hasMounted)} ${formatSlotTime(updated.starts_at, hasMounted)} marked as ${updated.status}.`,
      });
      router.refresh();
    } catch {
      setFeedback({
        type: "error",
        message: "Unable to update slot status right now.",
      });
    } finally {
      setBusySlotIds((prev) => {
        const next = new Set(prev);
        next.delete(slot.id);
        return next;
      });
    }
  }

  async function handleDeleteSlot(slot: Slot) {
    setFeedback(null);
    setBusySlotIds((prev) => {
      const next = new Set(prev);
      next.add(slot.id);
      return next;
    });

    try {
      const result = await deleteSlotAction({ slotId: slot.id });
      if (!result.ok) {
        setFeedback({ type: "error", message: result.error });
        return;
      }

      setSlots((prev) => prev.filter((item) => item.id !== slot.id));
      setFeedback({
        type: "success",
        message: `Deleted unbooked slot on ${formatSlotDate(slot.starts_at, hasMounted)} at ${formatSlotTime(slot.starts_at, hasMounted)}.`,
      });
      router.refresh();
    } catch {
      setFeedback({
        type: "error",
        message: "Unable to delete slot right now.",
      });
    } finally {
      setBusySlotIds((prev) => {
        const next = new Set(prev);
        next.delete(slot.id);
        return next;
      });
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
              AD-5 Multi-Doctor Scheduling
            </p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
              Doctor Slot Management
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
              Generate single consultation slots or contiguous interval schedules
              for active doctors, and block, unblock, or delete unbooked slots.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {SLOT_STATUSES.map((status) => (
              <span
                key={status}
                className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${SLOT_STATUS_CLASSES[status]}`}
              >
                {SLOT_STATUS_LABELS[status]}: {statusCounts[status]}
              </span>
            ))}
          </div>
        </div>

        {activeDoctors.length === 0 ? (
          <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">No active doctors found</p>
            <p className="mt-1">
              Promote an account to the Doctor role before generating
              consultation slots.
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
            onSubmit={handleCreateSlots}
            className="mt-5 space-y-4 border-t border-slate-100 pt-5"
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2 lg:col-span-1">
                <label
                  htmlFor="slot-doctor"
                  className="block text-xs font-medium text-slate-700"
                >
                  Doctor
                </label>
                <select
                  id="slot-doctor"
                  value={doctorId}
                  disabled={isCreating}
                  onChange={(event) => setDoctorId(event.target.value)}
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
                  htmlFor="slot-date"
                  className="block text-xs font-medium text-slate-700"
                >
                  Date
                </label>
                <input
                  id="slot-date"
                  type="date"
                  required
                  value={date}
                  disabled={isCreating}
                  onChange={(event) => setDate(event.target.value)}
                  className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:bg-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="slot-start-time"
                  className="block text-xs font-medium text-slate-700"
                >
                  Start time
                </label>
                <input
                  id="slot-start-time"
                  type="time"
                  required
                  value={startTime}
                  disabled={isCreating}
                  onChange={(event) => setStartTime(event.target.value)}
                  className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:bg-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="slot-end-time"
                  className="block text-xs font-medium text-slate-700"
                >
                  End time
                </label>
                <input
                  id="slot-end-time"
                  type="time"
                  required
                  value={endTime}
                  disabled={isCreating}
                  onChange={(event) => setEndTime(event.target.value)}
                  className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:bg-slate-100"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  htmlFor="slot-mode"
                  className="block text-xs font-medium text-slate-700"
                >
                  Generation mode
                </label>
                <select
                  id="slot-mode"
                  value={mode}
                  disabled={isCreating}
                  onChange={(event) => setMode(event.target.value as SlotMode)}
                  className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:bg-slate-100"
                >
                  <option value="interval">Interval schedule</option>
                  <option value="single">Single slot</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="slot-interval"
                  className="block text-xs font-medium text-slate-700"
                >
                  Slot duration
                </label>
                <select
                  id="slot-interval"
                  value={intervalMinutes}
                  disabled={mode === "single" || isCreating}
                  onChange={(event) =>
                    setIntervalMinutes(
                      Number(event.target.value) as SlotIntervalMinutes,
                    )
                  }
                  className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:cursor-not-allowed disabled:bg-slate-100"
                >
                  {SLOT_INTERVAL_OPTIONS.map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {minutes} minutes
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="slot-notes"
                  className="block text-xs font-medium text-slate-700"
                >
                  Notes (optional)
                </label>
                <input
                  id="slot-notes"
                  type="text"
                  maxLength={240}
                  value={notes}
                  disabled={isCreating}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="e.g. Morning OPD consultation"
                  className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:bg-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="text-xs text-slate-600">
                {previewResult ? (
                  previewResult.ok ? (
                    <span className="font-medium text-teal-800">
                      Preview: {previewResult.data.length}{" "}
                      {previewResult.data.length === 1 ? "slot" : "slots"} will
                      be created
                      {mode === "interval"
                        ? ` (${intervalMinutes} min each)`
                        : ""}
                      .
                    </span>
                  ) : (
                    <span className="font-medium text-amber-800">
                      {previewResult.error}
                    </span>
                  )
                ) : (
                  <span>Configure doctor, date, and time window.</span>
                )}
              </div>

              <button
                type="submit"
                disabled={isCreating}
                className="inline-flex w-full items-center justify-center rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
              >
                {isCreating ? "Creating slots..." : "Create slots"}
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
          role="status"
          aria-live="polite"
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
              Doctor Schedule
            </h2>
            <p className="text-xs text-slate-500">
              Showing {filteredSlots.length} of {slots.length} total slots
            </p>
          </div>

          <div className="grid w-full gap-3 sm:w-auto sm:grid-cols-3">
            <div>
              <label
                htmlFor="filter-doctor"
                className="block text-xs font-medium text-slate-700"
              >
                Doctor
              </label>
              <select
                id="filter-doctor"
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
                htmlFor="filter-status"
                className="block text-xs font-medium text-slate-700"
              >
                Status
              </label>
              <select
                id="filter-status"
                value={statusFilter}
                onChange={(event) =>
                  setStatusFilter(event.target.value as "all" | SlotStatus)
                }
                className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              >
                <option value="all">All statuses</option>
                {SLOT_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {SLOT_STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="filter-date"
                className="block text-xs font-medium text-slate-700"
              >
                Date
              </label>
              <div className="mt-1 flex items-center gap-1.5">
                <input
                  id="filter-date"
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

        {filteredSlots.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm font-medium text-slate-900">
              No slots match the selected filters
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Create new consultation slots above or reset your schedule filters.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile card layout (prevents horizontal overflow at 375px) */}
            <div className="mt-4 space-y-3 md:hidden">
              {filteredSlots.map((slot) => {
                const doctor = doctorMap.get(slot.doctor_id);
                const duration = formatDurationMinutes(
                  slot.starts_at,
                  slot.ends_at,
                );
                const isBooked = slot.status === "booked";
                const isRowBusy = busySlotIds.has(slot.id);

                return (
                  <article
                    key={slot.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p
                          suppressHydrationWarning
                          className="text-sm font-semibold text-slate-900"
                        >
                          {formatSlotDate(slot.starts_at, hasMounted)}
                        </p>
                        <p
                          suppressHydrationWarning
                          className="text-xs text-slate-600"
                        >
                          {formatSlotTime(slot.starts_at, hasMounted)} –{" "}
                          {formatSlotTime(slot.ends_at, hasMounted)} ({duration}{" "}
                          min)
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${SLOT_STATUS_CLASSES[slot.status]}`}
                      >
                        {SLOT_STATUS_LABELS[slot.status]}
                      </span>
                    </div>

                    <div className="mt-2.5 text-xs text-slate-700">
                      <p className="font-medium text-slate-900">
                        {doctor?.full_name ?? "Doctor"}
                      </p>
                      {doctor?.specialty ? (
                        <p className="text-slate-500">{doctor.specialty}</p>
                      ) : null}
                      {slot.notes ? (
                        <p className="mt-1 break-words text-slate-600">
                          {slot.notes}
                        </p>
                      ) : null}
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2">
                      {isBooked ? (
                        <span className="text-xs font-medium text-indigo-700">
                          Locked by active booking
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={isRowBusy}
                            onClick={() => handleToggleBlock(slot)}
                            className="inline-flex flex-1 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {isRowBusy
                              ? "Updating..."
                              : slot.status === "available"
                                ? "Block"
                                : "Unblock"}
                          </button>
                          <button
                            type="button"
                            disabled={isRowBusy}
                            onClick={() => handleDeleteSlot(slot)}
                            className="inline-flex flex-1 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            Delete
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Desktop table layout */}
            <div className="mt-4 hidden overflow-x-auto md:block">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead>
                  <tr className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <th className="py-3 pr-4">Date &amp; Window</th>
                    <th className="py-3 pr-4">Doctor</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 pr-4">Notes</th>
                    <th className="py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSlots.map((slot) => {
                    const doctor = doctorMap.get(slot.doctor_id);
                    const duration = formatDurationMinutes(
                      slot.starts_at,
                      slot.ends_at,
                    );
                    const isBooked = slot.status === "booked";
                    const isRowBusy = busySlotIds.has(slot.id);

                    return (
                      <tr key={slot.id} className="align-middle">
                        <td className="py-3.5 pr-4">
                          <p
                            suppressHydrationWarning
                            className="font-medium text-slate-900"
                          >
                            {formatSlotDate(slot.starts_at, hasMounted)}
                          </p>
                          <p
                            suppressHydrationWarning
                            className="text-xs text-slate-600"
                          >
                            {formatSlotTime(slot.starts_at, hasMounted)} –{" "}
                            {formatSlotTime(slot.ends_at, hasMounted)} (
                            {duration} min)
                          </p>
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
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${SLOT_STATUS_CLASSES[slot.status]}`}
                          >
                            {SLOT_STATUS_LABELS[slot.status]}
                          </span>
                        </td>

                        <td className="max-w-xs py-3.5 pr-4 text-xs text-slate-600">
                          {slot.notes ? (
                            <span className="break-words">{slot.notes}</span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        <td className="py-3.5 text-right">
                          {isBooked ? (
                            <span className="text-xs font-medium text-indigo-700">
                              Booked (locked)
                            </span>
                          ) : (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={isRowBusy}
                                onClick={() => handleToggleBlock(slot)}
                                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {isRowBusy
                                  ? "Updating..."
                                  : slot.status === "available"
                                    ? "Block"
                                    : "Unblock"}
                              </button>
                              <button
                                type="button"
                                disabled={isRowBusy}
                                onClick={() => handleDeleteSlot(slot)}
                                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                Delete
                              </button>
                            </div>
                          )}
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
