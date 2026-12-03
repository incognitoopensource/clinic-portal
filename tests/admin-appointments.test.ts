import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assignAppointmentSchema,
  cancelAppointmentSchema,
  rescheduleAppointmentSchema,
} from "@/lib/admin/schemas";
import {
  buildAppointmentListItems,
  filterAppointmentItems,
  getActiveDoctors,
  getActivePatients,
  getAppointmentStatusCounts,
  getAvailableSlotsForDoctor,
  getDoctorDirectory,
  sortAppointmentItems,
} from "@/lib/admin/appointments";
import {
  USER_ROLES,
  type Appointment,
  type Profile,
  type Slot,
  type UserRole,
} from "@/lib/types/domain";

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const DOCTOR_ID = "22222222-2222-4222-8222-222222222222";
const SECOND_DOCTOR_ID = "22222222-2222-4222-8222-222222222223";
const PATIENT_ID = "33333333-3333-4333-8333-333333333333";
const SECOND_PATIENT_ID = "33333333-3333-4333-8333-333333333334";
const SLOT_ID = "44444444-4444-4444-8444-444444444441";
const SECOND_SLOT_ID = "44444444-4444-4444-8444-444444444442";
const THIRD_SLOT_ID = "44444444-4444-4444-8444-444444444443";
const FOURTH_SLOT_ID = "44444444-4444-4444-8444-444444444444";
const APPOINTMENT_ID = "55555555-5555-4555-8555-555555555551";
const SECOND_APPOINTMENT_ID = "55555555-5555-4555-8555-555555555552";
const THIRD_APPOINTMENT_ID = "55555555-5555-4555-8555-555555555553";

const ADMIN_AUTH_ERROR = {
  ok: false,
  error: "Only active clinic admins can perform this action.",
} as const;

function makeProfile(
  overrides: Partial<Profile> & { role?: UserRole } = {},
): Profile {
  const role = overrides.role ?? "admin";
  return {
    id: overrides.id ?? ADMIN_ID,
    email: overrides.email ?? `${role}@clinic.local`,
    full_name: overrides.full_name ?? `Test ${role}`,
    role,
    status: overrides.status ?? "active",
    specialty:
      overrides.specialty !== undefined
        ? overrides.specialty
        : role === "doctor"
          ? "General Medicine"
          : null,
    phone: overrides.phone ?? null,
    created_at: "2026-12-02T00:00:00Z",
    updated_at: "2026-12-02T00:00:00Z",
  };
}

function makeSlot(overrides: Partial<Slot> = {}): Slot {
  return {
    id: overrides.id ?? SLOT_ID,
    doctor_id: overrides.doctor_id ?? DOCTOR_ID,
    starts_at: overrides.starts_at ?? "2099-06-15T09:00:00.000Z",
    ends_at: overrides.ends_at ?? "2099-06-15T09:30:00.000Z",
    status: overrides.status ?? "available",
    notes: overrides.notes ?? null,
    created_by: overrides.created_by ?? ADMIN_ID,
    created_at: "2026-12-02T00:00:00Z",
    updated_at: "2026-12-02T00:00:00Z",
  };
}

function makeAppointment(overrides: Partial<Appointment> = {}): Appointment {
  return {
    id: overrides.id ?? APPOINTMENT_ID,
    slot_id: overrides.slot_id ?? SLOT_ID,
    patient_id: overrides.patient_id ?? PATIENT_ID,
    doctor_id: overrides.doctor_id ?? DOCTOR_ID,
    status: overrides.status ?? "scheduled",
    reason_for_visit: overrides.reason_for_visit ?? null,
    medical_history: overrides.medical_history ?? null,
    doctor_observations: overrides.doctor_observations ?? null,
    booked_by: overrides.booked_by ?? ADMIN_ID,
    created_at: overrides.created_at ?? "2026-12-02T00:00:00Z",
    updated_at: overrides.updated_at ?? "2026-12-02T00:00:00Z",
  };
}

afterEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("appointment Zod schemas", () => {
  it("trims the optional reception note and rejects malformed ids or long notes", () => {
    expect(
      assignAppointmentSchema.safeParse({
        slotId: SLOT_ID,
        patientId: PATIENT_ID,
        note: "  Walk-in follow-up  ",
      }),
    ).toEqual({
      success: true,
      data: {
        slotId: SLOT_ID,
        patientId: PATIENT_ID,
        note: "Walk-in follow-up",
      },
    });

    const blankNote = assignAppointmentSchema.safeParse({
      slotId: SLOT_ID,
      patientId: PATIENT_ID,
      note: "   ",
    });
    expect(blankNote.success).toBe(true);
    if (blankNote.success) {
      expect(blankNote.data.note).toBeNull();
    }

    expect(
      assignAppointmentSchema.safeParse({
        slotId: SLOT_ID,
        patientId: PATIENT_ID,
        note: "x".repeat(501),
      }).success,
    ).toBe(false);

    expect(
      assignAppointmentSchema.safeParse({
        slotId: "not-a-uuid",
        patientId: PATIENT_ID,
      }).success,
    ).toBe(false);

    expect(cancelAppointmentSchema.safeParse({ appointmentId: "bad" }).success).toBe(
      false,
    );
    expect(
      cancelAppointmentSchema.safeParse({ appointmentId: APPOINTMENT_ID }).success,
    ).toBe(true);

    expect(
      rescheduleAppointmentSchema.safeParse({
        appointmentId: APPOINTMENT_ID,
        slotId: SLOT_ID,
      }).success,
    ).toBe(true);
    expect(
      rescheduleAppointmentSchema.safeParse({
        appointmentId: APPOINTMENT_ID,
        slotId: "bad",
      }).success,
    ).toBe(false);
  });
});

