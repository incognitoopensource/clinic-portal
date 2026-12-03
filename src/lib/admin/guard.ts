import { revalidatePath } from "next/cache";
import { getSessionProfile } from "@/lib/auth/session";
import type { Profile } from "@/lib/types/domain";

/**
 * Shared admin Server Action helpers. Kept outside a `"use server"` module so
 * action modules can import plain functions instead of re-exported actions.
 */
export const ADMIN_AUTH_ERROR =
  "Only active clinic admins can perform this action.";

export type AdminGuardResult =
  | { ok: true; profile: Profile }
  | { ok: false; error: string };

export interface PostgrestLikeError {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
}

/**
 * AD-2: resolves the signed-in profile and requires an active admin. Server
 * Actions call this before touching the database.
 */
export async function requireAdminProfile(): Promise<AdminGuardResult> {
  const profile = await getSessionProfile();
  if (!profile || profile.role !== "admin" || profile.status !== "active") {
    return { ok: false, error: ADMIN_AUTH_ERROR };
  }
  return { ok: true, profile };
}

export function logActionFailure(
  action: string,
  actorId: string,
  error: unknown,
): void {
  console.error(`[admin:${action}] failed`, { actorId, error });
}

export function revalidateAdminPaths(paths: readonly string[]): void {
  for (const target of paths) {
    revalidatePath(target);
  }
}
