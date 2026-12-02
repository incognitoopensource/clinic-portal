import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getServiceRoleEnv } from "@/lib/env.server";

if (typeof window !== "undefined") {
  throw new Error(
    "src/lib/supabase/admin.ts is server-only and cannot be imported in a browser environment.",
  );
}

/**
 * Creates a privileged Supabase client authenticated with `SUPABASE_SERVICE_ROLE_KEY`.
 * Use strictly in server-only scripts or admin-verified server actions.
 */
export function createAdminClient() {
  if (typeof window !== "undefined") {
    throw new Error(
      "createAdminClient() cannot be invoked in a browser environment.",
    );
  }

  const { url, serviceRoleKey } = getServiceRoleEnv();

  return createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
