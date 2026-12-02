import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getOptionalPublicEnv, getServiceRoleEnv } from "@/lib/env";
import {
  ROLE_HOME_PATHS,
  USER_ROLES,
  canTransitionAppointmentStatus,
  canTransitionLabOrderStatus,
  canTransitionPharmacyOrderStatus,
  medicationLineItemSchema,
  userRoleSchema,
} from "@/lib/types/domain";

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.restoreAllMocks();
});

describe("domain schemas and state machines", () => {
  it("accepts all 5 clinic roles and rejects unknown roles", () => {
    for (const role of USER_ROLES) {
      expect(userRoleSchema.parse(role)).toBe(role);
      expect(ROLE_HOME_PATHS[role]).toBe(`/${role}`);
    }
    expect(userRoleSchema.safeParse("superadmin").success).toBe(false);
  });

  it("enforces deterministic appointment, pharmacy, and lab transitions", () => {
    expect(canTransitionAppointmentStatus("scheduled", "in_progress")).toBe(
      true,
    );
    expect(canTransitionAppointmentStatus("scheduled", "cancelled")).toBe(true);
    expect(canTransitionAppointmentStatus("scheduled", "completed")).toBe(
      false,
    );
    expect(canTransitionAppointmentStatus("completed", "cancelled")).toBe(
      false,
    );

    expect(canTransitionPharmacyOrderStatus("pending", "preparing")).toBe(true);
    expect(canTransitionPharmacyOrderStatus("preparing", "delivered")).toBe(
      true,
    );
    expect(canTransitionPharmacyOrderStatus("pending", "delivered")).toBe(
      false,
    );

    expect(canTransitionLabOrderStatus("ordered", "sample_collected")).toBe(
      true,
    );
    expect(canTransitionLabOrderStatus("sample_collected", "completed")).toBe(
      true,
    );
    expect(canTransitionLabOrderStatus("ordered", "completed")).toBe(false);
  });

  it("validates structured medication line items", () => {
    expect(
      medicationLineItemSchema.safeParse({
        medicineName: "Paracetamol 500mg",
        dosage: "1 tablet",
        frequency: "Twice daily",
        duration: "5 days",
        instructions: "After food",
      }).success,
    ).toBe(true);

    expect(
      medicationLineItemSchema.safeParse({
        medicineName: "",
        dosage: "1 tablet",
        frequency: "Once daily",
        duration: "3 days",
      }).success,
    ).toBe(false);
  });
});

describe("env guards", () => {
  it("returns null for missing or placeholder public env", () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    expect(getOptionalPublicEnv()).toBeNull();

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://your-project-ref.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "real-anon-key";
    expect(getOptionalPublicEnv()).toBeNull();

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key-value";
    expect(getOptionalPublicEnv()).toEqual({
      url: "https://example.supabase.co",
      anonKey: "anon-key-value",
    });
  });

  it("blocks getServiceRoleEnv in browser environments and when missing", () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(() => getServiceRoleEnv()).toThrow(/Missing or invalid server/);

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-secret";
    vi.stubGlobal("window", {});
    expect(() => getServiceRoleEnv()).toThrow(/browser environment/);
  });
});

describe("/api/health", () => {
  it("returns 200 with supabaseConfigured=false when env is absent", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    const { GET } = await import("@/app/api/health/route");
    const response = await GET();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      supabaseConfigured: false,
    });
  });

  it("returns 200 dbReachable=true when query succeeds and 503 when it fails", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";

    const selectMock = vi
      .fn()
      .mockResolvedValueOnce({ error: null })
      .mockResolvedValueOnce({ error: { message: "connection refused" } });

    vi.doMock("@supabase/supabase-js", () => ({
      createClient: () => ({
        from: () => ({
          select: selectMock,
        }),
      }),
    }));

    const { GET } = await import("@/app/api/health/route");

    const okRes = await GET();
    expect(okRes.status).toBe(200);
    await expect(okRes.json()).resolves.toEqual({
      ok: true,
      supabaseConfigured: true,
      dbReachable: true,
    });

    const errRes = await GET();
    expect(errRes.status).toBe(503);
    await expect(errRes.json()).resolves.toEqual({
      ok: false,
      supabaseConfigured: true,
      dbReachable: false,
      error: "connection refused",
    });
  });
});