describe("appointment list helpers", () => {
  const slots = [
    makeSlot({
      id: SLOT_ID,
      doctor_id: DOCTOR_ID,
      starts_at: "2099-06-15T09:00:00.000Z",
      ends_at: "2099-06-15T09:30:00.000Z",
      status: "booked",
    }),
    makeSlot({
      id: SECOND_SLOT_ID,
      doctor_id: DOCTOR_ID,
      starts_at: "2099-06-15T10:00:00.000Z",
      ends_at: "2099-06-15T10:30:00.000Z",
      status: "booked",
    }),
    makeSlot({
      id: THIRD_SLOT_ID,
      doctor_id: SECOND_DOCTOR_ID,
      starts_at: "2099-06-16T09:00:00.000Z",
      ends_at: "2099-06-16T09:30:00.000Z",
      status: "booked",
    }),
  ];

  const appointments = [
    makeAppointment({
      id: APPOINTMENT_ID,
      slot_id: SLOT_ID,
      doctor_id: DOCTOR_ID,
      patient_id: PATIENT_ID,
      status: "scheduled",
    }),
    makeAppointment({
      id: SECOND_APPOINTMENT_ID,
      slot_id: SECOND_SLOT_ID,
      doctor_id: DOCTOR_ID,
      patient_id: SECOND_PATIENT_ID,
      status: "cancelled",
    }),
    makeAppointment({
      id: THIRD_APPOINTMENT_ID,
      slot_id: THIRD_SLOT_ID,
      doctor_id: SECOND_DOCTOR_ID,
      patient_id: SECOND_PATIENT_ID,
      status: "in_progress",
    }),
  ];

  const entries = buildAppointmentListItems(appointments, slots);

  it("joins appointments to slots and counts statuses", () => {
    expect(entries).toHaveLength(3);
    expect(entries[0]?.slot?.id).toBe(SLOT_ID);
    expect(getAppointmentStatusCounts(entries)).toEqual({
      scheduled: 1,
      in_progress: 1,
      completed: 0,
      cancelled: 1,
    });
  });

  it("filters by doctor, local date, and status", () => {
    expect(
      filterAppointmentItems(
        entries,
        { doctorId: SECOND_DOCTOR_ID, date: "", status: "all" },
        false,
      ).map((entry) => entry.appointment.id),
    ).toEqual([THIRD_APPOINTMENT_ID]);

    expect(
      filterAppointmentItems(
        entries,
        { doctorId: "all", date: "2099-06-15", status: "all" },
        false,
      ).map((entry) => entry.appointment.id),
    ).toEqual([APPOINTMENT_ID, SECOND_APPOINTMENT_ID]);

    expect(
      filterAppointmentItems(
        entries,
        { doctorId: "all", date: "", status: "cancelled" },
        false,
      ).map((entry) => entry.appointment.id),
    ).toEqual([SECOND_APPOINTMENT_ID]);

    // A date filter cannot match an appointment whose slot row is missing.
    const missingSlotEntries = buildAppointmentListItems(
      [makeAppointment({ id: FOURTH_SLOT_ID, slot_id: FOURTH_SLOT_ID })],
      [],
    );
    expect(
      filterAppointmentItems(
        missingSlotEntries,
        { doctorId: "all", date: "2099-06-15", status: "all" },
        false,
      ),
    ).toEqual([]);
  });

  it("sorts chronologically and pushes slot-less appointments last", () => {
    const unsorted = [
      { appointment: appointments[2]!, slot: slots[2]! },
      { appointment: appointments[0]!, slot: slots[0]! },
    ];
    expect(
      sortAppointmentItems(unsorted).map((entry) => entry.appointment.id),
    ).toEqual([APPOINTMENT_ID, THIRD_APPOINTMENT_ID]);

    const withMissing = [
      ...unsorted,
      {
        appointment: makeAppointment({
          id: FOURTH_SLOT_ID,
          slot_id: FOURTH_SLOT_ID,
        }),
        slot: null,
      },
    ];
    expect(
      sortAppointmentItems(withMissing).at(-1)?.appointment.id,
    ).toBe(FOURTH_SLOT_ID);
  });

  it("offers only available future slots for the selected doctor", () => {
    const now = Date.parse("2099-06-14T00:00:00.000Z");
    const pickerSlots = [
      makeSlot({ id: SLOT_ID, doctor_id: DOCTOR_ID, status: "available" }),
      makeSlot({
        id: SECOND_SLOT_ID,
        doctor_id: DOCTOR_ID,
        status: "blocked",
      }),
      makeSlot({
        id: THIRD_SLOT_ID,
        doctor_id: DOCTOR_ID,
        starts_at: "2099-06-13T09:00:00.000Z",
        ends_at: "2099-06-13T09:30:00.000Z",
        status: "available",
      }),
      makeSlot({ id: FOURTH_SLOT_ID, doctor_id: SECOND_DOCTOR_ID }),
    ];

    expect(
      getAvailableSlotsForDoctor(pickerSlots, DOCTOR_ID, now).map(
        (slot) => slot.id,
      ),
    ).toEqual([SLOT_ID]);
    expect(getAvailableSlotsForDoctor(pickerSlots, "")).toEqual([]);
  });

  it("derives active patients and a labelable doctor directory", () => {
    const profiles = [
      makeProfile({ id: DOCTOR_ID, role: "doctor", full_name: "Dr. Beta" }),
      makeProfile({
        id: SECOND_DOCTOR_ID,
        role: "doctor",
        full_name: "Dr. Alpha",
        status: "inactive",
      }),
      makeProfile({ id: PATIENT_ID, role: "patient", full_name: "Zara" }),
      makeProfile({
        id: SECOND_PATIENT_ID,
        role: "patient",
        full_name: "Amit",
        status: "inactive",
      }),
      makeProfile({ id: ADMIN_ID, role: "admin", full_name: "Admin" }),
    ];

    expect(getActivePatients(profiles).map((profile) => profile.full_name)).toEqual([
      "Zara",
    ]);
    expect(getActiveDoctors(profiles).map((profile) => profile.id)).toEqual([
      DOCTOR_ID,
    ]);
    expect(
      getDoctorDirectory(profiles, [SECOND_DOCTOR_ID]).map(
        (profile) => profile.id,
      ),
    ).toEqual([SECOND_DOCTOR_ID, DOCTOR_ID]);
  });
});

