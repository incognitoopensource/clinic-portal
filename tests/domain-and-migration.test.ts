import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getOptionalPublicEnv, getPublicEnv } from "@/lib/env";
import { getServiceRoleEnv } from "@/lib/env.server";
import {
  MAX_CLINIC_FILE_BYTES,
  ROLE_HOME_PATHS,
  USER_ROLES,
  appointmentAttachmentSchema,
  appointmentSchema,
  canTransitionAppointmentStatus,
  canTransitionLabOrderStatus,
  canTransitionPharmacyOrderStatus,
  labOrderSchema,
  medicationLineItemSchema,
  pharmacyOrderSchema,
  profileSchema,
  slotSchema,
  userRoleSchema,
} from "@/lib/types/domain";
import {
  DEMO_ACCOUNTS,
  DEMO_VISIT,
  buildDemoAppointment,
  buildDemoLabOrder,
  buildDemoPharmacyOrder,
  buildDemoVisitSlot,
  buildSampleSlotWindows,
  collectReadinessChecks,
  loadEnvLocalIfPresent,
  parseSeedArgs,
  seedDemoVisit,
  summarizeReadiness,
} from "../supabase/seed";

const ORIGINAL_ENV = { ...process.env };
const VALID_UUID_1 = "11111111-1111-4111-8111-111111111111";
const VALID_UUID_2 = "22222222-2222-4222-8222-222222222222";
const VALID_UUID_3 = "33333333-3333-4333-8333-333333333333";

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

  it("validates structured medication line items and entity schemas", () => {
    const validItem = {
      medicineName: "Paracetamol 500mg",
      dosage: "1 tablet",
      frequency: "Twice daily",
      duration: "5 days",
      instructions: "After food",
    };

    expect(medicationLineItemSchema.safeParse(validItem).success).toBe(true);
    expect(
      medicationLineItemSchema.safeParse({ ...validItem, medicineName: "" })
        .success,
    ).toBe(false);

    expect(
      profileSchema.safeParse({
        id: VALID_UUID_1,
        email: "doc@clinic.local",
        full_name: "Dr. Asha",
        role: "doctor",
        status: "active",
        specialty: "General Medicine",
        phone: null,
        created_at: "2026-12-02T00:00:00Z",
        updated_at: "2026-12-02T00:00:00Z",
      }).success,
    ).toBe(true);

    expect(
      slotSchema.safeParse({
        id: VALID_UUID_1,
        doctor_id: VALID_UUID_2,
        starts_at: "2026-12-03T09:00:00Z",
        ends_at: "2026-12-03T09:30:00Z",
        status: "available",
        notes: null,
        created_by: VALID_UUID_3,
        created_at: "2026-12-02T00:00:00Z",
        updated_at: "2026-12-02T00:00:00Z",
      }).success,
    ).toBe(true);

    expect(
      appointmentSchema.safeParse({
        id: VALID_UUID_1,
        slot_id: VALID_UUID_2,
        patient_id: VALID_UUID_3,
        doctor_id: VALID_UUID_2,
        status: "scheduled",
        reason_for_visit: "Fever",
        medical_history: null,
        doctor_observations: null,
        booked_by: VALID_UUID_3,
        created_at: "2026-12-02T00:00:00Z",
        updated_at: "2026-12-02T00:00:00Z",
      }).success,
    ).toBe(true);

    expect(
      pharmacyOrderSchema.safeParse({
        id: VALID_UUID_1,
        appointment_id: VALID_UUID_2,
        patient_id: VALID_UUID_3,
        doctor_id: VALID_UUID_2,
        status: "pending",
        items: [validItem],
        notes: null,
        updated_by: null,
        created_at: "2026-12-02T00:00:00Z",
        updated_at: "2026-12-02T00:00:00Z",
      }).success,
    ).toBe(true);
    expect(
      pharmacyOrderSchema.safeParse({
        id: VALID_UUID_1,
        appointment_id: VALID_UUID_2,
        patient_id: VALID_UUID_3,
        doctor_id: VALID_UUID_2,
        status: "pending",
        items: [],
        notes: null,
        updated_by: null,
        created_at: "2026-12-02T00:00:00Z",
        updated_at: "2026-12-02T00:00:00Z",
      }).success,
    ).toBe(false);

    expect(
      labOrderSchema.safeParse({
        id: VALID_UUID_1,
        appointment_id: VALID_UUID_2,
        patient_id: VALID_UUID_3,
        doctor_id: VALID_UUID_2,
        test_name: "CBC",
        status: "ordered",
        clinical_notes: null,
        result_notes: null,
        report_storage_path: null,
        report_file_name: null,
        report_mime_type: null,
        updated_by: null,
        created_at: "2026-12-02T00:00:00Z",
        updated_at: "2026-12-02T00:00:00Z",
      }).success,
    ).toBe(true);
  });

  it("enforces attachment size, MIME type, and prescriptions path prefix", () => {
    const baseAttachment = {
      id: VALID_UUID_1,
      appointment_id: VALID_UUID_2,
      patient_id: VALID_UUID_3,
      storage_path: `prescriptions/${VALID_UUID_2}/rx.pdf`,
      file_name: "rx.pdf",
      mime_type: "application/pdf",
      size_bytes: 1024,
      uploaded_by: VALID_UUID_3,
      created_at: "2026-12-02T00:00:00Z",
    };

    expect(appointmentAttachmentSchema.safeParse(baseAttachment).success).toBe(
      true,
    );
    expect(
      appointmentAttachmentSchema.safeParse({
        ...baseAttachment,
        size_bytes: MAX_CLINIC_FILE_BYTES + 1,
      }).success,
    ).toBe(false);
    expect(
      appointmentAttachmentSchema.safeParse({
        ...baseAttachment,
        mime_type: "application/x-msdownload",
      }).success,
    ).toBe(false);
    expect(
      appointmentAttachmentSchema.safeParse({
        ...baseAttachment,
        storage_path: `lab-reports/${VALID_UUID_2}/report.pdf`,
      }).success,
    ).toBe(false);
  });
});

