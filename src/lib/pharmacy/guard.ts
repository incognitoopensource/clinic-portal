import { getSessionProfile } from "@/lib/auth/session";
import type { Profile } from "@/lib/types/domain";

/**
 * Shared pharmacy Server Action helpers. Kept outside a `"use server"` module
 * so action modules can import plain functions cleanly.
 */
export const PHARMACY_AUTH_ERROR =
  "Only active pharmacy staff can perform this action.";

export type PharmacyGuardResult =
  | { ok: true; profile: Profile }
  | { ok: false; error: string };

export interface PostgrestLikeError {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
}

/**
 * AD-2: resolves the signed-in profile and requires an active pharmacy user.
 * Server Actions call this before touching the database and never trust a
 * role supplied by the request.
 */
export async function requirePharmacyProfile(): Promise<PharmacyGuardResult> {
  const profile = await getSessionProfile();
  if (!profile || profile.role !== "pharmacy" || profile.status !== "active") {
    return { ok: false, error: PHARMACY_AUTH_ERROR };
  }
  return { ok: true, profile };
}

export function logPharmacyActionFailure(
  action: string,
  actorId: string,
  error: unknown,
): void {
  console.error(`[pharmacy:${action}] failed`, { actorId, error });
}