describe("appointment Server Actions", () => {
  it("rejects unauthenticated and non-admin callers before any DB call", async () => {
    const nonAdminProfiles: Array<Profile | null> = [
      null,
      ...USER_ROLES.filter((role) => role !== "admin").map((role) =>
        makeProfile({ role, id: PATIENT_ID }),
      ),
      makeProfile({ role: "admin", status: "inactive", id: ADMIN_ID }),
    ];

    for (const callerProfile of nonAdminProfiles) {
      vi.resetModules();
      const createClientMock = vi.fn();
      vi.doMock("@/lib/auth/session", () => ({
        getSessionProfile: vi.fn().mockResolvedValue(callerProfile),
      }));
      vi.doMock("@/lib/supabase/server", () => ({
        createClient: createClientMock,
      }));
      vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

      const {
        assignAppointmentAction,
        cancelAppointmentAction,
        rescheduleAppointmentAction,
      } = await import("@/lib/admin/appointment-actions");

      await expect(
        assignAppointmentAction({ slotId: SLOT_ID, patientId: PATIENT_ID }),
      ).resolves.toEqual(ADMIN_AUTH_ERROR);
      await expect(
        cancelAppointmentAction({ appointmentId: APPOINTMENT_ID }),
      ).resolves.toEqual(ADMIN_AUTH_ERROR);
      await expect(
        rescheduleAppointmentAction({
          appointmentId: APPOINTMENT_ID,
          slotId: SLOT_ID,
        }),
      ).resolves.toEqual(ADMIN_AUTH_ERROR);

      expect(createClientMock).not.toHaveBeenCalled();
    }
  });

  it("assigns through book_appointment_slot with the reception note and maps RPC errors", async () => {
    const adminProfile = makeProfile({ id: ADMIN_ID, role: "admin" });
    const created = makeAppointment({
      id: APPOINTMENT_ID,
      slot_id: SLOT_ID,
      patient_id: PATIENT_ID,
      doctor_id: DOCTOR_ID,
      status: "scheduled",
      reason_for_visit: "Follow-up",
    });

    const rpc = vi.fn();
    const from = vi.fn();
    const revalidatePath = vi.fn();

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(adminProfile),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({ rpc, from }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath }));

    const { assignAppointmentAction } = await import(
      "@/lib/admin/appointment-actions"
    );

    rpc.mockResolvedValueOnce({ data: created, error: null });
    await expect(
      assignAppointmentAction({
        slotId: SLOT_ID,
        patientId: PATIENT_ID,
        note: "  Follow-up  ",
      }),
    ).resolves.toEqual({ ok: true, data: created });

    expect(rpc).toHaveBeenCalledWith("book_appointment_slot", {
      p_slot_id: SLOT_ID,
      p_patient_id: PATIENT_ID,
      p_reason_for_visit: "Follow-up",
      p_medical_history: null,
    });
    expect(from).not.toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledWith("/admin/appointments");

    // PostgREST may surface a composite return as a one-row array.
    rpc.mockResolvedValueOnce({ data: [created], error: null });
    await expect(
      assignAppointmentAction({ slotId: SLOT_ID, patientId: PATIENT_ID }),
    ).resolves.toEqual({ ok: true, data: created });

    const mappings: Array<{
      error: { code: string; message: string };
      expected: string;
    }> = [
      {
        error: {
          code: "P0001",
          message: "Slot is not available for booking",
        },
        expected:
          "That slot is no longer available. Refresh and choose another slot.",
      },
      {
        error: {
          code: "P0001",
          message: "Cannot book an expired slot",
        },
        expected: "That slot has already started. Choose another future slot.",
      },
      {
        error: {
          code: "22023",
          message: "Target patient profile not found or inactive",
        },
        expected: "Select an active patient before assigning this slot.",
      },
      {
        error: { code: "23505", message: "duplicate key value" },
        expected:
          "Another booking just took that slot. Refresh the appointment list and choose another slot.",
      },
      {
        error: { code: "P0002", message: "Slot not found" },
        expected:
          "That slot no longer exists. Refresh the appointment list and choose another slot.",
      },
    ];

    for (const { error, expected } of mappings) {
      rpc.mockResolvedValueOnce({ data: null, error });
      await expect(
        assignAppointmentAction({ slotId: SLOT_ID, patientId: PATIENT_ID }),
      ).resolves.toEqual({ ok: false, error: expected });
    }
  });

  it("cancels with a single scheduled-status compare-and-set", async () => {
    const adminProfile = makeProfile({ id: ADMIN_ID, role: "admin" });
    const cancelled = makeAppointment({ status: "cancelled" });

    const maybeSingle = vi.fn();
    const select = vi.fn().mockReturnValue({ maybeSingle });
    const statusEq = vi.fn().mockReturnValue({ select });
    const idEq = vi.fn().mockReturnValue({ eq: statusEq });
    const update = vi.fn().mockReturnValue({ eq: idEq });
    const from = vi.fn().mockReturnValue({ update });
    const revalidatePath = vi.fn();

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(adminProfile),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({ from }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath }));

    const { cancelAppointmentAction } = await import(
      "@/lib/admin/appointment-actions"
    );

    maybeSingle.mockResolvedValueOnce({ data: cancelled, error: null });
    await expect(
      cancelAppointmentAction({ appointmentId: APPOINTMENT_ID }),
    ).resolves.toEqual({ ok: true, data: cancelled });

    expect(update).toHaveBeenCalledWith({ status: "cancelled" });
    expect(idEq).toHaveBeenCalledWith("id", APPOINTMENT_ID);
    expect(statusEq).toHaveBeenCalledWith("status", "scheduled");
    expect(revalidatePath).toHaveBeenCalledWith("/admin/appointments");

    maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    await expect(
      cancelAppointmentAction({ appointmentId: APPOINTMENT_ID }),
    ).resolves.toEqual({
      ok: false,
      error:
        "Only scheduled appointments can be cancelled from reception. Refresh the appointment list and try again.",
    });

    maybeSingle.mockResolvedValueOnce({
      data: null,
      error: {
        code: "P0001",
        message: "Invalid appointment status transition",
      },
    });
    await expect(
      cancelAppointmentAction({ appointmentId: APPOINTMENT_ID }),
    ).resolves.toEqual({
      ok: false,
      error: "Only scheduled appointments can be cancelled from reception.",
    });
  });

  it("reschedules through the atomic RPC and maps same-doctor validation errors", async () => {
    const adminProfile = makeProfile({ id: ADMIN_ID, role: "admin" });
    const rescheduled = makeAppointment({
      status: "scheduled",
      slot_id: SECOND_SLOT_ID,
    });

    const rpc = vi.fn();
    const from = vi.fn();
    const revalidatePath = vi.fn();

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(adminProfile),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({ rpc, from }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath }));

    const { rescheduleAppointmentAction } = await import(
      "@/lib/admin/appointment-actions"
    );

    rpc.mockResolvedValueOnce({ data: rescheduled, error: null });
    await expect(
      rescheduleAppointmentAction({
        appointmentId: APPOINTMENT_ID,
        slotId: SECOND_SLOT_ID,
      }),
    ).resolves.toEqual({ ok: true, data: rescheduled });

    expect(rpc).toHaveBeenCalledWith("reschedule_appointment_slot", {
      p_appointment_id: APPOINTMENT_ID,
      p_slot_id: SECOND_SLOT_ID,
    });
    expect(from).not.toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledWith("/admin/slots");
    expect(revalidatePath).toHaveBeenCalledWith("/admin");

    const mappings: Array<{
      error: { code: string; message: string };
      expected: string;
    }> = [
      {
        error: {
          code: "22023",
          message: "Target slot belongs to a different doctor",
        },
        expected: "Choose an available slot for the appointment's own doctor.",
      },
      {
        error: {
          code: "22023",
          message: "Select a different slot to reschedule this appointment",
        },
        expected: "Select a different slot to reschedule this appointment.",
      },
      {
        error: {
          code: "P0001",
          message: "Only scheduled appointments can be rescheduled",
        },
        expected: "Only scheduled appointments can be rescheduled.",
      },
      {
        error: {
          code: "P0001",
          message: "Target slot is no longer available",
        },
        expected:
          "That slot is no longer available. Refresh and choose another slot.",
      },
      {
        error: {
          code: "P0001",
          message: "Cannot reschedule into a slot that has already started",
        },
        expected: "That slot has already started. Choose another future slot.",
      },
      {
        error: { code: "P0002", message: "Target slot not found" },
        expected:
          "The appointment or target slot no longer exists. Refresh and try again.",
      },
    ];

    for (const { error, expected } of mappings) {
      rpc.mockResolvedValueOnce({ data: null, error });
      await expect(
        rescheduleAppointmentAction({
          appointmentId: APPOINTMENT_ID,
          slotId: SECOND_SLOT_ID,
        }),
      ).resolves.toEqual({ ok: false, error: expected });
    }
  });
});

