import "server-only";
import { z } from "zod";
import { publicSupabaseEnvSchema } from "@/lib/env";

const PLACEHOLDER_SERVICE_KEY = "your-supabase-service-role-key";

export const serviceRoleEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL:
    publicSupabaseEnvSchema.shape.NEXT_PUBLIC_SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: z
    .string()
    .trim()
    .min(1, "SUPABASE_SERVICE_ROLE_KEY is required")
    .refine((val) => val !== PLACEHOLDER_SERVICE_KEY, {
      message:
        "SUPABASE_SERVICE_ROLE_KEY is still set to the example placeholder",
    }),
});

export interface ServiceRoleSupabaseEnv {
  url: string;
  serviceRoleKey: string;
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
