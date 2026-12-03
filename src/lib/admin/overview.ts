import { createClient } from "@/lib/supabase/server";

export interface OverviewMetrics {
  totalProfiles: number;
  activeDoctors: number;
  activeStaff: number;
  totalPatients: number;
  availableSlots: number;
  bookedSlots: number;
  blockedSlots: number;
}

export interface OverviewResult extends OverviewMetrics {
  loadError: string | null;
}

export const METRICS_LOAD_ERROR =
  "Unable to load live clinic metrics right now. You can still open Staff Roles or Doctor Slots directly.";

const ZERO_METRICS: OverviewMetrics = {
  totalProfiles: 0,
  activeDoctors: 0,
  activeStaff: 0,
  totalPatients: 0,
  availableSlots: 0,
  bookedSlots: 0,
  blockedSlots: 0,
};

/**
 * Head-only `count` queries keep every metric exact regardless of the
 * PostgREST row cap, and the slot buckets only count bookable capacity
 * (`starts_at` still in the future) instead of the whole history.
 */
export async function fetchOverviewMetrics(
  now: Date = new Date(),
): Promise<OverviewResult> {
  try {
    const supabase = await createClient();
    const nowIso = now.toISOString();

    const countOf = (table: "profiles" | "slots") =>
      supabase.from(table).select("id", { count: "exact", head: true });

    const results = await Promise.all([
      countOf("profiles"),
      countOf("profiles").eq("role", "doctor").eq("status", "active"),
      countOf("profiles").neq("role", "patient").eq("status", "active"),
      countOf("profiles").eq("role", "patient"),
      countOf("slots").eq("status", "available").gt("starts_at", nowIso),
      countOf("slots").eq("status", "booked"),
      countOf("slots").eq("status", "blocked"),
    ]);

    if (results.some((result) => result.error)) {
      return { ...ZERO_METRICS, loadError: METRICS_LOAD_ERROR };
    }

    const [
      totalProfiles,
      activeDoctors,
      activeStaff,
      totalPatients,
      availableSlots,
      bookedSlots,
      blockedSlots,
    ] = results.map((result) => result.count ?? 0);

    return {
      totalProfiles: totalProfiles ?? 0,
      activeDoctors: activeDoctors ?? 0,
      activeStaff: activeStaff ?? 0,
      totalPatients: totalPatients ?? 0,
      availableSlots: availableSlots ?? 0,
      bookedSlots: bookedSlots ?? 0,
      blockedSlots: blockedSlots ?? 0,
      loadError: null,
    };
  } catch {
    return { ...ZERO_METRICS, loadError: METRICS_LOAD_ERROR };
  }
}
