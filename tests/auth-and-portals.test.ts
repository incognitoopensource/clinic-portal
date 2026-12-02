import { readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { signInSchema, signUpSchema } from "@/lib/auth/schemas";
import {
  ROLE_HOME_PATHS,
  USER_ROLES,
  type Profile,
  type UserRole,
} from "@/lib/types/domain";

const ORIGINAL_ENV = { ...process.env };

class MockRedirectError extends Error {
  constructor(public readonly location: string) {
    super(`NEXT_REDIRECT:${location}`);
  }
}

function makeProfile(role: UserRole, status: "active" | "inactive" = "active"): Profile {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    email: `${role}@clinic.local`,
    full_name: `Test ${role}`,
    role,
    status,
    specialty: role === "doctor" ? "General Medicine" : null,
    phone: null,
    created_at: "2026-12-02T00:00:00Z",
    updated_at: "2026-12-02T00:00:00Z",
  };
}

function createMockSupabaseClient(options: {
  user?: { id: string; email?: string; user_metadata?: Record<string, unknown> } | null;
  userError?: { message: string } | null;
  profile?: Profile | null;
  profileError?: { message: string } | null;
  signUpResponse?: {
    data: {
      user: { id: string; identities?: unknown[] } | null;
      session: { access_token: string } | null;
    };
    error: { message: string } | null;
  };
  signInResponse?: {
    data: { user: { id: string } | null; session: { access_token: string } | null };
    error: { message: string } | null;
  };
}) {
  const maybeSingle = vi.fn().mockResolvedValue({
    data: options.profile ?? null,
    error: options.profileError ?? null,
  });
  const eq = vi.fn().mockReturnValue({ maybeSingle });
  const select = vi.fn().mockReturnValue({ eq });
  const from = vi.fn().mockReturnValue({ select });

  const getUser = vi.fn().mockResolvedValue({
    data: { user: options.user ?? null },
    error: options.userError ?? null,
  });
  const signUp = vi.fn().mockResolvedValue(
    options.signUpResponse ?? {
      data: { user: null, session: null },
      error: null,
    },
  );
  const signInWithPassword = vi.fn().mockResolvedValue(
    options.signInResponse ?? {
      data: { user: null, session: null },
      error: null,
    },
  );
  const signOut = vi.fn().mockResolvedValue({ error: null });

  return {
    from,
    auth: {
      getUser,
      signUp,
      signInWithPassword,
      signOut,
    },
    _spies: { from, select, eq, maybeSingle, getUser, signUp, signInWithPassword, signOut },
  };
}

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.resetModules();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("auth Zod schemas", () => {
  it("parses valid signup input, trims/lowercases, and strips tampered role", () => {
    const parsed = signUpSchema.safeParse({
      fullName: "  Rohan Sharma  ",
      email: "  Rohan@Clinic.Local ",
      password: "ClinicPass123!",
      role: "admin",
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({
        fullName: "Rohan Sharma",
        email: "rohan@clinic.local",
        password: "ClinicPass123!",
      });
      expect("role" in parsed.data).toBe(false);
    }
  });

  it("rejects invalid signup and signin inputs", () => {
    expect(
      signUpSchema.safeParse({
        fullName: "A",
        email: "not-an-email",
        password: "short",
      }).success,
    ).toBe(false);

    expect(
      signInSchema.safeParse({
        email: "invalid",
        password: "",
      }).success,
    ).toBe(false);

    const validSignIn = signInSchema.safeParse({
      email: " Doctor1@Clinic.Local ",
      password: "Password123!",
    });
    expect(validSignIn.success).toBe(true);
    if (validSignIn.success) {
      expect(validSignIn.data.email).toBe("doctor1@clinic.local");
    }
  });
});

describe("session helpers and requireRole()", () => {
  it("redirects unauthenticated visitors to /login and returns null profile", async () => {
    const mockClient = createMockSupabaseClient({ user: null });
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(mockClient),
    }));
    const redirectMock = vi.fn((url: string) => {
      throw new MockRedirectError(url);
    });
    vi.doMock("next/navigation", () => ({ redirect: redirectMock }));

    const { getSessionProfile, resolvePortalRedirect, requireRole } =
      await import("@/lib/auth/session");

    await expect(getSessionProfile()).resolves.toBeNull();
    await expect(resolvePortalRedirect()).resolves.toBeNull();
    await expect(requireRole(["patient"])).rejects.toMatchObject({
      location: "/login",
    });
    expect(redirectMock).toHaveBeenCalledWith("/login");
  });

  it("treats inactive or missing profiles as unauthorized and redirects to /login?error=inactive", async () => {
    const inactiveProfile = makeProfile("patient", "inactive");
    const mockClient = createMockSupabaseClient({
      user: { id: inactiveProfile.id },
      profile: inactiveProfile,
    });
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(mockClient),
    }));
    const redirectMock = vi.fn((url: string) => {
      throw new MockRedirectError(url);
    });
    vi.doMock("next/navigation", () => ({ redirect: redirectMock }));

    const { getSessionProfile, resolvePortalRedirect, requireRole } =
      await import("@/lib/auth/session");

    await expect(getSessionProfile()).resolves.toBeNull();
    await expect(resolvePortalRedirect()).resolves.toBeNull();
    await expect(requireRole(["patient"])).rejects.toMatchObject({
      location: "/login?error=inactive",
    });
  });

  it("authorizes matching roles from profiles.role (ignoring user_metadata.role) and redirects cross-role visits", async () => {
    for (const role of USER_ROLES) {
      vi.resetModules();
      const profile = makeProfile(role, "active");
      const mockClient = createMockSupabaseClient({
        user: {
          id: profile.id,
          user_metadata: { role: role === "admin" ? "patient" : "admin" },
        },
        profile,
      });
      vi.doMock("@/lib/supabase/server", () => ({
        createClient: vi.fn().mockResolvedValue(mockClient),
      }));
      const redirectMock = vi.fn((url: string) => {
        throw new MockRedirectError(url);
      });
      vi.doMock("next/navigation", () => ({ redirect: redirectMock }));

      const { getSessionProfile, resolvePortalRedirect, requireRole } =
        await import("@/lib/auth/session");

      await expect(getSessionProfile()).resolves.toEqual(profile);
      await expect(resolvePortalRedirect()).resolves.toBe(ROLE_HOME_PATHS[role]);
      await expect(requireRole([role])).resolves.toEqual(profile);

      const disallowedRole = role === "admin" ? "patient" : "admin";
      await expect(requireRole([disallowedRole])).rejects.toMatchObject({
        location: ROLE_HOME_PATHS[role],
      });
    }
  });
});