describe("0001_init.sql structural invariants", () => {
  const migrationPath = path.resolve(
    process.cwd(),
    "supabase/migrations/0001_init.sql",
  );
  const sql = readFileSync(migrationPath, "utf8");

  it("defines all 6 core tables with RLS enabled", () => {
    const tables = [
      "profiles",
      "slots",
      "appointments",
      "appointment_attachments",
      "pharmacy_orders",
      "lab_orders",
    ];

    for (const table of tables) {
      expect(sql).toMatch(
        new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`, "i"),
      );
      expect(sql).toMatch(
        new RegExp(
          `ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY;`,
          "i",
        ),
      );
    }
  });

  it("enforces AD-1 patient-only signup trigger", () => {
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.handle_new_user\(\)/);
    expect(sql).toMatch(/CREATE TRIGGER on_auth_user_created/);
    expect(sql).toMatch(/'patient'/);
    expect(sql).not.toMatch(/raw_user_meta_data\s*->>\s*'role'/i);
  });

  it("enforces AD-2 current_user_role helper without deprecated auth.role()", () => {
    expect(sql).toMatch(
      /CREATE OR REPLACE FUNCTION public\.current_user_role\(\)/,
    );
    expect(sql).not.toMatch(/\bauth\.role\s*\(/i);
  });

  it("enforces AD-3 partial unique index and atomic book_appointment_slot RPC", () => {
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_appointment_per_slot\s+ON public\.appointments \(slot_id\)\s+WHERE status IN \('scheduled', 'in_progress'\);/i,
    );
    expect(sql).toMatch(
      /CREATE OR REPLACE FUNCTION public\.book_appointment_slot\(/,
    );
    expect(sql).toMatch(/FOR UPDATE;/);
  });

  it("enforces AD-4 private clinic-files bucket and storage policies", () => {
    expect(sql).toMatch(/INSERT INTO storage\.buckets/i);
    expect(sql).toMatch(/'clinic-files'/);
    expect(sql).toMatch(/public\s*=\s*false/i);
    expect(sql).toMatch(/ALTER TABLE storage\.objects ENABLE ROW LEVEL SECURITY;/i);
    expect(sql).toMatch(/CREATE POLICY clinic_files_select ON storage\.objects/i);
    expect(sql).toMatch(/CREATE POLICY clinic_files_insert ON storage\.objects/i);
    expect(sql).toMatch(/CREATE POLICY clinic_files_update ON storage\.objects/i);
    expect(sql).toMatch(/CREATE POLICY clinic_files_delete ON storage\.objects/i);
  });

  it("enforces AD-5 multi-doctor foreign keys on slots and appointments", () => {
    expect(sql).toMatch(
      /doctor_id uuid NOT NULL REFERENCES public\.profiles\(id\)/g,
    );
  });

  it("enforces column/slot update guards, order appointment ownership, and function execute revocations", () => {
    const guardSqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/0003_rls_and_trigger_guards.sql",
    );
    const guardSql = readFileSync(guardSqlPath, "utf8");

    for (const migrationSql of [sql, guardSql]) {
      expect(migrationSql).toMatch(/WHERE id = OLD\.slot_id/);
      expect(migrationSql).toMatch(
        /CREATE OR REPLACE FUNCTION public\.guard_appointment_update\(\)/,
      );
      expect(migrationSql).toMatch(
        /CREATE TRIGGER trg_guard_appointment_update[\s\S]*BEFORE UPDATE ON public\.appointments/,
      );
      expect(migrationSql).toMatch(
        /CREATE OR REPLACE FUNCTION public\.guard_pharmacy_order_update\(\)/,
      );
      expect(migrationSql).toMatch(
        /CREATE TRIGGER trg_guard_pharmacy_order_update[\s\S]*BEFORE UPDATE ON public\.pharmacy_orders/,
      );
      expect(migrationSql).toMatch(
        /CREATE OR REPLACE FUNCTION public\.guard_lab_order_update\(\)/,
      );
      expect(migrationSql).toMatch(
        /CREATE TRIGGER trg_guard_lab_order_update[\s\S]*BEFORE UPDATE ON public\.lab_orders/,
      );
      expect(migrationSql).toMatch(
        /CREATE OR REPLACE FUNCTION public\.guard_slot_status_update\(\)/,
      );
      expect(migrationSql).toMatch(
        /CREATE TRIGGER trg_guard_slot_status_update[\s\S]*BEFORE UPDATE ON public\.slots/,
      );
      expect(migrationSql).toMatch(
        /pharmacy_orders_insert_doctor[\s\S]*a\.id = pharmacy_orders\.appointment_id[\s\S]*a\.doctor_id = \(SELECT auth\.uid\(\)\)[\s\S]*a\.patient_id = pharmacy_orders\.patient_id/,
      );
      expect(migrationSql).toMatch(
        /lab_orders_insert_doctor[\s\S]*a\.id = lab_orders\.appointment_id[\s\S]*a\.doctor_id = \(SELECT auth\.uid\(\)\)[\s\S]*a\.patient_id = lab_orders\.patient_id/,
      );
      expect(migrationSql).toMatch(
        /REVOKE EXECUTE ON FUNCTION public\.handle_new_user\(\) FROM PUBLIC, anon, authenticated;/,
      );
      expect(migrationSql).toMatch(
        /REVOKE EXECUTE ON FUNCTION public\.release_slot_on_appointment_cancel\(\) FROM PUBLIC, anon, authenticated;/,
      );
      expect(migrationSql).toMatch(
        /REVOKE EXECUTE ON FUNCTION public\.guard_appointment_update\(\) FROM PUBLIC, anon, authenticated;/,
      );
      expect(migrationSql).toMatch(
        /REVOKE EXECUTE ON FUNCTION public\.guard_pharmacy_order_update\(\) FROM PUBLIC, anon, authenticated;/,
      );
      expect(migrationSql).toMatch(
        /REVOKE EXECUTE ON FUNCTION public\.guard_lab_order_update\(\) FROM PUBLIC, anon, authenticated;/,
      );
      expect(migrationSql).toMatch(
        /REVOKE EXECUTE ON FUNCTION public\.guard_slot_status_update\(\) FROM PUBLIC, anon, authenticated;/,
      );
      expect(migrationSql).toMatch(
        /REVOKE EXECUTE ON FUNCTION public\.current_user_role\(\) FROM PUBLIC, anon;/,
      );
      expect(migrationSql).toMatch(
        /REVOKE EXECUTE ON FUNCTION public\.book_appointment_slot\(uuid, uuid, text, text\) FROM PUBLIC, anon;/,
      );
    }
  });
});
