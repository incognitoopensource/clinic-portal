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

  it("rejects invalid inputs before touching Supabase, supports FormData, and revalidates on unexpected row payload", async () => {
    const patientProfile = makeProfile({ id: PATIENT_ID, role: "patient" });
    const booked = makeAppointment({
      status: "scheduled",
      reason_for_visit: "FormData checkup",
      medical_history: null,
    });

    const rpc = vi.fn().mockResolvedValueOnce({ data: booked, error: null });
    const createClient = vi.fn().mockResolvedValue({ rpc });
    const revalidatePath = vi.fn();

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(patientProfile),
    }));
    vi.doMock("@/lib/supabase/server", () => ({ createClient }));
    vi.doMock("next/cache", () => ({ revalidatePath }));

    const { bookPatientSlotAction, cancelPatientAppointmentAction } =
      await import("@/lib/patient/actions");

    await expect(
      bookPatientSlotAction({
        slotId: "not-a-uuid",
        reasonForVisit: "Checkup",
      }),
    ).resolves.toEqual({
      ok: false,
      error: "Select a valid available slot.",
    });
    await expect(
      bookPatientSlotAction({
        slotId: SLOT_ID,
        reasonForVisit: "   ",
      }),
    ).resolves.toEqual({
      ok: false,
      error: "Please describe your reason for visit.",
    });
    await expect(
      cancelPatientAppointmentAction({ appointmentId: "not-a-uuid" }),
    ).resolves.toEqual({
      ok: false,
      error: "Select a valid appointment.",
    });
    expect(createClient).not.toHaveBeenCalled();

    const formData = new FormData();
    formData.set("slotId", SLOT_ID);
    formData.set("reasonForVisit", "  FormData checkup ");
    formData.set("medicalHistory", "  ");

    await expect(bookPatientSlotAction(formData)).resolves.toEqual({
      ok: true,
      data: booked,
    });
    expect(rpc).toHaveBeenCalledWith("book_appointment_slot", {
      p_slot_id: SLOT_ID,
      p_patient_id: PATIENT_ID,
      p_reason_for_visit: "FormData checkup",
      p_medical_history: null,
    });

    rpc.mockResolvedValueOnce({ data: { bad: true }, error: null });
    await expect(
      bookPatientSlotAction({
        slotId: SLOT_ID,
        reasonForVisit: "Follow-up",
      }),
    ).resolves.toEqual({
      ok: false,
      error: "The created appointment returned unexpected data.",
    });
    expect(revalidatePath).toHaveBeenCalledTimes(2);
  });
});

describe("PatientPortalPage server loader", () => {
  it("loads active doctors, available future slots, patient appointments, and missingSlotIds", async () => {
    const patientProfile = makeProfile({ id: PATIENT_ID, role: "patient" });
    const doctorProfile = makeProfile({ id: DOCTOR_ID, role: "doctor" });
    const openSlot = {
      id: SLOT_ID,
      doctor_id: DOCTOR_ID,
      starts_at: "2026-12-10T10:00:00Z",
      ends_at: "2026-12-10T10:30:00Z",
      status: "available",
      notes: null,
      created_by: DOCTOR_ID,
      created_at: "2026-12-02T00:00:00Z",
      updated_at: "2026-12-02T00:00:00Z",
    };
    const bookedSlotId = "44444444-4444-4444-8444-444444444442";
    const bookedSlot = {
      ...openSlot,
      id: bookedSlotId,
      status: "booked",
    };
    const appointment = makeAppointment({ slot_id: bookedSlotId });

    const doctorsQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [doctorProfile], error: null }),
    };
    const openSlotsQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      gt: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [openSlot], error: null }),
    };
    const referencedSlotsQuery = {
      select: vi.fn().mockReturnThis(),
      in: vi.fn().mockResolvedValue({ data: [bookedSlot], error: null }),
    };
    const appointmentsQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [appointment], error: null }),
    };

    const emptyPatientQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [], error: null }),
    };

    let slotCall = 0;
    const from = vi.fn((table: string) => {
      if (table === "profiles") return doctorsQuery;
      if (table === "slots") {
        slotCall += 1;
        return slotCall === 1 ? openSlotsQuery : referencedSlotsQuery;
      }
      if (table === "appointments") return appointmentsQuery;
      if (
        table === "appointment_attachments" ||
        table === "pharmacy_orders" ||
        table === "lab_orders"
      ) {
        return emptyPatientQuery;
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    vi.doMock("@/lib/auth/session", () => ({
      requireRole: vi.fn().mockResolvedValue(patientProfile),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({ from }),
    }));

    const { default: PatientPortalPage } = await import("@/app/patient/page");
    const element = await PatientPortalPage();

    expect(appointmentsQuery.eq).toHaveBeenCalledWith("patient_id", PATIENT_ID);
    expect(referencedSlotsQuery.in).toHaveBeenCalledWith("id", [bookedSlotId]);
    expect(element.props.patientName).toBe(patientProfile.full_name);
    expect(element.props.doctors).toEqual([doctorProfile]);
    expect(element.props.availableSlots).toEqual([openSlot]);
    expect(element.props.appointments).toEqual([appointment]);
    expect(element.props.appointmentSlots).toHaveLength(2);
    expect(element.props.loadError).toBeNull();
  });

  it("sets loadError when a Supabase query fails", async () => {
    const patientProfile = makeProfile({ id: PATIENT_ID, role: "patient" });

    const failingQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      gt: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi
        .fn()
        .mockResolvedValue({ data: null, error: { message: "db error" } }),
    };

    vi.doMock("@/lib/auth/session", () => ({
      requireRole: vi.fn().mockResolvedValue(patientProfile),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi
        .fn()
        .mockResolvedValue({ from: vi.fn().mockReturnValue(failingQuery) }),
    }));

    const { default: PatientPortalPage } = await import("@/app/patient/page");
    const element = await PatientPortalPage();

    expect(element.props.loadError).toBe(
      "Unable to load your patient portal data right now. Please refresh and try again.",
    );
  });
});