describe("auth server actions", () => {
  it("signUpAction strips tampered role, sends only full_name, and redirects to /patient when session exists", async () => {
    const patientProfile = makeProfile("patient", "active");
    const mockClient = createMockSupabaseClient({
      profile: patientProfile,
      signUpResponse: {
        data: {
          user: { id: patientProfile.id, identities: [{ id: "id-1" }] },
          session: { access_token: "token" },
        },
        error: null,
      },
    });
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(mockClient),
    }));
    const redirectMock = vi.fn((url: string) => {
      throw new MockRedirectError(url);
    });
    vi.doMock("next/navigation", () => ({ redirect: redirectMock }));

    const { signUpAction } = await import("@/lib/auth/actions");

    const formData = new FormData();
    formData.set("fullName", "Rohan Sharma");
    formData.set("email", "Rohan@Example.com");
    formData.set("password", "StrongPass123!");
    formData.set("role", "admin");

    await expect(signUpAction(formData)).rejects.toMatchObject({
      location: "/patient",
    });

    expect(mockClient._spies.signUp).toHaveBeenCalledWith({
      email: "rohan@example.com",
      password: "StrongPass123!",
      options: {
        data: {
          full_name: "Rohan Sharma",
        },
      },
    });
  });

  it("signUpAction returns requiresEmailConfirmation=true when session is null", async () => {
    const mockClient = createMockSupabaseClient({
      signUpResponse: {
        data: {
          user: { id: "user-1", identities: [{ id: "id-1" }] },
          session: null,
        },
        error: null,
      },
    });
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(mockClient),
    }));
    const redirectMock = vi.fn();
    vi.doMock("next/navigation", () => ({ redirect: redirectMock }));

    const { signUpAction } = await import("@/lib/auth/actions");

    const formData = new FormData();
    formData.set("fullName", "Rohan Sharma");
    formData.set("email", "rohan@example.com");
    formData.set("password", "StrongPass123!");

    const result = await signUpAction(formData);
    expect(result).toEqual({
      ok: true,
      data: {
        requiresEmailConfirmation: true,
        email: "rohan@example.com",
      },
    });
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("signUpAction rejects invalid fields and duplicate accounts", async () => {
    const mockClient = createMockSupabaseClient({
      signUpResponse: {
        data: { user: { id: "user-1", identities: [] }, session: null },
        error: null,
      },
    });
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(mockClient),
    }));
    vi.doMock("next/navigation", () => ({ redirect: vi.fn() }));

    const { signUpAction } = await import("@/lib/auth/actions");

    const invalidForm = new FormData();
    invalidForm.set("fullName", "Rohan");
    invalidForm.set("email", "rohan@example.com");
    invalidForm.set("password", "123");
    const invalidRes = await signUpAction(invalidForm);
    expect(invalidRes.ok).toBe(false);
    expect(mockClient._spies.signUp).not.toHaveBeenCalled();

    const dupForm = new FormData();
    dupForm.set("fullName", "Rohan Sharma");
    dupForm.set("email", "rohan@example.com");
    dupForm.set("password", "StrongPass123!");
    const dupRes = await signUpAction(dupForm);
    expect(dupRes).toEqual({
      ok: false,
      error: "An account with this email already exists. Please sign in instead.",
    });
  });

  it("signUpAction signs out and returns error when session is present but profile lookup fails or is invalid", async () => {
    const missingProfileClient = createMockSupabaseClient({
      profile: null,
      profileError: { message: "profile fetch failed" },
      signUpResponse: {
        data: {
          user: { id: "user-1", identities: [{ id: "id-1" }] },
          session: { access_token: "token" },
        },
        error: null,
      },
    });
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(missingProfileClient),
    }));
    const redirectMock = vi.fn();
    vi.doMock("next/navigation", () => ({ redirect: redirectMock }));

    const { signUpAction } = await import("@/lib/auth/actions");

    const formData = new FormData();
    formData.set("fullName", "Rohan Sharma");
    formData.set("email", "rohan@example.com");
    formData.set("password", "StrongPass123!");

    const result = await signUpAction(formData);
    expect(result).toEqual({
      ok: false,
      error:
        "Unable to load your clinic profile. Please contact clinic administration.",
    });
    expect(missingProfileClient._spies.signOut).toHaveBeenCalledTimes(1);
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("signInAction redirects each of the 5 active roles to its matching portal", async () => {
    for (const role of USER_ROLES) {
      vi.resetModules();
      const profile = makeProfile(role, "active");
      const mockClient = createMockSupabaseClient({
        profile,
        signInResponse: {
          data: { user: { id: profile.id }, session: { access_token: "tok" } },
          error: null,
        },
      });
      vi.doMock("@/lib/supabase/server", () => ({
        createClient: vi.fn().mockResolvedValue(mockClient),
      }));
      const redirectMock = vi.fn((url: string) => {
        throw new MockRedirectError(url);
      });
      vi.doMock("next/navigation", () => ({ redirect: redirectMock }));

      const { signInAction } = await import("@/lib/auth/actions");

      const formData = new FormData();
      formData.set("email", profile.email);
      formData.set("password", "ClinicPass123!");

      await expect(signInAction(formData)).rejects.toMatchObject({
        location: ROLE_HOME_PATHS[role],
      });
    }
  });

  it("signInAction signs out and blocks inactive profiles or invalid credentials", async () => {
    const inactiveProfile = makeProfile("doctor", "inactive");
    const inactiveClient = createMockSupabaseClient({
      profile: inactiveProfile,
      signInResponse: {
        data: { user: { id: inactiveProfile.id }, session: { access_token: "tok" } },
        error: null,
      },
    });
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(inactiveClient),
    }));
    const redirectMock = vi.fn();
    vi.doMock("next/navigation", () => ({ redirect: redirectMock }));

    const { signInAction } = await import("@/lib/auth/actions");

    const formData = new FormData();
    formData.set("email", "doctor1@clinic.local");
    formData.set("password", "ClinicPass123!");

    const inactiveResult = await signInAction(formData);
    expect(inactiveResult).toEqual({
      ok: false,
      error: "Your account is inactive. Please contact clinic administration.",
    });
    expect(inactiveClient._spies.signOut).toHaveBeenCalledTimes(1);
    expect(redirectMock).not.toHaveBeenCalled();

    vi.resetModules();
    const badCredsClient = createMockSupabaseClient({
      signInResponse: {
        data: { user: null, session: null },
        error: { message: "Invalid login credentials" },
      },
    });
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(badCredsClient),
    }));
    vi.doMock("next/navigation", () => ({ redirect: vi.fn() }));

    const { signInAction: signInBad } = await import("@/lib/auth/actions");
    const badResult = await signInBad(formData);
    expect(badResult).toEqual({
      ok: false,
      error: "Invalid email or password.",
    });
  });

  it("signOutAction clears SSR session and redirects to /login", async () => {
    const mockClient = createMockSupabaseClient({});
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(mockClient),
    }));
    const redirectMock = vi.fn((url: string) => {
      throw new MockRedirectError(url);
    });
    vi.doMock("next/navigation", () => ({ redirect: redirectMock }));

    const { signOutAction } = await import("@/lib/auth/actions");
    await expect(signOutAction()).rejects.toMatchObject({
      location: "/login",
    });
    expect(mockClient._spies.signOut).toHaveBeenCalledTimes(1);
  });
});

