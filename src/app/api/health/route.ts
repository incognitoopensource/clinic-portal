import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { getOptionalPublicEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

const HEALTH_CHECK_TIMEOUT_MS = 5000;

export async function GET() {
  const env = getOptionalPublicEnv();

  if (!env) {
    return NextResponse.json(
      {
        ok: true,
        supabaseConfigured: false,
      },
      { status: 200 },
    );
  }

  try {
    const supabase = createClient(env.url, env.anonKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
      global: {
        fetch: (input, init) =>
          fetch(input, {
            ...init,
            signal: init?.signal ?? AbortSignal.timeout(HEALTH_CHECK_TIMEOUT_MS),
          }),
      },
    });

    const { error } = await supabase
      .from("profiles")
      .select("id", { head: true, count: "exact" });

    if (error) {
      console.error("[health] Supabase query failed:", error.message);
      return NextResponse.json(
        {
          ok: false,
          supabaseConfigured: true,
          dbReachable: false,
          error: "Database health check failed",
        },
        { status: 503 },
      );
    }

    return NextResponse.json(
      {
        ok: true,
        supabaseConfigured: true,
        dbReachable: true,
      },
      { status: 200 },
    );
  } catch (err) {
    console.error(
      "[health] Connectivity check threw:",
      err instanceof Error ? err.message : String(err),
    );

    return NextResponse.json(
      {
        ok: false,
        supabaseConfigured: true,
        dbReachable: false,
        error: "Database health check failed",
      },
      { status: 503 },
    );
  }
}
