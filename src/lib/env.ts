import { z } from "zod";

const PLACEHOLDER_URL = "https://your-project-ref.supabase.co";
const PLACEHOLDER_ANON_KEY = "your-supabase-anon-or-publishable-key";
const PLACEHOLDER_SERVICE_KEY = "your-supabase-service-role-key";

export const publicSupabaseEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z
    .string()
    .trim()
    .url("NEXT_PUBLIC_SUPABASE_URL must be a valid URL")
    .refine((val) => val !== PLACEHOLDER_URL, {
      message: "NEXT_PUBLIC_SUPABASE_URL is still set to the example placeholder",
    }),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z
    .string()
    .trim()
    .min(1, "NEXT_PUBLIC_SUPABASE_ANON_KEY is required")
    .refine((val) => val !== PLACEHOLDER_ANON_KEY, {
      message:
        "NEXT_PUBLIC_SUPABASE_ANON_KEY is still set to the example placeholder",
    }),
});

export const serviceRoleEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: publicSupabaseEnvSchema.shape.NEXT_PUBLIC_SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: z
    .string()
    .trim()
    .min(1, "SUPABASE_SERVICE_ROLE_KEY is required")
    .refine((val) => val !== PLACEHOLDER_SERVICE_KEY, {
      message:
        "SUPABASE_SERVICE_ROLE_KEY is still set to the example placeholder",
    }),
});

export interface PublicSupabaseEnv {
  url: string;
  anonKey: string;
}

export interface ServiceRoleSupabaseEnv {
  url: string;
  serviceRoleKey: string;
}

/**
 * Returns public Supabase credentials if configured and valid, or `null` when
 * missing (for example, in unconfigured `/api/health` checks or offline tests).
 */
export function getOptionalPublicEnv(): PublicSupabaseEnv | null {
  const parsed = publicSupabaseEnvSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    NEXT_PUBLIC_SUPABASE_ANON_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  });

  if (!parsed.success) {
    return null;
  }

  return {
    url: parsed.data.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: parsed.data.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  };
}

/**
 * Returns validated public Supabase credentials or throws a descriptive error.
 */
export function getPublicEnv(): PublicSupabaseEnv {
  const parsed = publicSupabaseEnvSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    NEXT_PUBLIC_SUPABASE_ANON_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  });

  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => i.message).join("; ");
    throw new Error(`Missing or invalid public Supabase env: ${details}`);
  }

  return {
    url: parsed.data.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: parsed.data.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  };
}

/**
 * Returns server-only Supabase service-role credentials.
 * Throws if invoked in a browser context or if env vars are missing/invalid.
 */
export function getServiceRoleEnv(): ServiceRoleSupabaseEnv {
  if (typeof window !== "undefined") {
    throw new Error(
      "getServiceRoleEnv() must never be called in a browser environment.",
    );
  }

  const parsed = serviceRoleEnvSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  });

  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => i.message).join("; ");
    throw new Error(`Missing or invalid server Supabase env: ${details}`);
  }

  return {
    url: parsed.data.NEXT_PUBLIC_SUPABASE_URL,
    serviceRoleKey: parsed.data.SUPABASE_SERVICE_ROLE_KEY,
  };
}
