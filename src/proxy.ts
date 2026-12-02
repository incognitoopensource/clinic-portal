import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest, type ProxyConfig } from "next/server";
import { getOptionalPublicEnv } from "@/lib/env";
import { ROLE_HOME_PATHS } from "@/lib/types/domain";

const PROTECTED_PORTAL_PREFIXES = Object.values(ROLE_HOME_PATHS);

export function isProtectedPortalPath(pathname: string): boolean {
  return PROTECTED_PORTAL_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Next.js 16 proxy refreshing Supabase SSR session cookies and blocking
 * unauthenticated access to `/patient`, `/admin`, `/doctor`, `/pharmacy`, and `/lab`.
 * Role and `status = 'active'` verification runs in `requireRole()` (AD-2).
 */
export async function proxy(request: NextRequest) {
  const env = getOptionalPublicEnv();
  if (!env) {
    if (isProtectedPortalPath(request.nextUrl.pathname)) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      loginUrl.search = "";
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(env.url, env.anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        const prevCookies = response.cookies.getAll();
        const prevHeaders = new Headers(response.headers);

        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });

        for (const cookie of prevCookies) {
          response.cookies.set(cookie);
        }
        for (const [key, value] of prevHeaders.entries()) {
          if (key.toLowerCase() !== "set-cookie") {
            response.headers.set(key, value);
          }
        }

        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        if (headers) {
          for (const [key, value] of Object.entries(headers)) {
            response.headers.set(key, value);
          }
        }
      },
    },
  });

  let user = null;
  try {
    const { data } = await supabase.auth.getUser();
    user = data.user ?? null;
  } catch {
    user = null;
  }

  if (!user && isProtectedPortalPath(request.nextUrl.pathname)) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = "";

    const redirectResponse = NextResponse.redirect(loginUrl);
    for (const cookie of response.cookies.getAll()) {
      redirectResponse.cookies.set(cookie);
    }
    for (const key of ["cache-control", "pragma", "expires"] as const) {
      const value = response.headers.get(key);
      if (value) {
        redirectResponse.headers.set(key, value);
      }
    }
    return redirectResponse;
  }

  return response;
}

export const config: ProxyConfig = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