describe("0006 appointment coordination migration", () => {
  const sql = readFileSync(
    path.resolve(
      process.cwd(),
      "supabase/migrations/0006_appointment_coordination.sql",
    ),
    "utf8",
  );
  const pageSource = readFileSync(
    path.resolve(process.cwd(), "src/app/admin/appointments/page.tsx"),
    "utf8",
  );

  it("adds an admin-only transactional reschedule RPC with slot locks and same-doctor validation", () => {
    expect(sql).toMatch(
      /CREATE OR REPLACE FUNCTION public\.reschedule_appointment_slot\(\s*p_appointment_id uuid,\s*p_slot_id uuid\s*\)/i,
    );
    expect(sql).toMatch(/RETURNS public\.appointments/);
    expect(sql).toMatch(/FOR UPDATE;/);
    expect(sql).toMatch(/v_appointment\.status <> 'scheduled'/);
    expect(sql).toMatch(
      /v_target_slot\.doctor_id <> v_appointment\.doctor_id/,
    );
    expect(sql).toMatch(/v_target_slot\.status <> 'available'/);
    expect(sql).toMatch(/v_target_slot\.starts_at <= now\(\)/);
    expect(sql).toMatch(/SET slot_id = v_target_slot\.id/);
    expect(sql).toMatch(/v_caller_role IS DISTINCT FROM 'admin'/);
    expect(sql).toMatch(/v_caller_status IS DISTINCT FROM 'active'/);
    expect(sql).toMatch(/SET search_path = ''/);
  });

  it("keeps slot_id immutable except while the transaction-local flag is on", () => {
    expect(sql).toMatch(
      /current_setting\('app\.allow_appointment_reschedule', true\)/,
    );
    expect(sql).toMatch(
      /NEW\.slot_id IS DISTINCT FROM OLD\.slot_id AND NOT v_reschedule_allowed/,
    );
    expect(sql).toMatch(
      /PERFORM set_config\('app\.allow_appointment_reschedule', 'on', true\)/,
    );
    expect(sql).toMatch(
      /PERFORM set_config\('app\.allow_appointment_reschedule', 'off', true\)/,
    );
    expect(sql).toMatch(/NEW\.doctor_id IS DISTINCT FROM OLD\.doctor_id/);
    expect(sql).toMatch(
      /AFTER UPDATE OF slot_id ON public\.appointments/,
    );
    expect(sql).toMatch(/SET status = 'available'/);
  });

  it("restricts execution to authenticated and service_role callers", () => {
    expect(sql).toMatch(
      /REVOKE EXECUTE ON FUNCTION public\.reschedule_appointment_slot\(uuid, uuid\)\s+FROM PUBLIC, anon;/,
    );
    expect(sql).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.reschedule_appointment_slot\(uuid, uuid\)\s+TO authenticated, service_role;/,
    );
  });

  it("guards the new admin page with requireRole(['admin'])", () => {
    expect(pageSource).toMatch(/requireRole\(\s*\[\s*["']admin["']\s*\]\s*\)/);
  });
});
