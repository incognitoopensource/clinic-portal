import "server-only";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  type Profile,
  profileSchema,
  ROLE_HOME_PATHS,
  type UserRole,
} from "@/lib/types/domain";

export type SessionAuthState =
  | { status: "unauthenticated" }
  | { status: "inactive_or_missing"; userId: string }
  | { status: "active"; profile: Profile };

const PROFILE_SELECT_COLUMNS =
  "id, email, full_name, role, status, specialty, phone, created_at, updated_at";

/**
 * Resolves the authenticated user and validates their active clinic profile
 * directly from PostgreSQL `profiles` (AD-2). Never trusts `user_metadata.role`.
 */
export async function getSessionAuthState(): Promise<SessionAuthState> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { status: "unauthenticated" };
    }

    const { data: profileRow, error: profileError } = await supabase
      .from("profiles")
      .select(PROFILE_SELECT_COLUMNS)
      .eq("id", user.id)
      .maybeSingle();

    if (profileError || !profileRow) {
      return { status: "inactive_or_missing", userId: user.id };
    }

    const parsed = profileSchema.safeParse(profileRow);
    if (!parsed.success || parsed.data.status !== "active") {
      return { status: "inactive_or_missing", userId: user.id };
    }

    return { status: "active", profile: parsed.data };
  } catch {
    return { status: "unauthenticated" };
  }
}

/**
 * Returns the active validated `Profile` for the current session, or `null`
 * if unauthenticated, missing a profile, or inactive.
 */
export async function getSessionProfile(): Promise<Profile | null> {
  const state = await getSessionAuthState();
  return state.status === "active" ? state.profile : null;
}

/**
 * Resolves the home portal path for an active signed-in user, or `null`
 * when no active clinic profile is present.
 */
export async function resolvePortalRedirect(): Promise<string | null> {
  const profile = await getSessionProfile();
  return profile ? ROLE_HOME_PATHS[profile.role] : null;
}

/**
 * Server-side role guard for portal layouts, pages, and Server Actions (AD-2).
 * Redirects unauthenticated visitors to `/login` and cross-role users to
 * their own `ROLE_HOME_PATHS[profile.role]` portal.
 */
export async function requireRole(
  allowedRoles: readonly UserRole[],
): Promise<Profile> {
  const state = await getSessionAuthState();

  if (state.status === "unauthenticated") {
    redirect("/login");
  }

  if (state.status === "inactive_or_missing") {
    redirect("/login?error=inactive");
  }

  if (!allowedRoles.includes(state.profile.role)) {
    redirect(ROLE_HOME_PATHS[state.profile.role]);
  }

  return state.profile;
}
