"use server";

import { redirect } from "next/navigation";
import { signInSchema, signUpSchema } from "@/lib/auth/schemas";
import { createClient } from "@/lib/supabase/server";
import {
  type ActionResult,
  profileSchema,
  ROLE_HOME_PATHS,
} from "@/lib/types/domain";

export interface SignUpResult {
  requiresEmailConfirmation: boolean;
  email: string;
}

const PROFILE_SELECT_COLUMNS =
  "id, email, full_name, role, status, specialty, phone, created_at, updated_at";

function formatSignUpError(message: string): string {
  const normalized = message.toLowerCase();
  if (
    normalized.includes("already registered") ||
    normalized.includes("already exists")
  ) {
    return "An account with this email already exists. Please sign in instead.";
  }
  if (normalized.includes("password")) {
    return "Password does not meet security requirements. Use at least 8 characters.";
  }
  if (normalized.includes("rate limit")) {
    return "Too many signup attempts. Please wait a moment and try again.";
  }
  return "Unable to create your account. Please verify your details and try again.";
}

function formatSignInError(message?: string): string {
  const normalized = (message ?? "").toLowerCase();
  if (normalized.includes("email not confirmed")) {
    return "Please confirm your email address before signing in.";
  }
  if (normalized.includes("rate limit")) {
    return "Too many login attempts. Please wait a moment and try again.";
  }
  return "Invalid email or password.";
}

/**
 * Registers a new patient account (AD-1).
 * Never accepts or passes a `role` field; `handle_new_user()` sets `role = 'patient'`.
 */
export async function signUpAction(
  formData: FormData,
): Promise<ActionResult<SignUpResult>> {
  const parsed = signUpSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Please check your signup details.",
    };
  }

  let redirectPath: string | null = null;

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: {
        data: {
          full_name: parsed.data.fullName,
        },
      },
    });

    if (error) {
      return { ok: false, error: formatSignUpError(error.message) };
    }

    if (!data.user) {
      return {
        ok: false,
        error: "Unable to create your account right now. Please try again.",
      };
    }

    // Supabase returns empty identities when email confirmation is enabled and the address is already registered.
    if (
      Array.isArray(data.user.identities) &&
      data.user.identities.length === 0
    ) {
      return {
        ok: false,
        error: "An account with this email already exists. Please sign in instead.",
      };
    }

    if (data.session) {
      const { data: profileRow, error: profileError } = await supabase
        .from("profiles")
        .select(PROFILE_SELECT_COLUMNS)
        .eq("id", data.user.id)
        .maybeSingle();

      const parsedProfile = profileSchema.safeParse(profileRow);
      if (profileError || !parsedProfile.success) {
        await supabase.auth.signOut();
        return {
          ok: false,
          error:
            "Unable to load your clinic profile. Please contact clinic administration.",
        };
      }

      if (parsedProfile.data.status !== "active") {
        await supabase.auth.signOut();
        return {
          ok: false,
          error: "Your account is inactive. Please contact clinic administration.",
        };
      }

      redirectPath = ROLE_HOME_PATHS[parsedProfile.data.role];
    }
  } catch {
    return {
      ok: false,
      error: "Authentication service is temporarily unavailable. Please try again.",
    };
  }

  if (redirectPath) {
    redirect(redirectPath);
  }

  return {
    ok: true,
    data: {
      requiresEmailConfirmation: true,
      email: parsed.data.email,
    },
  };
}

/**
 * Signs in with email + password and redirects to the active profile's role portal.
 */
export async function signInAction(
  formData: FormData,
): Promise<ActionResult<never>> {
  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Please enter valid credentials.",
    };
  }

  let redirectPath: string;

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: parsed.data.email,
      password: parsed.data.password,
    });

    if (error || !data.user) {
      return {
        ok: false,
        error: formatSignInError(error?.message),
      };
    }

    const { data: profileRow, error: profileError } = await supabase
      .from("profiles")
      .select(PROFILE_SELECT_COLUMNS)
      .eq("id", data.user.id)
      .maybeSingle();

    const parsedProfile = profileSchema.safeParse(profileRow);
    if (profileError || !parsedProfile.success) {
      await supabase.auth.signOut();
      return {
        ok: false,
        error:
          "Unable to load your clinic profile. Please contact clinic administration.",
      };
    }

    if (parsedProfile.data.status !== "active") {
      await supabase.auth.signOut();
      return {
        ok: false,
        error: "Your account is inactive. Please contact clinic administration.",
      };
    }

    redirectPath = ROLE_HOME_PATHS[parsedProfile.data.role];
  } catch {
    return {
      ok: false,
      error: "Authentication service is temporarily unavailable. Please try again.",
    };
  }

  redirect(redirectPath);
}

/**
 * Clears the Supabase SSR session cookies and redirects back to `/login`.
 */
export async function signOutAction(): Promise<void> {
  try {
    const supabase = await createClient();
    await supabase.auth.signOut();
  } catch {
    // Redirect even if session cleanup failed so the user exits the portal cleanly.
  }
  redirect("/login");
}