describe("env and server-only admin guards", () => {
  it("validates public env in getOptionalPublicEnv and getPublicEnv", () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    expect(getOptionalPublicEnv()).toBeNull();
    expect(() => getPublicEnv()).toThrow(/Missing or invalid public/);

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://your-project-ref.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "real-anon-key";
    expect(getOptionalPublicEnv()).toBeNull();

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key-value";
    expect(getOptionalPublicEnv()).toEqual({
      url: "https://example.supabase.co",
      anonKey: "anon-key-value",
    });
    expect(getPublicEnv()).toEqual({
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

  it("rejects browser import and configures createAdminClient without session persistence", async () => {
    vi.stubGlobal("window", {});
    await expect(import("@/lib/supabase/admin")).rejects.toThrow(
      /server-only/i,
    );

    vi.unstubAllGlobals();
    vi.resetModules();

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-secret";

    const createClientMock = vi.fn(() => ({ mockClient: true }));
    vi.doMock("@supabase/supabase-js", () => ({
      createClient: createClientMock,
    }));

    const { createAdminClient } = await import("@/lib/supabase/admin");
    const client = createAdminClient();
    expect(client).toEqual({ mockClient: true });
    expect(createClientMock).toHaveBeenCalledWith(
      "https://example.supabase.co",
      "service-role-secret",
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      },
    );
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

  it("returns 200 dbReachable=true when query succeeds and sanitized 503 on query error or exception", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";

    const selectMock = vi
      .fn()
      .mockResolvedValueOnce({ error: null })
      .mockResolvedValueOnce({ error: { message: "connection refused internal ip" } })
      .mockRejectedValueOnce(new Error("network timeout"));

    vi.doMock("@supabase/supabase-js", () => ({
      createClient: () => ({
        from: () => ({
          select: selectMock,
        }),
      }),
    }));

    vi.spyOn(console, "error").mockImplementation(() => {});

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
      error: "Database health check failed",
    });

    const thrownRes = await GET();
    expect(thrownRes.status).toBe(503);
    await expect(thrownRes.json()).resolves.toEqual({
      ok: false,
      supabaseConfigured: true,
      dbReachable: false,
      error: "Database health check failed",
    });
  });
});

describe("seed helpers", () => {
  it("falls back to .env.local when shell env vars are empty strings", () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "clinic-seed-env-"));
    try {
      const envFile = path.join(tmpDir, ".env.local");
      writeFileSync(
        envFile,
        'SUPABASE_SERVICE_ROLE_KEY="from-file-secret"\nNEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co\n',
      );
      process.env.SUPABASE_SERVICE_ROLE_KEY = "";
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;

      loadEnvLocalIfPresent(envFile);
      expect(process.env.SUPABASE_SERVICE_ROLE_KEY).toBe("from-file-secret");
      expect(process.env.NEXT_PUBLIC_SUPABASE_URL).toBe(
        "https://example.supabase.co",
      );
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("builds 3 contiguous 30-minute next-day UTC sample slots", () => {
    const refDate = new Date("2026-12-02T15:00:00Z");
    const slots = buildSampleSlotWindows(VALID_UUID_1, VALID_UUID_2, refDate);
    expect(slots).toHaveLength(3);
    expect(slots[0]).toMatchObject({
      doctor_id: VALID_UUID_1,
      created_by: VALID_UUID_2,
      status: "available",
      starts_at: "2026-12-03T09:00:00.000Z",
      ends_at: "2026-12-03T09:30:00.000Z",
    });
    expect(slots[2]?.ends_at).toBe("2026-12-03T10:30:00.000Z");
  });

  it("builds one demo visit whose appointment and orders share the patient and doctor", () => {
    const appointment = buildDemoAppointment({
      slotId: VALID_UUID_1,
      patientId: VALID_UUID_2,
      doctorId: VALID_UUID_3,
      bookedBy: VALID_UUID_2,
    });

    expect(appointment).toMatchObject({
      slot_id: VALID_UUID_1,
      patient_id: VALID_UUID_2,
      doctor_id: VALID_UUID_3,
      status: "scheduled",
      reason_for_visit: DEMO_VISIT.reasonForVisit,
      medical_history: DEMO_VISIT.medicalHistory,
      doctor_observations: null,
      booked_by: VALID_UUID_2,
    });

    const pharmacy = buildDemoPharmacyOrder({
      appointmentId: VALID_UUID_1,
      patientId: VALID_UUID_2,
      doctorId: VALID_UUID_3,
    });
    const lab = buildDemoLabOrder({
      appointmentId: VALID_UUID_1,
      patientId: VALID_UUID_2,
      doctorId: VALID_UUID_3,
    });

    for (const order of [pharmacy, lab]) {
      expect(order.appointment_id).toBe(VALID_UUID_1);
      expect(order.patient_id).toBe(VALID_UUID_2);
      expect(order.doctor_id).toBe(VALID_UUID_3);
    }
    expect(pharmacy.status).toBe("pending");
    expect(pharmacy.items).toEqual(
      DEMO_VISIT.medicationItems.map((item) => ({ ...item })),
    );
    for (const item of pharmacy.items) {
      expect(medicationLineItemSchema.safeParse(item).success).toBe(true);
    }
    expect(lab.status).toBe("ordered");
    expect(lab.result_notes).toBeNull();
    expect(lab.report_storage_path).toBeNull();
  });

  it("does not leak the shared demo item array between builds", () => {
    const first = buildDemoPharmacyOrder({
      appointmentId: VALID_UUID_1,
      patientId: VALID_UUID_2,
      doctorId: VALID_UUID_3,
    });
    first.items[0]!.dosage = "1 g";

    const second = buildDemoPharmacyOrder({
      appointmentId: VALID_UUID_1,
      patientId: VALID_UUID_2,
      doctorId: VALID_UUID_3,
    });
    expect(second.items[0]!.dosage).toBe("500 mg");
    expect(DEMO_VISIT.medicationItems[0]!.dosage).toBe("500 mg");
  });

  it("creates a distinct future demo slot per attempt", () => {
    const refDate = new Date("2026-12-02T15:00:00Z");
    const first = buildDemoVisitSlot(VALID_UUID_1, VALID_UUID_2, refDate, 0);
    const second = buildDemoVisitSlot(VALID_UUID_1, VALID_UUID_2, refDate, 1);

    expect(first).toMatchObject({
      doctor_id: VALID_UUID_1,
      created_by: VALID_UUID_2,
      status: "available",
      starts_at: "2026-12-04T11:00:00.000Z",
      ends_at: "2026-12-04T11:30:00.000Z",
    });
    expect(second.starts_at).toBe("2026-12-04T12:30:00.000Z");
    expect(new Date(second.ends_at).getTime()).toBeGreaterThan(
      new Date(second.starts_at).getTime(),
    );
  });

  it("parses seed flags with the demo visit on by default", () => {
    expect(parseSeedArgs([])).toEqual({ check: false, demoVisit: true });
    expect(parseSeedArgs(["--no-demo-visit"])).toEqual({
      check: false,
      demoVisit: false,
    });
    expect(parseSeedArgs(["--check"])).toEqual({
      check: true,
      demoVisit: true,
    });
  });

  it("rejects unknown seed flags instead of silently seeding", () => {
    expect(() => parseSeedArgs(["--no-demo-vist"])).toThrow(
      /Unknown seed option\(s\): --no-demo-vist/,
    );
    expect(() => parseSeedArgs(["--check", "--wipe"])).toThrow(/--wipe/);
  });

  it("summarizes readiness with a failing row per gap", () => {
    const summary = summarizeReadiness([
      { label: "admin account", ok: true },
      { label: "demo lab order", ok: false, detail: "0 row(s)" },
    ]);

    expect(summary.allPassed).toBe(false);
    expect(summary.lines).toEqual([
      "ok   admin account",
      "FAIL demo lab order — 0 row(s)",
    ]);
    expect(summarizeReadiness([{ label: "bucket", ok: true }])).toEqual({
      allPassed: true,
      lines: ["ok   bucket"],
    });
  });

  it("defines the five demo roles exactly once each", () => {
    expect(DEMO_ACCOUNTS).toHaveLength(6);
    expect(new Set(DEMO_ACCOUNTS.map((account) => account.role))).toEqual(
      new Set(["admin", "doctor", "pharmacy", "lab", "patient"]),
    );
    expect(
      DEMO_ACCOUNTS.filter((account) => account.role === "doctor"),
    ).toHaveLength(2);
  });

  type StubRow = Record<string, unknown>;

  function stubSupabase(
    options: {
      resolve?: (table: string, filters: StubRow) => StubRow | null;
      counts?: Record<string, number>;
      rpc?: unknown;
      bucket?: { public: boolean } | null;
    } = {},
  ) {
    const inserted: Array<{ table: string; row: StubRow }> = [];

    const from = (table: string) => {
      const filters: StubRow = {};
      let operation: "read" | "update" | "delete" = "read";
      let patch: StubRow = {};

      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: (column: string, value: unknown) => {
          filters[column] = value;
          return builder;
        },
        neq: () => builder,
        gt: () => builder,
        order: () => builder,
        limit: () => builder,
        insert: (row: StubRow) => {
          inserted.push({ table, row });
          return builder;
        },
        update: (next: StubRow) => {
          operation = "update";
          patch = next;
          return builder;
        },
        delete: () => {
          operation = "delete";
          return builder;
        },
        maybeSingle: async () => {
          const base = options.resolve?.(table, filters) ?? null;
          return {
            data: operation === "update" && base ? { ...base, ...patch } : base,
            error: null,
          };
        },
        single: async () => ({ data: null, error: null }),
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve({
            data: null,
            error: null,
            count: options.counts?.[table] ?? 0,
          }).then(resolve),
      };

      return builder;
    };

    return {
      client: {
        from,
        rpc: async () => ({ data: options.rpc ?? null, error: null }),
        storage: {
          getBucket: async () => ({
            data: options.bucket ?? null,
            error: null,
          }),
        },
      },
      inserted,
    };
  }

  const READY_PROFILES = new Map(
    DEMO_ACCOUNTS.map((account) => [
      account.email,
      { id: `profile-${account.email}`, role: account.role, status: "active" },
    ]),
  );

  function readinessRow(table: string, filters: StubRow): StubRow | null {
    if (table === "profiles") {
      return READY_PROFILES.get(String(filters.email)) ?? null;
    }
    if (table === "appointments") {
      return { id: VALID_UUID_1, status: "scheduled", slot_id: VALID_UUID_2 };
    }
    if (table === "slots") {
      return {
        status: "booked",
        starts_at: new Date(Date.now() + 86_400_000).toISOString(),
      };
    }
    if (table === "pharmacy_orders") {
      return { id: VALID_UUID_1, status: "pending", items: [{}] };
    }
    if (table === "lab_orders") {
      return { id: VALID_UUID_1, status: "ordered", test_name: "CBC" };
    }
    return null;
  }

  it("reuses a demo visit that already has both order rows", async () => {
    const { client, inserted } = stubSupabase({
      resolve: (table) =>
        ({
          appointments: {
            id: VALID_UUID_1,
            doctor_id: VALID_UUID_3,
            status: "scheduled",
          },
          pharmacy_orders: { id: VALID_UUID_2 },
          lab_orders: { id: VALID_UUID_3 },
        })[table] ?? null,
    });

    await expect(
      seedDemoVisit(client as never, {
        adminId: VALID_UUID_1,
        patientId: VALID_UUID_2,
        doctorId: VALID_UUID_1,
      }),
    ).resolves.toBe("reused");
    expect(inserted).toHaveLength(0);
  });

  it("repairs a missing order for the appointment's own doctor", async () => {
    const { client, inserted } = stubSupabase({
      resolve: (table) => {
        if (table === "appointments") {
          return {
            id: VALID_UUID_1,
            doctor_id: VALID_UUID_3,
            status: "scheduled",
          };
        }
        if (table === "pharmacy_orders") {
          return null;
        }
        return table === "lab_orders" ? { id: VALID_UUID_2 } : null;
      },
    });

    await expect(
      seedDemoVisit(client as never, {
        adminId: VALID_UUID_1,
        patientId: VALID_UUID_2,
        doctorId: VALID_UUID_1,
      }),
    ).resolves.toBe("completed");
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      table: "pharmacy_orders",
      row: { appointment_id: VALID_UUID_1, doctor_id: VALID_UUID_3 },
    });
  });

  it("leaves a progressed demo visit untouched instead of tripping the order guard", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { client, inserted } = stubSupabase({
      resolve: (table) =>
        table === "appointments"
          ? {
              id: VALID_UUID_1,
              doctor_id: VALID_UUID_3,
              status: "completed",
            }
          : null,
    });

    try {
      await expect(
        seedDemoVisit(client as never, {
          adminId: VALID_UUID_1,
          patientId: VALID_UUID_2,
          doctorId: VALID_UUID_1,
        }),
      ).resolves.toBe("reused");
      expect(inserted).toHaveLength(0);
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("books a new demo visit through the transactional booking RPC", async () => {
    const { client, inserted } = stubSupabase({
      resolve: (table) => {
        if (table === "appointments") {
          return null;
        }
        return table === "slots" ? { id: VALID_UUID_1 } : null;
      },
      rpc: { id: VALID_UUID_2, doctor_id: VALID_UUID_3 },
    });

    await expect(
      seedDemoVisit(client as never, {
        adminId: VALID_UUID_1,
        patientId: VALID_UUID_2,
        doctorId: VALID_UUID_1,
      }),
    ).resolves.toBe("created");
    expect(inserted.map((entry) => entry.table).sort()).toEqual([
      "lab_orders",
      "pharmacy_orders",
    ]);
    for (const entry of inserted) {
      expect(entry.row).toMatchObject({
        appointment_id: VALID_UUID_2,
        doctor_id: VALID_UUID_3,
      });
    }
  });

  it("marks a project ready when accounts, slots, the visit, orders and a private bucket are present", async () => {
    const { client } = stubSupabase({
      resolve: readinessRow,
      counts: { slots: 3 },
      bucket: { public: false },
    });

    const summary = summarizeReadiness(
      await collectReadinessChecks(client as never),
    );
    expect(summary.allPassed).toBe(true);
  });

  it("fails readiness for a public bucket, no future slot, a missing order, a cancelled visit or an inactive doctor", async () => {
    const summarizeGap = async (
      options: Parameters<typeof stubSupabase>[0],
    ) => {
      const { client } = stubSupabase(options);
      return summarizeReadiness(await collectReadinessChecks(client as never));
    };

    const publicBucket = await summarizeGap({
      resolve: readinessRow,
      counts: { slots: 3 },
      bucket: { public: true },
    });
    expect(publicBucket.allPassed).toBe(false);
    expect(publicBucket.lines.join("\n")).toMatch(/FAIL clinic-files bucket/);

    const noSlots = await summarizeGap({
      resolve: readinessRow,
      counts: { slots: 0 },
      bucket: { public: false },
    });
    expect(noSlots.lines.join("\n")).toMatch(/FAIL future available slot/);

    const missingOrder = await summarizeGap({
      resolve: (table, filters) =>
        table === "pharmacy_orders" ? null : readinessRow(table, filters),
      counts: { slots: 3 },
      bucket: { public: false },
    });
    expect(missingOrder.lines.join("\n")).toMatch(/FAIL demo pharmacy order/);

    const cancelled = await summarizeGap({
      resolve: (table, filters) =>
        table === "appointments"
          ? { id: VALID_UUID_1, status: "cancelled", slot_id: VALID_UUID_2 }
          : readinessRow(table, filters),
      counts: { slots: 3 },
      bucket: { public: false },
    });
    expect(cancelled.lines.join("\n")).toMatch(/FAIL demo visit is not cancelled/);

    const inactiveDoctor = await summarizeGap({
      resolve: (table, filters) => {
        if (table === "profiles" && filters.email === "doctor2@clinic.local") {
          return { id: "profile-doctor2", role: "doctor", status: "inactive" };
        }
        return readinessRow(table, filters);
      },
      counts: { slots: 3 },
      bucket: { public: false },
    });
    expect(inactiveDoctor.lines.join("\n")).toMatch(/FAIL doctor account/);
  });
});