describe("auth pages signed-in redirect & inactive state", () => {
  it("redirects active signed-in users from /login and /signup to their role portal", async () => {
    for (const role of USER_ROLES) {
      vi.resetModules();
      const profile = makeProfile(role, "active");
      vi.doMock("@/lib/auth/session", () => ({
        getSessionAuthState: vi.fn().mockResolvedValue({
          status: "active",
          profile,
        }),
      }));
      const redirectMock = vi.fn((url: string) => {
        throw new MockRedirectError(url);
      });
      vi.doMock("next/navigation", () => ({ redirect: redirectMock }));

      const { default: LoginPage } = await import("@/app/(auth)/login/page");
      const { default: SignupPage } = await import("@/app/(auth)/signup/page");

      await expect(
        LoginPage({ searchParams: Promise.resolve({}) }),
      ).rejects.toMatchObject({ location: ROLE_HOME_PATHS[role] });

      await expect(SignupPage()).rejects.toMatchObject({
        location: ROLE_HOME_PATHS[role],
      });
    }
  });

  it("renders /login and /signup without redirect when session is inactive or missing profile", async () => {
    vi.doMock("@/lib/auth/session", () => ({
      getSessionAuthState: vi.fn().mockResolvedValue({
        status: "inactive_or_missing",
        userId: "user-1",
      }),
    }));
    const redirectMock = vi.fn((url: string) => {
      throw new MockRedirectError(url);
    });
    vi.doMock("next/navigation", () => ({ redirect: redirectMock }));

    const { default: LoginPage } = await import("@/app/(auth)/login/page");
    const { default: SignupPage } = await import("@/app/(auth)/signup/page");

    const loginElement = await LoginPage({
      searchParams: Promise.resolve({ error: "inactive" }),
    });
    const signupElement = await SignupPage();

    expect(loginElement).toBeTruthy();
    expect(signupElement).toBeTruthy();
    expect(redirectMock).not.toHaveBeenCalled();
  });
});

