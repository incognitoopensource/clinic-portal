import { getSessionProfile } from "@/lib/auth/session";
import type { Profile } from "@/lib/types/domain";

/**
 * Shared doctor Server Action helpers. Kept outside a `"use server"` module
 * so action modules can import plain functions cleanly.
 */
export const DOCTOR_AUTH_ERROR =
  "Only active doctors can perform this action.";

export type DoctorGuardResult =
  | { ok: true; profile: Profile }
  | { ok: false; error: string };

export interface PostgrestLikeError {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
}

/**
 * AD-2 & AD-5: resolves the signed-in profile and requires an active doctor.
 * Server Actions call this before touching the database.
 */
export async function requireDoctorProfile(): Promise<DoctorGuardResult> {
  const profile = await getSessionProfile();
  if (!profile || profile.role !== "doctor" || profile.status !== "active") {
    return { ok: false, error: DOCTOR_AUTH_ERROR };
  }
  return { ok: true, profile };
}

export function logDoctorActionFailure(
  action: string,
  actorId: string,
  error: unknown,
): void {
  console.error(`[doctor:${action}] failed`, { actorId, error });
}
