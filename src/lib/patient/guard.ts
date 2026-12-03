import { getSessionProfile } from "@/lib/auth/session";
import type { Profile } from "@/lib/types/domain";

/**
 * Shared patient Server Action helpers. Kept outside a `"use server"` module
 * so action modules can import plain functions cleanly.
 */
export const PATIENT_AUTH_ERROR =
  "Only active patients can perform this action.";

export type PatientGuardResult =
  | { ok: true; profile: Profile }
  | { ok: false; error: string };

export interface PostgrestLikeError {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
}

/**
 * AD-2: resolves the signed-in profile and requires an active patient.
 * Server Actions call this before touching the database.
 */
export async function requirePatientProfile(): Promise<PatientGuardResult> {
  const profile = await getSessionProfile();
  if (!profile || profile.role !== "patient" || profile.status !== "active") {
    return { ok: false, error: PATIENT_AUTH_ERROR };
  }
  return { ok: true, profile };
}

export function logPatientActionFailure(
  action: string,
  actorId: string,
  error: unknown,
): void {
  console.error(`[patient:${action}] failed`, { actorId, error });
}
