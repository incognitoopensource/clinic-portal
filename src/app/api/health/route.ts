import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { getOptionalPublicEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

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
    });

    const { error } = await supabase
      .from("profiles")
      .select("id", { head: true, count: "exact" });

    if (error) {
      return NextResponse.json(
        {
          ok: false,
          supabaseConfigured: true,
          dbReachable: false,
          error: error.message,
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
    const message =
      err instanceof Error ? err.message : "Unknown database connectivity error";

    return NextResponse.json(
      {
        ok: false,
        supabaseConfigured: true,
        dbReachable: false,
        error: message,
      },
      { status: 503 },
    );
  }
}