describe("Next.js 16 proxy.ts routing and session refresh", () => {
  it("redirects unauthenticated visitors from all 5 portal prefixes to /login and allows public routes", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key-value";

    vi.doMock("@supabase/ssr", () => ({
      createServerClient: vi.fn(() => ({
        auth: {
          getUser: vi.fn().mockResolvedValue({ data: { user: null } }),
        },
      })),
    }));

    const { proxy, isProtectedPortalPath } = await import("@/proxy");

    expect(isProtectedPortalPath("/patient")).toBe(true);
    expect(isProtectedPortalPath("/admin/slots")).toBe(true);
    expect(isProtectedPortalPath("/login")).toBe(false);
    expect(isProtectedPortalPath("/patient-guide")).toBe(false);

    for (const portalPath of Object.values(ROLE_HOME_PATHS)) {
      const req = new NextRequest(`https://clinic.test${portalPath}`);
      const res = await proxy(req);
      expect(res.status).toBe(307);
      expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
    }

    for (const publicPath of ["/", "/login", "/signup", "/api/health"]) {
      const req = new NextRequest(`https://clinic.test${publicPath}`);
      const res = await proxy(req);
      expect(res.status).toBe(200);
    }
  });

  it("passes authenticated portal requests through and writes refreshed cookies & cache headers", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key-value";

    vi.doMock("@supabase/ssr", () => ({
      createServerClient: vi.fn((_url, _key, options) => ({
        auth: {
          getUser: vi.fn().mockImplementation(async () => {
            options.cookies.setAll(
              [{ name: "sb-access-token", value: "refreshed", options: { path: "/" } }],
              { "Cache-Control": "private, no-store" },
            );
            return { data: { user: { id: "user-1" } } };
          }),
        },
      })),
    }));

    const { proxy } = await import("@/proxy");

    const req = new NextRequest("https://clinic.test/doctor");
    const res = await proxy(req);
    expect(res.status).toBe(200);
    expect(res.cookies.get("sb-access-token")?.value).toBe("refreshed");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("preserves first-call cache headers and cookie attributes across multiple setAll calls", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key-value";

    vi.doMock("@supabase/ssr", () => ({
      createServerClient: vi.fn((_url, _key, options) => ({
        auth: {
          getUser: vi.fn().mockImplementation(async () => {
            options.cookies.setAll(
              [
                {
                  name: "sb-access-token",
                  value: "tok-1",
                  options: { path: "/", httpOnly: true, sameSite: "lax" },
                },
              ],
              {
                "Cache-Control": "private, no-store",
                Expires: "0",
                Pragma: "no-cache",
              },
            );
            options.cookies.setAll(
              [
                {
                  name: "sb-refresh-token",
                  value: "ref-2",
                  options: { path: "/", maxAge: 3600 },
                },
              ],
              {},
            );
            return { data: { user: { id: "user-1" } } };
          }),
        },
      })),
    }));

    const { proxy } = await import("@/proxy");

    const req = new NextRequest("https://clinic.test/patient");
    const res = await proxy(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("expires")).toBe("0");
    expect(res.headers.get("pragma")).toBe("no-cache");

    const accessCookie = res.cookies.get("sb-access-token");
    expect(accessCookie).toMatchObject({
      name: "sb-access-token",
      value: "tok-1",
      path: "/",
      httpOnly: true,
      sameSite: "lax",
    });

    const refreshCookie = res.cookies.get("sb-refresh-token");
    expect(refreshCookie).toMatchObject({
      name: "sb-refresh-token",
      value: "ref-2",
      path: "/",
      maxAge: 3600,
    });
  });

  it("degrades cleanly when supabase.auth.getUser() throws", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key-value";

    vi.doMock("@supabase/ssr", () => ({
      createServerClient: vi.fn(() => ({
        auth: {
          getUser: vi.fn().mockRejectedValue(new Error("transient network error")),
        },
      })),
    }));

    const { proxy } = await import("@/proxy");

    const publicRes = await proxy(new NextRequest("https://clinic.test/login"));
    expect(publicRes.status).toBe(200);

    const healthRes = await proxy(new NextRequest("https://clinic.test/api/health"));
    expect(healthRes.status).toBe(200);

    const protectedRes = await proxy(new NextRequest("https://clinic.test/admin"));
    expect(protectedRes.status).toBe(307);
    expect(new URL(protectedRes.headers.get("location")!).pathname).toBe("/login");
  });
});

describe("AD-1 / AD-2 static source invariants", () => {
  it("keeps signup UI free of role selectors and auth modules free of service_role imports", () => {
    const authFormSource = readFileSync(
      path.resolve(process.cwd(), "src/components/auth-form.tsx"),
      "utf8",
    );
    const actionsSource = readFileSync(
      path.resolve(process.cwd(), "src/lib/auth/actions.ts"),
      "utf8",
    );
    const sessionSource = readFileSync(
      path.resolve(process.cwd(), "src/lib/auth/session.ts"),
      "utf8",
    );
    const proxySource = readFileSync(
      path.resolve(process.cwd(), "src/proxy.ts"),
      "utf8",
    );

    expect(authFormSource).not.toMatch(/name\s*=\s*["']role["']/);
    expect(authFormSource).not.toMatch(/<select\b/i);

    for (const src of [actionsSource, sessionSource, proxySource]) {
      expect(src).not.toMatch(/supabase\/admin/);
      expect(src).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
    }
  });
});
