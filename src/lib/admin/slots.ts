import type { ActionResult } from "@/lib/types/domain";
import {
  SLOT_INTERVAL_OPTIONS,
  type SlotIntervalMinutes,
  type SlotMode,
} from "@/lib/admin/schemas";

export interface SlotWindow {
  startsAt: string;
  endsAt: string;
}

export interface GenerateSlotWindowsInput {
  date: string;
  startTime: string;
  endTime: string;
  mode: SlotMode;
  intervalMinutes?: SlotIntervalMinutes;
  timezoneOffsetMinutes?: number;
  now?: Date;
}

export interface ExistingSlotRange {
  id?: string;
  starts_at: string;
  ends_at: string;
}

const MAX_SLOTS_PER_BATCH = 96;

function parseDateParts(
  date: string,
): { year: number; month: number; day: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return null;
  }
  const [yearStr, monthStr, dayStr] = date.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function parseTimeParts(
  time: string,
): { hour: number; minute: number } | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return null;
  }
  const [hourStr, minuteStr] = time.split(":");
  return {
    hour: Number(hourStr),
    minute: Number(minuteStr),
  };
}

/**
 * Converts local wall-clock date + time inputs and the client's
 * `timezoneOffsetMinutes` (`Date.getTimezoneOffset()`) into contiguous
 * non-overlapping UTC ISO intervals.
 */
export function generateSlotWindows(
  input: GenerateSlotWindowsInput,
): ActionResult<SlotWindow[]> {
  const dateParts = parseDateParts(input.date);
  if (!dateParts) {
    return { ok: false, error: "Enter a valid calendar date (YYYY-MM-DD)." };
  }

  const startParts = parseTimeParts(input.startTime);
  const endParts = parseTimeParts(input.endTime);
  if (!startParts || !endParts) {
    return {
      ok: false,
      error: "Enter valid start and end times in HH:MM format.",
    };
  }

  const timezoneOffsetMinutes = input.timezoneOffsetMinutes ?? 0;
  if (
    !Number.isInteger(timezoneOffsetMinutes) ||
    timezoneOffsetMinutes < -840 ||
    timezoneOffsetMinutes > 840
  ) {
    return { ok: false, error: "Timezone offset is out of range." };
  }

  const offsetMs = timezoneOffsetMinutes * 60_000;
  const startUtcMs =
    Date.UTC(
      dateParts.year,
      dateParts.month - 1,
      dateParts.day,
      startParts.hour,
      startParts.minute,
      0,
      0,
    ) + offsetMs;
  const endUtcMs =
    Date.UTC(
      dateParts.year,
      dateParts.month - 1,
      dateParts.day,
      endParts.hour,
      endParts.minute,
      0,
      0,
    ) + offsetMs;

  if (endUtcMs <= startUtcMs) {
    return { ok: false, error: "End time must be after start time." };
  }

  const referenceNowMs = (input.now ?? new Date()).getTime();
  if (startUtcMs <= referenceNowMs) {
    return {
      ok: false,
      error: "Slot start time must be in the future.",
    };
  }

  if (input.mode === "single") {
    return {
      ok: true,
      data: [
        {
          startsAt: new Date(startUtcMs).toISOString(),
          endsAt: new Date(endUtcMs).toISOString(),
        },
      ],
    };
  }

  const intervalMinutes = input.intervalMinutes;
  if (
    intervalMinutes === undefined ||
    !(SLOT_INTERVAL_OPTIONS as readonly number[]).includes(intervalMinutes)
  ) {
    return {
      ok: false,
      error: "Select a valid slot interval (15, 20, 30, 45, or 60 minutes).",
    };
  }

  const totalMinutes = Math.round((endUtcMs - startUtcMs) / 60_000);
  if (totalMinutes < intervalMinutes) {
    return {
      ok: false,
      error: "Time range is shorter than the selected slot interval.",
    };
  }

  if (totalMinutes % intervalMinutes !== 0) {
    return {
      ok: false,
      error:
        "Time range must be evenly divisible by the selected slot interval.",
    };
  }

  const slotCount = totalMinutes / intervalMinutes;
  if (slotCount > MAX_SLOTS_PER_BATCH) {
    return {
      ok: false,
      error: `Cannot create more than ${MAX_SLOTS_PER_BATCH} slots in one batch.`,
    };
  }

  const windows: SlotWindow[] = [];
  const intervalMs = intervalMinutes * 60_000;
  for (let i = 0; i < slotCount; i += 1) {
    const slotStartMs = startUtcMs + i * intervalMs;
    const slotEndMs = slotStartMs + intervalMs;
    windows.push({
      startsAt: new Date(slotStartMs).toISOString(),
      endsAt: new Date(slotEndMs).toISOString(),
    });
  }

  return { ok: true, data: windows };
}

/**
 * Checks whether two half-open `[start, end)` time intervals overlap.
 * Adjacent intervals (where `aEnd === bStart`) do not overlap.
 */
export function hasTimeRangeOverlap(
  aStartIso: string,
  aEndIso: string,
  bStartIso: string,
  bEndIso: string,
): boolean {
  const aStart = Date.parse(aStartIso);
  const aEnd = Date.parse(aEndIso);
  const bStart = Date.parse(bStartIso);
  const bEnd = Date.parse(bEndIso);

  if (
    Number.isNaN(aStart) ||
    Number.isNaN(aEnd) ||
    Number.isNaN(bStart) ||
    Number.isNaN(bEnd)
  ) {
    return false;
  }

  return aStart < bEnd && aEnd > bStart;
}

/**
 * Finds the first candidate window that overlaps any existing slot range.
 */
export function findOverlappingSlotWindow(
  candidateWindows: readonly SlotWindow[],
  existingSlots: readonly ExistingSlotRange[],
): SlotWindow | null {
  for (const candidate of candidateWindows) {
    for (const existing of existingSlots) {
      if (
        hasTimeRangeOverlap(
          candidate.startsAt,
          candidate.endsAt,
          existing.starts_at,
          existing.ends_at,
        )
      ) {
        return candidate;
      }
    }
  }
  return null;
}