describe("SQL migrations structural & review-hardening invariants", () => {
  const initSql = readFileSync(
    path.resolve(process.cwd(), "supabase/migrations/0001_init.sql"),
    "utf8",
  );
  const hardeningSql = readFileSync(
    path.resolve(process.cwd(), "supabase/migrations/0004_review_hardening.sql"),
    "utf8",
  );
  const labCompletionSql = readFileSync(
    path.resolve(
      process.cwd(),
      "supabase/migrations/0008_guard_lab_order_completion.sql",
    ),
    "utf8",
  );

  it("defines all 6 core tables with RLS enabled and non-empty pharmacy items", () => {
    const tables = [
      "profiles",
      "slots",
      "appointments",
      "appointment_attachments",
      "pharmacy_orders",
      "lab_orders",
    ];

    for (const table of tables) {
      expect(initSql).toMatch(
        new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`, "i"),
      );
      expect(initSql).toMatch(
        new RegExp(
          `ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY;`,
          "i",
        ),
      );
    }
    expect(initSql).toMatch(/jsonb_array_length\(items\) > 0/);
    expect(hardeningSql).toMatch(/jsonb_array_length\(items\) > 0/);
  });

  it("enforces AD-1 patient-only signup trigger and null-email uniqueness", () => {
    expect(initSql).toMatch(/CREATE OR REPLACE FUNCTION public\.handle_new_user\(\)/);
    expect(initSql).toMatch(/CREATE TRIGGER on_auth_user_created/);
    expect(initSql).toMatch(/'patient'/);
    expect(initSql).not.toMatch(/raw_user_meta_data\s*->>\s*'role'/i);
    expect(initSql).toMatch(/@no-email\.local/);
    expect(hardeningSql).toMatch(/@no-email\.local/);
  });

  it("enforces AD-2 current_user_role helper without deprecated auth.role()", () => {
    expect(initSql).toMatch(
      /CREATE OR REPLACE FUNCTION public\.current_user_role\(\)/,
    );
    expect(initSql).not.toMatch(/\bauth\.role\s*\(/i);
    expect(hardeningSql).not.toMatch(/\bauth\.role\s*\(/i);
  });

  it("enforces AD-3 partial unique index, atomic RPC with service_role & past-slot checks, and delete release", () => {
    expect(initSql).toMatch(
      /CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_appointment_per_slot\s+ON public\.appointments \(slot_id\)\s+WHERE status IN \('scheduled', 'in_progress'\);/i,
    );
    for (const sql of [initSql, hardeningSql]) {
      expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.book_appointment_slot\(/);
      expect(sql).toMatch(/FOR UPDATE;/);
      expect(sql).toMatch(/v_slot\.ends_at <= now\(\)/);
      expect(sql).toMatch(/current_user = 'service_role'/);
      expect(sql).toMatch(/trg_release_slot_on_appointment_delete/);
    }
  });

  it("enforces AD-4 private clinic-files bucket and lifecycle storage policies", () => {
    expect(initSql).toMatch(/INSERT INTO storage\.buckets/i);
    expect(initSql).toMatch(/'clinic-files'/);
    expect(initSql).toMatch(/public\s*=\s*false/i);
    expect(initSql).toMatch(/ALTER TABLE storage\.objects ENABLE ROW LEVEL SECURITY;/i);
    expect(initSql).toMatch(/CREATE POLICY clinic_files_select ON storage\.objects/i);
    expect(hardeningSql).toMatch(/lo\.status <> 'completed'/);
    expect(initSql).toMatch(/lo\.status <> 'completed'/);
  });

  it("enforces AD-5 multi-doctor foreign keys and AD-6 DB state transitions + active patient RLS", () => {
    expect(initSql).toMatch(
      /doctor_id uuid NOT NULL REFERENCES public\.profiles\(id\)/g,
    );
    for (const sql of [initSql, hardeningSql]) {
      expect(sql).toMatch(/guard_profile_update\(\)/);
      expect(sql).toMatch(/guard_slot_status_update\(\)/);
      expect(sql).toMatch(/guard_appointment_update\(\)/);
      expect(sql).toMatch(/guard_pharmacy_order_update\(\)/);
      expect(sql).toMatch(/guard_lab_order_update\(\)/);
      expect(sql).toMatch(/Invalid appointment status transition/);
      expect(sql).toMatch(/Invalid pharmacy order status transition/);
      expect(sql).toMatch(/Invalid lab order status transition/);
      expect(sql).toMatch(/Slot overlaps an existing slot for this doctor/);
      expect(sql).toMatch(/storage_path LIKE \('prescriptions\/' \|\| appointment_id::text \|\| '\/%'\)/);
      expect(sql).toMatch(
        /REVOKE EXECUTE ON FUNCTION public\.guard_profile_update\(\) FROM PUBLIC, anon, authenticated;/,
      );
    }
  });

  it("guards lab completion and freezes results in migration 0008", () => {
    expect(labCompletionSql).toMatch(
      /CREATE OR REPLACE FUNCTION public\.guard_lab_order_completion\(\)/,
    );
    expect(labCompletionSql).toMatch(
      /BEFORE INSERT OR UPDATE ON public\.lab_orders/,
    );
    expect(labCompletionSql).toMatch(
      /CREATE TRIGGER trg_guard_lab_order_completion/,
    );
    expect(labCompletionSql).toMatch(/NEW\.status = 'completed'/);
    expect(labCompletionSql).toMatch(/OLD\.status = 'completed'/);
    expect(labCompletionSql).toMatch(/NEW\.result_notes ~ '\[\^\[:space:\]\]'/);
    expect(labCompletionSql).toMatch(
      /NEW\.report_storage_path LIKE \('lab-reports\/' \|\| NEW\.id::text \|\| '\/%'\)/,
    );
    expect(labCompletionSql).toMatch(/btrim\(NEW\.report_file_name\) <> ''/);
    expect(labCompletionSql).toMatch(/btrim\(NEW\.report_mime_type\) <> ''/);
    expect(labCompletionSql).toMatch(
      /IF NOT v_has_result_notes AND NOT v_has_report THEN/,
    );
    expect(labCompletionSql).toMatch(
      /NEW\.status IS DISTINCT FROM OLD\.status/,
    );
    expect(labCompletionSql).toMatch(
      /NEW\.test_name IS DISTINCT FROM OLD\.test_name/,
    );
    expect(labCompletionSql).toMatch(
      /NEW\.clinical_notes IS DISTINCT FROM OLD\.clinical_notes/,
    );
    expect(labCompletionSql).toMatch(
      /NEW\.updated_by IS DISTINCT FROM OLD\.updated_by/,
    );
    expect(labCompletionSql).toMatch(
      /NEW\.result_notes IS DISTINCT FROM OLD\.result_notes/,
    );
    expect(labCompletionSql).toMatch(
      /NEW\.report_storage_path IS DISTINCT FROM OLD\.report_storage_path/,
    );
    expect(labCompletionSql).toMatch(
      /NEW\.report_file_name IS DISTINCT FROM OLD\.report_file_name/,
    );
    expect(labCompletionSql).toMatch(
      /NEW\.report_mime_type IS DISTINCT FROM OLD\.report_mime_type/,
    );
    expect(labCompletionSql).toMatch(/ERRCODE = 'P0001'/);
    expect(labCompletionSql.match(/RETURN NEW;/g)).toHaveLength(2);
    expect(labCompletionSql).toMatch(
      /REVOKE EXECUTE ON FUNCTION public\.guard_lab_order_completion\(\) FROM PUBLIC, anon, authenticated;/,
    );
    expect(labCompletionSql).toMatch(/^BEGIN;/m);
    expect(labCompletionSql).toMatch(/^COMMIT;/m);
  });
});
