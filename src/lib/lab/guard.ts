import { getSessionProfile } from "@/lib/auth/session";
import type { Profile } from "@/lib/types/domain";

/**
 * Shared lab Server Action helpers. Kept outside a `"use server"` module so
 * action modules can import plain functions cleanly.
 */
export const LAB_AUTH_ERROR = "Only active lab staff can perform this action.";

export type LabGuardResult =
  | { ok: true; profile: Profile }
  | { ok: false; error: string };

export interface PostgrestLikeError {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
}

/**
 * AD-2: resolves the signed-in profile and requires an active lab user.
 * Server Actions call this before touching the database and never trust a
 * role supplied by the request.
 */
export async function requireLabProfile(): Promise<LabGuardResult> {
  const profile = await getSessionProfile();
  if (!profile || profile.role !== "lab" || profile.status !== "active") {
    return { ok: false, error: LAB_AUTH_ERROR };
  }
  return { ok: true, profile };
}

export function logLabActionFailure(
  action: string,
  actorId: string,
  error: unknown,
): void {
  console.error(`[lab:${action}] failed`, { actorId, error });
}
