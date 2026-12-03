/**
 * Shared slot/appointment display helpers.
 *
 * Server rendering uses UTC so the HTML is deterministic; once hydrated the
 * components re-render with `useLocal = true` in the viewer's own time zone.
 */

export function getLocalDateKey(isoString: string, useLocal: boolean): string {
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

export function formatSlotDate(isoString: string, useLocal: boolean): string {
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

export function formatSlotTime(isoString: string, useLocal: boolean): string {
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

export function formatDurationMinutes(startIso: string, endIso: string): number {
  const diffMs = Date.parse(endIso) - Date.parse(startIso);
  if (Number.isNaN(diffMs) || diffMs <= 0) {
    return 0;
  }
  return Math.round(diffMs / 60_000);
}

// Default to the viewer's own tomorrow. Deriving it on the server produced a
// UTC date that the local-time form then read as a local calendar date.
export function getLocalTomorrowDateString(): string {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const year = tomorrow.getFullYear();
  const month = String(tomorrow.getMonth() + 1).padStart(2, "0");
  const day = String(tomorrow.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
