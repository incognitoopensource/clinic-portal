import { afterEach, describe, expect, it, vi } from "vitest";
import {
  bookSlotInputSchema,
  cancelAppointmentInputSchema,
} from "@/lib/patient/schemas";
import {
  USER_ROLES,
  type Appointment,
  type Profile,
  type UserRole,
} from "@/lib/types/domain";

const PATIENT_ID = "33333333-3333-4333-8333-333333333333";
const DOCTOR_ID = "22222222-2222-4222-8222-222222222222";
const SLOT_ID = "44444444-4444-4444-8444-444444444441";
const APPOINTMENT_ID = "55555555-5555-4555-8555-555555555551";

const PATIENT_AUTH_ERROR = {
  ok: false,
  error: "Only active patients can perform this action.",
} as const;

function makeProfile(
  overrides: Partial<Profile> & { role?: UserRole } = {},
): Profile {
  const role = overrides.role ?? "patient";
  return {
    id: overrides.id ?? PATIENT_ID,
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

function makeAppointment(overrides: Partial<Appointment> = {}): Appointment {
  return {
    id: overrides.id ?? APPOINTMENT_ID,
    slot_id: overrides.slot_id ?? SLOT_ID,
    patient_id: overrides.patient_id ?? PATIENT_ID,
    doctor_id: overrides.doctor_id ?? DOCTOR_ID,
    status: overrides.status ?? "scheduled",
    reason_for_visit: overrides.reason_for_visit ?? "Annual checkup",
    medical_history: overrides.medical_history ?? null,
    doctor_observations: overrides.doctor_observations ?? null,
    booked_by: overrides.booked_by ?? PATIENT_ID,
    created_at: overrides.created_at ?? "2026-12-02T00:00:00Z",
    updated_at: overrides.updated_at ?? "2026-12-02T00:00:00Z",
  };
}

afterEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("patient booking Zod schemas", () => {
  it("validates and trims reasonForVisit and optional medicalHistory", () => {
    expect(
      bookSlotInputSchema.safeParse({
        slotId: SLOT_ID,
        reasonForVisit: "  Persistent cough  ",
        medicalHistory: "  Asthma  ",
      }),
    ).toEqual({
      success: true,
      data: {
        slotId: SLOT_ID,
        reasonForVisit: "Persistent cough",
        medicalHistory: "Asthma",
      },
    });

    const blankHistory = bookSlotInputSchema.safeParse({
      slotId: SLOT_ID,
      reasonForVisit: "Follow-up",
      medicalHistory: "   ",
    });
    expect(blankHistory).toEqual({
      success: true,
      data: {
        slotId: SLOT_ID,
        reasonForVisit: "Follow-up",
        medicalHistory: null,
      },
    });
  });

  it("rejects blank reasonForVisit, oversized strings, and malformed UUIDs", () => {
    expect(
      bookSlotInputSchema.safeParse({
        slotId: SLOT_ID,
        reasonForVisit: "   ",
      }).success,
    ).toBe(false);

    expect(
      bookSlotInputSchema.safeParse({
        slotId: SLOT_ID,
        reasonForVisit: "x".repeat(501),
      }).success,
    ).toBe(false);

    expect(
      bookSlotInputSchema.safeParse({
        slotId: SLOT_ID,
        reasonForVisit: "Headache",
        medicalHistory: "x".repeat(2001),
      }).success,
    ).toBe(false);

    expect(
      bookSlotInputSchema.safeParse({
        slotId: "bad-uuid",
        reasonForVisit: "Headache",
      }).success,
    ).toBe(false);

    expect(
      cancelAppointmentInputSchema.safeParse({ appointmentId: "bad-uuid" })
        .success,
    ).toBe(false);
    expect(
      cancelAppointmentInputSchema.safeParse({ appointmentId: APPOINTMENT_ID })
        .success,
    ).toBe(true);
  });
});

describe("requirePatientProfile", () => {
  it("allows active patients and rejects missing, inactive, or non-patient profiles", async () => {
    const getSessionProfile = vi.fn();
    vi.doMock("@/lib/auth/session", () => ({ getSessionProfile }));

    const { requirePatientProfile } = await import("@/lib/patient/guard");

    const activePatient = makeProfile({ role: "patient", status: "active" });
    getSessionProfile.mockResolvedValueOnce(activePatient);
    await expect(requirePatientProfile()).resolves.toEqual({
      ok: true,
      profile: activePatient,
    });

    getSessionProfile.mockResolvedValueOnce(null);
    await expect(requirePatientProfile()).resolves.toEqual(PATIENT_AUTH_ERROR);

    getSessionProfile.mockResolvedValueOnce(
      makeProfile({ role: "patient", status: "inactive" }),
    );
    await expect(requirePatientProfile()).resolves.toEqual(PATIENT_AUTH_ERROR);

    for (const role of USER_ROLES.filter((r) => r !== "patient")) {
      getSessionProfile.mockResolvedValueOnce(makeProfile({ role }));
      await expect(requirePatientProfile()).resolves.toEqual(
        PATIENT_AUTH_ERROR,
      );
    }
  });
});

describe("patient booking and cancellation Server Actions", () => {
  it("rejects non-patient callers before touching Supabase", async () => {
    const createClient = vi.fn();
    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi
        .fn()
        .mockResolvedValue(makeProfile({ role: "doctor" })),
    }));
    vi.doMock("@/lib/supabase/server", () => ({ createClient }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { bookPatientSlotAction, cancelPatientAppointmentAction } =
      await import("@/lib/patient/actions");

    await expect(
      bookPatientSlotAction({
        slotId: SLOT_ID,
        reasonForVisit: "Checkup",
      }),
    ).resolves.toEqual(PATIENT_AUTH_ERROR);
    await expect(
      cancelPatientAppointmentAction({ appointmentId: APPOINTMENT_ID }),
    ).resolves.toEqual(PATIENT_AUTH_ERROR);
    expect(createClient).not.toHaveBeenCalled();
  });

  it("books atomically via book_appointment_slot RPC and maps conflict/unavailable errors", async () => {
    const patientProfile = makeProfile({ id: PATIENT_ID, role: "patient" });
    const booked = makeAppointment({
      status: "scheduled",
      reason_for_visit: "Fever and cough",
      medical_history: "No allergies",
    });

    const rpc = vi.fn().mockResolvedValueOnce({ data: booked, error: null });
    const revalidatePath = vi.fn();

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(patientProfile),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({ rpc }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath }));

    const { bookPatientSlotAction } = await import("@/lib/patient/actions");

    await expect(
      bookPatientSlotAction({
        slotId: SLOT_ID,
        reasonForVisit: "  Fever and cough ",
        medicalHistory: " No allergies ",
      }),
    ).resolves.toEqual({ ok: true, data: booked });

    expect(rpc).toHaveBeenCalledWith("book_appointment_slot", {
      p_slot_id: SLOT_ID,
      p_patient_id: PATIENT_ID,
      p_reason_for_visit: "Fever and cough",
      p_medical_history: "No allergies",
    });
    expect(revalidatePath).toHaveBeenCalledWith("/patient");

    const errorCases: Array<{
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
        expected: "That slot has already passed. Choose an upcoming slot.",
      },
      {
        error: {
          code: "P0001",
          message: "Assigned doctor is not active",
        },
        expected:
          "This slot's doctor is no longer active. Choose another slot.",
      },
      {
        error: { code: "23505", message: "duplicate key value" },
        expected:
          "Another booking just took that slot. Refresh and choose another slot.",
      },
      {
        error: { code: "P0002", message: "Slot not found" },
        expected:
          "That slot no longer exists. Refresh and choose another slot.",
      },
      {
        error: { code: "42501", message: "permission denied" },
        expected: "Only active patients can perform this action.",
      },
      {
        error: { code: "22023", message: "invalid parameter" },
        expected: "Selected slot or patient profile is invalid.",
      },
    ];

    for (const { error, expected } of errorCases) {
      rpc.mockResolvedValueOnce({ data: null, error });
      await expect(
        bookPatientSlotAction({
          slotId: SLOT_ID,
          reasonForVisit: "Follow-up",
        }),
      ).resolves.toEqual({ ok: false, error: expected });
    }
  });

  it("cancels only caller-owned scheduled appointments and handles non-scheduled/unowned failures", async () => {
    const patientProfile = makeProfile({ id: PATIENT_ID, role: "patient" });
    const cancelled = makeAppointment({ status: "cancelled" });

    const maybeSingle = vi.fn();
    const select = vi.fn().mockReturnValue({ maybeSingle });
    const statusEq = vi.fn().mockReturnValue({ select });
    const patientEq = vi.fn().mockReturnValue({ eq: statusEq });
    const idEq = vi.fn().mockReturnValue({ eq: patientEq });
    const update = vi.fn().mockReturnValue({ eq: idEq });
    const from = vi.fn().mockReturnValue({ update });
    const revalidatePath = vi.fn();

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(patientProfile),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({ from }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath }));

    const { cancelPatientAppointmentAction } = await import(
      "@/lib/patient/actions"
    );

    maybeSingle.mockResolvedValueOnce({ data: cancelled, error: null });
    await expect(
      cancelPatientAppointmentAction({ appointmentId: APPOINTMENT_ID }),
    ).resolves.toEqual({ ok: true, data: cancelled });

    expect(from).toHaveBeenCalledWith("appointments");
    expect(update).toHaveBeenCalledWith({ status: "cancelled" });
    expect(idEq).toHaveBeenCalledWith("id", APPOINTMENT_ID);
    expect(patientEq).toHaveBeenCalledWith("patient_id", PATIENT_ID);
    expect(statusEq).toHaveBeenCalledWith("status", "scheduled");
    expect(revalidatePath).toHaveBeenCalledWith("/patient");

    maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    await expect(
      cancelPatientAppointmentAction({ appointmentId: APPOINTMENT_ID }),
    ).resolves.toEqual({
      ok: false,
      error:
        "Only your scheduled appointments can be cancelled. Refresh and try again.",
    });

    maybeSingle.mockResolvedValueOnce({
      data: null,
      error: { code: "P0001", message: "Invalid appointment status transition" },
    });
    await expect(
      cancelPatientAppointmentAction({ appointmentId: APPOINTMENT_ID }),
    ).resolves.toEqual({
      ok: false,
      error: "Only scheduled appointments can be cancelled.",
    });
  });
});
