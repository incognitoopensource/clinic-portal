import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createDoctorSlotsSchema,
  slotMutationSchema,
  updateStaffProfileSchema,
} from "@/lib/admin/schemas";
import {
  findOverlappingSlotWindow,
  generateSlotWindows,
  hasTimeRangeOverlap,
} from "@/lib/admin/slots";
import {
  USER_ROLES,
  type Profile,
  type Slot,
  type UserRole,
} from "@/lib/types/domain";

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const DOCTOR_ID = "22222222-2222-4222-8222-222222222222";
const PATIENT_ID = "33333333-3333-4333-8333-333333333333";
const SLOT_ID = "44444444-4444-4444-8444-444444444444";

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

function collectFilesRecursively(dirPath: string): string[] {
  const entries = readdirSync(dirPath);
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry);
    if (statSync(fullPath).isDirectory()) {
      files.push(...collectFilesRecursively(fullPath));
    } else if (fullPath.endsWith(".ts") || fullPath.endsWith(".tsx")) {
      files.push(fullPath);
    }
  }
  return files;
}

afterEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("admin Zod schemas", () => {
  it("validates staff role update payloads and normalizes blank specialty to null", () => {
    expect(
      updateStaffProfileSchema.safeParse({
        profileId: PATIENT_ID,
        role: "doctor",
        status: "active",
        specialty: "   ",
      }),
    ).toEqual({
      success: true,
      data: {
        profileId: PATIENT_ID,
        role: "doctor",
        status: "active",
        specialty: null,
      },
    });

    // An absent `specialty` must survive as `undefined` ("leave unchanged"),
    // never widen to `null` ("clear it").
    const absentSpecialty = updateStaffProfileSchema.safeParse({
      profileId: PATIENT_ID,
      role: "doctor",
      status: "active",
    });
    expect(absentSpecialty.success).toBe(true);
    if (absentSpecialty.success) {
      expect(absentSpecialty.data.specialty).toBeUndefined();
    }

    expect(
      updateStaffProfileSchema.safeParse({
        profileId: "not-a-uuid",
        role: "doctor",
        status: "active",
      }).success,
    ).toBe(false);

    expect(
      updateStaffProfileSchema.safeParse({
        profileId: PATIENT_ID,
        role: "superadmin",
        status: "active",
      }).success,
    ).toBe(false);
  });

  it("validates createDoctorSlotsSchema for single and interval modes", () => {
    expect(
      createDoctorSlotsSchema.safeParse({
        doctorId: DOCTOR_ID,
        date: "2099-06-15",
        startTime: "09:00",
        endTime: "10:30",
        mode: "interval",
        intervalMinutes: 30,
        timezoneOffsetMinutes: -330,
        notes: "  Morning OPD  ",
      }).success,
    ).toBe(true);

    expect(
      createDoctorSlotsSchema.safeParse({
        doctorId: DOCTOR_ID,
        date: "2099-06-15",
        startTime: "09:00",
        endTime: "10:00",
        mode: "single",
        timezoneOffsetMinutes: 0,
      }).success,
    ).toBe(true);

    // A missing timezone offset is an error, never a silent UTC write.
    const missingOffset = createDoctorSlotsSchema.safeParse({
      doctorId: DOCTOR_ID,
      date: "2099-06-15",
      startTime: "09:00",
      endTime: "10:00",
      mode: "single",
    });
    expect(missingOffset.success).toBe(false);
    if (!missingOffset.success) {
      expect(missingOffset.error.issues[0]?.message).toBe(
        "Timezone offset is required.",
      );
    }

    expect(
      createDoctorSlotsSchema.safeParse({
        doctorId: DOCTOR_ID,
        date: "2099-02-30",
        startTime: "09:00",
        endTime: "10:00",
        mode: "single",
        timezoneOffsetMinutes: 0,
      }).success,
    ).toBe(false);

    expect(
      createDoctorSlotsSchema.safeParse({
        doctorId: DOCTOR_ID,
        date: "2099-06-15",
        startTime: "09:00",
        endTime: "10:00",
        mode: "interval",
        timezoneOffsetMinutes: 0,
      }).success,
    ).toBe(false);

    expect(
      createDoctorSlotsSchema.safeParse({
        doctorId: DOCTOR_ID,
        date: "2099-06-15",
        startTime: "09:00",
        endTime: "10:00",
        mode: "interval",
        intervalMinutes: 25,
        timezoneOffsetMinutes: 0,
      }).success,
    ).toBe(false);

    expect(slotMutationSchema.safeParse({ slotId: SLOT_ID }).success).toBe(
      true,
    );
    expect(slotMutationSchema.safeParse({ slotId: "bad" }).success).toBe(false);
  });
});

describe("generateSlotWindows() and overlap helpers", () => {
  const fixedNow = new Date("2026-12-02T00:00:00.000Z");

  it("generates contiguous UTC intervals and converts timezoneOffsetMinutes accurately", () => {
    const utcResult = generateSlotWindows({
      date: "2026-12-10",
      startTime: "09:00",
      endTime: "10:30",
      mode: "interval",
      intervalMinutes: 30,
      timezoneOffsetMinutes: 0,
      now: fixedNow,
    });

    expect(utcResult).toEqual({
      ok: true,
      data: [
        {
          startsAt: "2026-12-10T09:00:00.000Z",
          endsAt: "2026-12-10T09:30:00.000Z",
        },
        {
          startsAt: "2026-12-10T09:30:00.000Z",
          endsAt: "2026-12-10T10:00:00.000Z",
        },
        {
          startsAt: "2026-12-10T10:00:00.000Z",
          endsAt: "2026-12-10T10:30:00.000Z",
        },
      ],
    });

    // UTC+5:30 => getTimezoneOffset() = -330 => 09:00 local = 03:30 UTC
    const istSingleResult = generateSlotWindows({
      date: "2026-12-10",
      startTime: "09:00",
      endTime: "09:45",
      mode: "single",
      timezoneOffsetMinutes: -330,
      now: fixedNow,
    });

    expect(istSingleResult).toEqual({
      ok: true,
      data: [
        {
          startsAt: "2026-12-10T03:30:00.000Z",
          endsAt: "2026-12-10T04:15:00.000Z",
        },
      ],
    });
  });

  it("rejects end <= start, past windows, zero-slot ranges, and non-divisible ranges", () => {
    expect(
      generateSlotWindows({
        date: "2026-12-10",
        startTime: "10:00",
        endTime: "09:30",
        mode: "single",
        timezoneOffsetMinutes: 0,
        now: fixedNow,
      }),
    ).toEqual({ ok: false, error: "End time must be after start time." });

    expect(
      generateSlotWindows({
        date: "2026-12-01",
        startTime: "09:00",
        endTime: "09:30",
        mode: "single",
        timezoneOffsetMinutes: 0,
        now: fixedNow,
      }),
    ).toEqual({ ok: false, error: "Slot start time must be in the future." });

    expect(
      generateSlotWindows({
        date: "2026-12-10",
        startTime: "09:00",
        endTime: "09:15",
        mode: "interval",
        intervalMinutes: 30,
        timezoneOffsetMinutes: 0,
        now: fixedNow,
      }),
    ).toEqual({
      ok: false,
      error: "Time range is shorter than the selected slot interval.",
    });

    expect(
      generateSlotWindows({
        date: "2026-12-10",
        startTime: "09:00",
        endTime: "09:45",
        mode: "interval",
        intervalMinutes: 30,
        timezoneOffsetMinutes: 0,
        now: fixedNow,
      }),
    ).toEqual({
      ok: false,
      error:
        "Time range must be evenly divisible by the selected slot interval.",
    });
  });

  it("detects overlapping ranges while permitting adjacent slots", () => {
    expect(
      hasTimeRangeOverlap(
        "2026-12-10T09:00:00.000Z",
        "2026-12-10T09:30:00.000Z",
        "2026-12-10T09:30:00.000Z",
        "2026-12-10T10:00:00.000Z",
      ),
    ).toBe(false);

    expect(
      hasTimeRangeOverlap(
        "2026-12-10T09:00:00.000Z",
        "2026-12-10T09:30:00.000Z",
        "2026-12-10T09:15:00.000Z",
        "2026-12-10T09:45:00.000Z",
      ),
    ).toBe(true);

    const conflict = findOverlappingSlotWindow(
      [
        {
          startsAt: "2026-12-10T09:00:00.000Z",
          endsAt: "2026-12-10T09:30:00.000Z",
        },
        {
          startsAt: "2026-12-10T09:30:00.000Z",
          endsAt: "2026-12-10T10:00:00.000Z",
        },
      ],
      [
        {
          id: SLOT_ID,
          starts_at: "2026-12-10T09:45:00.000Z",
          ends_at: "2026-12-10T10:15:00.000Z",
        },
      ],
    );

    expect(conflict).toEqual({
      startsAt: "2026-12-10T09:30:00.000Z",
      endsAt: "2026-12-10T10:00:00.000Z",
    });
  });
});

describe("admin Server Actions", () => {
  it("rejects unauthenticated and non-admin callers before any DB write", async () => {
    const nonAdminProfiles: Array<Profile | null> = [
      null,
      ...USER_ROLES.filter((r) => r !== "admin").map((role) =>
        makeProfile({ role, id: PATIENT_ID }),
      ),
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
      vi.doMock("next/cache", () => ({
        revalidatePath: vi.fn(),
      }));

      const {
        updateStaffProfileAction,
        createDoctorSlotsAction,
        toggleSlotBlockAction,
        deleteSlotAction,
      } = await import("@/lib/admin/actions");

      const expectedError = {
        ok: false,
        error: "Only active clinic admins can perform this action.",
      };

      await expect(
        updateStaffProfileAction({
          profileId: PATIENT_ID,
          role: "doctor",
          status: "active",
          specialty: "Cardiology",
        }),
      ).resolves.toEqual(expectedError);

      await expect(
        createDoctorSlotsAction({
          doctorId: DOCTOR_ID,
          date: "2099-06-15",
          startTime: "09:00",
          endTime: "10:00",
          mode: "interval",
          intervalMinutes: 30,
          timezoneOffsetMinutes: 0,
        }),
      ).resolves.toEqual(expectedError);

      await expect(
        toggleSlotBlockAction({ slotId: SLOT_ID }),
      ).resolves.toEqual(expectedError);

      await expect(deleteSlotAction({ slotId: SLOT_ID })).resolves.toEqual(
        expectedError,
      );

      expect(createClientMock).not.toHaveBeenCalled();
    }
  });

  it("updates staff role, clears specialty when non-doctor, and blocks self-lockout", async () => {
    const adminProfile = makeProfile({ id: ADMIN_ID, role: "admin" });
    const currentPatient = makeProfile({
      id: PATIENT_ID,
      email: "patient@clinic.local",
      full_name: "Rohan Sharma",
      role: "patient",
      status: "active",
      specialty: null,
    });
    const updatedDoctor = makeProfile({
      id: PATIENT_ID,
      email: "patient@clinic.local",
      full_name: "Rohan Sharma",
      role: "doctor",
      status: "active",
      specialty: "Dermatology",
    });

    const existingMaybeSingle = vi.fn();
    const updatedMaybeSingle = vi.fn();
    const updateFn = vi.fn();
    const casStatusEq = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({ maybeSingle: updatedMaybeSingle }),
    });
    const casRoleEq = vi.fn().mockReturnValue({ eq: casStatusEq });
    const idEq = vi.fn().mockReturnValue({ eq: casRoleEq });
    updateFn.mockReturnValue({ eq: idEq });
    const selectEq = vi
      .fn()
      .mockReturnValue({ maybeSingle: existingMaybeSingle });
    const from = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({ eq: selectEq }),
      update: updateFn,
    });
    const revalidatePath = vi.fn();

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(adminProfile),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({ from }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath }));

    const { updateStaffProfileAction } = await import("@/lib/admin/actions");

    const selfDemoteResult = await updateStaffProfileAction({
      profileId: ADMIN_ID,
      role: "patient",
      status: "active",
      specialty: null,
    });
    expect(selfDemoteResult).toEqual({
      ok: false,
      error: "You cannot demote your own administrator role.",
    });

    const selfDeactivateResult = await updateStaffProfileAction({
      profileId: ADMIN_ID,
      role: "admin",
      status: "inactive",
      specialty: null,
    });
    expect(selfDeactivateResult).toEqual({
      ok: false,
      error: "You cannot deactivate your own administrator account.",
    });
    expect(from).not.toHaveBeenCalled();

    existingMaybeSingle.mockResolvedValueOnce({
      data: currentPatient,
      error: null,
    });
    updatedMaybeSingle.mockResolvedValueOnce({
      data: updatedDoctor,
      error: null,
    });

    const promoteResult = await updateStaffProfileAction({
      profileId: PATIENT_ID,
      role: "doctor",
      status: "active",
      specialty: "Dermatology",
    });
    expect(promoteResult).toEqual({ ok: true, data: updatedDoctor });
    expect(updateFn).toHaveBeenCalledWith({
      role: "doctor",
      status: "active",
      specialty: "Dermatology",
    });
    // Compare-and-set on the previously read role/status.
    expect(idEq).toHaveBeenCalledWith("id", PATIENT_ID);
    expect(casRoleEq).toHaveBeenCalledWith("role", "patient");
    expect(casStatusEq).toHaveBeenCalledWith("status", "active");
    expect(revalidatePath).toHaveBeenCalledWith("/admin/staff");
    expect(revalidatePath).toHaveBeenCalledWith("/admin/slots");

    const nonDoctorForm = new FormData();
    nonDoctorForm.set("profileId", PATIENT_ID);
    nonDoctorForm.set("role", "pharmacy");
    nonDoctorForm.set("status", "active");
    nonDoctorForm.set("specialty", "Dermatology");

    existingMaybeSingle.mockResolvedValueOnce({
      data: currentPatient,
      error: null,
    });
    updatedMaybeSingle.mockResolvedValueOnce({
      data: makeProfile({
        id: PATIENT_ID,
        role: "pharmacy",
        specialty: null,
      }),
      error: null,
    });

    await updateStaffProfileAction(nonDoctorForm);
    expect(updateFn).toHaveBeenLastCalledWith({
      role: "pharmacy",
      status: "active",
      specialty: null,
    });
  });

  it("blocks demoting a doctor with open appointments or upcoming slots, and preserves an absent specialty", async () => {
    const adminProfile = makeProfile({ id: ADMIN_ID, role: "admin" });
    const doctorProfile = makeProfile({
      id: DOCTOR_ID,
      role: "doctor",
      specialty: "Cardiology",
    });
    const inactiveDoctor = makeProfile({
      id: DOCTOR_ID,
      role: "doctor",
      status: "inactive",
      specialty: "Cardiology",
    });

    const existingMaybeSingle = vi.fn().mockResolvedValue({
      data: doctorProfile,
      error: null,
    });
    const updatedMaybeSingle = vi.fn();
    const updateFn = vi.fn();
    const appointmentCount = vi.fn();
    const slotCount = vi.fn();

    const from = vi.fn((table: string) => {
      if (table === "profiles") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({ maybeSingle: existingMaybeSingle }),
          }),
          update: updateFn.mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  select: vi.fn().mockReturnValue({
                    maybeSingle: updatedMaybeSingle,
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "appointments") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({ in: appointmentCount }),
          }),
        };
      }
      if (table === "slots") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({ gt: slotCount }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(adminProfile),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({ from }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { updateStaffProfileAction } = await import("@/lib/admin/actions");

    appointmentCount.mockResolvedValueOnce({ count: 1, error: null });
    slotCount.mockResolvedValueOnce({ count: 2, error: null });

    const demoteDoctor = await updateStaffProfileAction({
      profileId: DOCTOR_ID,
      role: "patient",
      status: "active",
    });

    expect(demoteDoctor).toEqual({
      ok: false,
      error:
        "This doctor still has 2 upcoming slot(s) and 1 active appointment(s). Cancel or complete them, and delete or cancel the slots, before changing the role or status.",
    });
    expect(updateFn).not.toHaveBeenCalled();

    // Deactivating with nothing outstanding is allowed, and an absent
    // `specialty` stays out of the payload instead of nulling it.
    appointmentCount.mockResolvedValueOnce({ count: 0, error: null });
    slotCount.mockResolvedValueOnce({ count: 0, error: null });
    updatedMaybeSingle.mockResolvedValueOnce({
      data: inactiveDoctor,
      error: null,
    });

    const deactivateDoctor = await updateStaffProfileAction({
      profileId: DOCTOR_ID,
      role: "doctor",
      status: "inactive",
    });

    expect(deactivateDoctor).toEqual({ ok: true, data: inactiveDoctor });
    expect(updateFn).toHaveBeenLastCalledWith({
      role: "doctor",
      status: "inactive",
    });

    // A stale compare-and-set produces a refresh message, not a silent loss.
    appointmentCount.mockResolvedValueOnce({ count: 0, error: null });
    slotCount.mockResolvedValueOnce({ count: 0, error: null });
    updatedMaybeSingle.mockResolvedValueOnce({ data: null, error: null });

    await expect(
      updateStaffProfileAction({
        profileId: DOCTOR_ID,
        role: "doctor",
        status: "inactive",
      }),
    ).resolves.toEqual({
      ok: false,
      error: "Staff profile changed concurrently. Please refresh and try again.",
    });
  });

  it("treats an uppercase UUID as the caller's own profile for self-lockout", async () => {
    const adminProfile = makeProfile({ id: ADMIN_ID, role: "admin" });
    const from = vi.fn();

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(adminProfile),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({ from }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { updateStaffProfileAction } = await import("@/lib/admin/actions");

    await expect(
      updateStaffProfileAction({
        profileId: ADMIN_ID.toUpperCase(),
        role: "patient",
        status: "active",
        specialty: null,
      }),
    ).resolves.toEqual({
      ok: false,
      error: "You cannot demote your own administrator role.",
    });
    expect(from).not.toHaveBeenCalled();
  });

  it("creates doctor slots for active doctors and rejects non-doctors or overlaps", async () => {
    const adminProfile = makeProfile({ id: ADMIN_ID, role: "admin" });
    const createdSlots = [
      makeSlot({
        id: "55555555-5555-4555-8555-555555555551",
        starts_at: "2099-06-15T09:00:00.000Z",
        ends_at: "2099-06-15T09:30:00.000Z",
      }),
      makeSlot({
        id: "55555555-5555-4555-8555-555555555552",
        starts_at: "2099-06-15T09:30:00.000Z",
        ends_at: "2099-06-15T10:00:00.000Z",
      }),
    ];

    const profileMaybeSingle = vi.fn();
    const overlapGt = vi.fn();
    const insertSelect = vi.fn();
    const insert = vi.fn().mockReturnValue({ select: insertSelect });

    const from = vi.fn((table: string) => {
      if (table === "profiles") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({ maybeSingle: profileMaybeSingle }),
          }),
        };
      }
      if (table === "slots") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              lt: vi.fn().mockReturnValue({ gt: overlapGt }),
            }),
          }),
          insert,
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });
    const revalidatePath = vi.fn();

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(adminProfile),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({ from }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath }));

    const { createDoctorSlotsAction } = await import("@/lib/admin/actions");

    // 1. Non-doctor target rejected
    profileMaybeSingle.mockResolvedValueOnce({
      data: { id: PATIENT_ID, role: "patient", status: "active" },
      error: null,
    });
    const nonDoctorResult = await createDoctorSlotsAction({
      doctorId: PATIENT_ID,
      date: "2099-06-15",
      startTime: "09:00",
      endTime: "10:00",
      mode: "interval",
      intervalMinutes: 30,
      timezoneOffsetMinutes: 0,
    });
    expect(nonDoctorResult).toEqual({
      ok: false,
      error: "Slots can only be created for an active doctor profile.",
    });
    expect(insert).not.toHaveBeenCalled();

    // 2. Overlapping existing slot rejected pre-insert
    profileMaybeSingle.mockResolvedValueOnce({
      data: { id: DOCTOR_ID, role: "doctor", status: "active" },
      error: null,
    });
    overlapGt.mockResolvedValueOnce({
      data: [
        {
          id: SLOT_ID,
          starts_at: "2099-06-15T09:15:00.000Z",
          ends_at: "2099-06-15T09:45:00.000Z",
        },
      ],
      error: null,
    });
    const overlapResult = await createDoctorSlotsAction({
      doctorId: DOCTOR_ID,
      date: "2099-06-15",
      startTime: "09:00",
      endTime: "10:00",
      mode: "interval",
      intervalMinutes: 30,
      timezoneOffsetMinutes: 0,
    });
    expect(overlapResult).toEqual({
      ok: false,
      error: "One or more slots overlap an existing slot for this doctor.",
    });
    expect(insert).not.toHaveBeenCalled();

    // 3. DB exclusion constraint 23P01 handled cleanly
    profileMaybeSingle.mockResolvedValueOnce({
      data: { id: DOCTOR_ID, role: "doctor", status: "active" },
      error: null,
    });
    overlapGt.mockResolvedValueOnce({ data: [], error: null });
    insertSelect.mockResolvedValueOnce({
      data: null,
      error: { code: "23P01", message: "overlap" },
    });
    const dbConflictResult = await createDoctorSlotsAction({
      doctorId: DOCTOR_ID,
      date: "2099-06-15",
      startTime: "09:00",
      endTime: "10:00",
      mode: "interval",
      intervalMinutes: 30,
      timezoneOffsetMinutes: 0,
    });
    expect(dbConflictResult).toEqual({
      ok: false,
      error: "One or more slots overlap an existing slot for this doctor.",
    });

    // 3b. Duplicate-window 23505 from the unique index is mapped cleanly
    profileMaybeSingle.mockResolvedValueOnce({
      data: { id: DOCTOR_ID, role: "doctor", status: "active" },
      error: null,
    });
    overlapGt.mockResolvedValueOnce({ data: [], error: null });
    insertSelect.mockResolvedValueOnce({
      data: null,
      error: {
        code: "23505",
        message:
          'duplicate key value violates unique constraint "uniq_doctor_slot_window"',
      },
    });
    const duplicateWindowResult = await createDoctorSlotsAction({
      doctorId: DOCTOR_ID,
      date: "2099-06-15",
      startTime: "09:00",
      endTime: "10:00",
      mode: "interval",
      intervalMinutes: 30,
      timezoneOffsetMinutes: 0,
    });
    expect(duplicateWindowResult).toEqual({
      ok: false,
      error: "A slot already exists for this doctor at the selected time.",
    });

    // 4. Valid creation succeeds
    profileMaybeSingle.mockResolvedValueOnce({
      data: { id: DOCTOR_ID, role: "doctor", status: "active" },
      error: null,
    });
    overlapGt.mockResolvedValueOnce({ data: [], error: null });
    insertSelect.mockResolvedValueOnce({ data: createdSlots, error: null });

    const successResult = await createDoctorSlotsAction({
      doctorId: DOCTOR_ID,
      date: "2099-06-15",
      startTime: "09:00",
      endTime: "10:00",
      mode: "interval",
      intervalMinutes: 30,
      timezoneOffsetMinutes: 0,
      notes: "Morning clinic",
    });

    expect(successResult).toEqual({ ok: true, data: createdSlots });
    expect(insert).toHaveBeenLastCalledWith([
      {
        doctor_id: DOCTOR_ID,
        starts_at: "2099-06-15T09:00:00.000Z",
        ends_at: "2099-06-15T09:30:00.000Z",
        status: "available",
        notes: "Morning clinic",
        created_by: ADMIN_ID,
      },
      {
        doctor_id: DOCTOR_ID,
        starts_at: "2099-06-15T09:30:00.000Z",
        ends_at: "2099-06-15T10:00:00.000Z",
        status: "available",
        notes: "Morning clinic",
        created_by: ADMIN_ID,
      },
    ]);
    expect(revalidatePath).toHaveBeenCalledWith("/admin/slots");

    // 5. A non-zero client offset must reach the inserted rows.
    profileMaybeSingle.mockResolvedValueOnce({
      data: { id: DOCTOR_ID, role: "doctor", status: "active" },
      error: null,
    });
    overlapGt.mockResolvedValueOnce({ data: [], error: null });
    insertSelect.mockResolvedValueOnce({ data: createdSlots, error: null });

    await createDoctorSlotsAction({
      doctorId: DOCTOR_ID,
      date: "2099-06-15",
      startTime: "09:00",
      endTime: "10:00",
      mode: "interval",
      intervalMinutes: 30,
      timezoneOffsetMinutes: -330,
    });

    expect(insert).toHaveBeenLastCalledWith([
      {
        doctor_id: DOCTOR_ID,
        starts_at: "2099-06-15T03:30:00.000Z",
        ends_at: "2099-06-15T04:00:00.000Z",
        status: "available",
        notes: null,
        created_by: ADMIN_ID,
      },
      {
        doctor_id: DOCTOR_ID,
        starts_at: "2099-06-15T04:00:00.000Z",
        ends_at: "2099-06-15T04:30:00.000Z",
        status: "available",
        notes: null,
        created_by: ADMIN_ID,
      },
    ]);
  });

  it("toggles block/unblock on unbooked slots, protects booked slots, and rejects inactive/non-doctor slot owners", async () => {
    const adminProfile = makeProfile({ id: ADMIN_ID, role: "admin" });
    const fetchMaybeSingle = vi.fn();
    const doctorMaybeSingle = vi.fn();
    const updateMaybeSingle = vi.fn();
    const updateFn = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({ maybeSingle: updateMaybeSingle }),
        }),
      }),
    });

    const from = vi.fn((table: string) => {
      if (table === "profiles") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({ maybeSingle: doctorMaybeSingle }),
          }),
        };
      }
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({ maybeSingle: fetchMaybeSingle }),
        }),
        update: updateFn,
      };
    });

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(adminProfile),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({ from }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { toggleSlotBlockAction } = await import("@/lib/admin/actions");

    // 1. Booked slot cannot be blocked
    fetchMaybeSingle.mockResolvedValueOnce({
      data: makeSlot({ status: "booked" }),
      error: null,
    });
    const bookedRes = await toggleSlotBlockAction({ slotId: SLOT_ID });
    expect(bookedRes).toEqual({
      ok: false,
      error:
        "Booked slots cannot be blocked or unblocked while an appointment is active.",
    });
    expect(updateFn).not.toHaveBeenCalled();

    // 2. Inactive or non-doctor slot owner cannot be updated via toggle
    fetchMaybeSingle.mockResolvedValueOnce({
      data: makeSlot({ status: "available" }),
      error: null,
    });
    doctorMaybeSingle.mockResolvedValueOnce({
      data: { id: DOCTOR_ID, role: "doctor", status: "inactive" },
      error: null,
    });
    const inactiveOwnerRes = await toggleSlotBlockAction({ slotId: SLOT_ID });
    expect(inactiveOwnerRes).toEqual({
      ok: false,
      error:
        "Slots for an inactive or non-doctor profile cannot be updated. Reactivate the doctor or delete the unbooked slot instead.",
    });
    expect(updateFn).not.toHaveBeenCalled();

    fetchMaybeSingle.mockResolvedValueOnce({
      data: makeSlot({ status: "available" }),
      error: null,
    });
    doctorMaybeSingle.mockResolvedValueOnce({
      data: { id: DOCTOR_ID, role: "patient", status: "active" },
      error: null,
    });
    const reassignedOwnerRes = await toggleSlotBlockAction({ slotId: SLOT_ID });
    expect(reassignedOwnerRes).toEqual({
      ok: false,
      error:
        "Slots for an inactive or non-doctor profile cannot be updated. Reactivate the doctor or delete the unbooked slot instead.",
    });
    expect(updateFn).not.toHaveBeenCalled();

    // 3. Available -> Blocked
    fetchMaybeSingle.mockResolvedValueOnce({
      data: makeSlot({ status: "available" }),
      error: null,
    });
    doctorMaybeSingle.mockResolvedValueOnce({
      data: { id: DOCTOR_ID, role: "doctor", status: "active" },
      error: null,
    });
    const blockedSlot = makeSlot({ status: "blocked" });
    updateMaybeSingle.mockResolvedValueOnce({ data: blockedSlot, error: null });
    const blockRes = await toggleSlotBlockAction({ slotId: SLOT_ID });
    expect(blockRes).toEqual({ ok: true, data: blockedSlot });
    expect(updateFn).toHaveBeenCalledWith({ status: "blocked" });

    // 4. Blocked -> Available
    fetchMaybeSingle.mockResolvedValueOnce({
      data: blockedSlot,
      error: null,
    });
    doctorMaybeSingle.mockResolvedValueOnce({
      data: { id: DOCTOR_ID, role: "doctor", status: "active" },
      error: null,
    });
    const unblockedSlot = makeSlot({ status: "available" });
    updateMaybeSingle.mockResolvedValueOnce({
      data: unblockedSlot,
      error: null,
    });
    const unblockRes = await toggleSlotBlockAction({ slotId: SLOT_ID });
    expect(unblockRes).toEqual({ ok: true, data: unblockedSlot });
    expect(updateFn).toHaveBeenLastCalledWith({ status: "available" });

    // 5. Postgres P0001 (an appointment became active between read and write)
    //    maps to the booked-slot message instead of the generic retry copy.
    fetchMaybeSingle.mockResolvedValueOnce({
      data: makeSlot({ status: "available" }),
      error: null,
    });
    doctorMaybeSingle.mockResolvedValueOnce({
      data: { id: DOCTOR_ID, role: "doctor", status: "active" },
      error: null,
    });
    updateMaybeSingle.mockResolvedValueOnce({
      data: null,
      error: {
        code: "P0001",
        message: "Cannot modify a booked slot while an active appointment exists",
      },
    });
    const p0001Res = await toggleSlotBlockAction({ slotId: SLOT_ID });
    expect(p0001Res).toEqual({
      ok: false,
      error:
        "Booked slots cannot be modified or deleted while an active appointment exists.",
    });

    // 6. A slot that already started cannot be made available again.
    fetchMaybeSingle.mockResolvedValueOnce({
      data: makeSlot({
        status: "blocked",
        starts_at: "2020-01-01T09:00:00.000Z",
        ends_at: "2020-01-01T09:30:00.000Z",
      }),
      error: null,
    });
    doctorMaybeSingle.mockResolvedValueOnce({
      data: { id: DOCTOR_ID, role: "doctor", status: "active" },
      error: null,
    });
    const pastUnblockRes = await toggleSlotBlockAction({ slotId: SLOT_ID });
    expect(pastUnblockRes).toEqual({
      ok: false,
      error: "A slot that has already started cannot be made available again.",
    });
    expect(updateFn).toHaveBeenCalledTimes(3);
  });

  it("deletes unbooked slots, blocks booked deletion, and explains FK 23503 errors", async () => {
    const adminProfile = makeProfile({ id: ADMIN_ID, role: "admin" });
    const fetchMaybeSingle = vi.fn();
    const deleteMaybeSingle = vi.fn();
    const deleteFn = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        neq: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({ maybeSingle: deleteMaybeSingle }),
        }),
      }),
    });

    const from = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({ maybeSingle: fetchMaybeSingle }),
      }),
      delete: deleteFn,
    });

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(adminProfile),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({ from }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { deleteSlotAction } = await import("@/lib/admin/actions");

    // 1. Booked slot rejected
    fetchMaybeSingle.mockResolvedValueOnce({
      data: makeSlot({ status: "booked" }),
      error: null,
    });
    const bookedDelete = await deleteSlotAction({ slotId: SLOT_ID });
    expect(bookedDelete).toEqual({
      ok: false,
      error: "Booked slots cannot be deleted. Cancel the appointment first.",
    });
    expect(deleteFn).not.toHaveBeenCalled();

    // 2. Historical appointment FK 23503 returns friendly message
    fetchMaybeSingle.mockResolvedValueOnce({
      data: makeSlot({ status: "available" }),
      error: null,
    });
    deleteMaybeSingle.mockResolvedValueOnce({
      data: null,
      error: { code: "23503", message: "violates foreign key constraint" },
    });
    const fkDelete = await deleteSlotAction({ slotId: SLOT_ID });
    expect(fkDelete).toEqual({
      ok: false,
      error:
        "This slot is linked to an existing or historical appointment and cannot be deleted. Block it instead to prevent new bookings.",
    });

    // 3. Unbooked slot deletes cleanly
    const availableSlot = makeSlot({ status: "available" });
    fetchMaybeSingle.mockResolvedValueOnce({
      data: availableSlot,
      error: null,
    });
    deleteMaybeSingle.mockResolvedValueOnce({
      data: availableSlot,
      error: null,
    });
    const okDelete = await deleteSlotAction({ slotId: SLOT_ID });
    expect(okDelete).toEqual({ ok: true, data: availableSlot });
  });

  it("filters the staff write on the draft's expected role/status so a stale draft is rejected", async () => {
    const adminProfile = makeProfile({ id: ADMIN_ID, role: "admin" });
    const currentPatient = makeProfile({
      id: DOCTOR_ID,
      role: "patient",
      status: "active",
      specialty: null,
    });

    const existingMaybeSingle = vi
      .fn()
      .mockResolvedValue({ data: currentPatient, error: null });
    const updatedMaybeSingle = vi.fn();
    const updateFn = vi.fn();
    const statusEq = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({ maybeSingle: updatedMaybeSingle }),
    });
    const roleEq = vi.fn().mockReturnValue({ eq: statusEq });
    const idEq = vi.fn().mockReturnValue({ eq: roleEq });
    updateFn.mockReturnValue({ eq: idEq });

    const from = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({ maybeSingle: existingMaybeSingle }),
      }),
      update: updateFn,
    });

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(adminProfile),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({ from }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { updateStaffProfileAction } = await import("@/lib/admin/actions");

    // The draft was opened while the row was an admin; the row has since been
    // demoted to a patient, so the expected values no longer match anything.
    updatedMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    const staleResult = await updateStaffProfileAction({
      profileId: DOCTOR_ID,
      role: "pharmacy",
      status: "active",
      expectedRole: "admin",
      expectedStatus: "active",
      specialty: null,
    });

    expect(staleResult).toEqual({
      ok: false,
      error: "Staff profile changed concurrently. Please refresh and try again.",
    });
    expect(roleEq).toHaveBeenCalledWith("role", "admin");
    expect(statusEq).toHaveBeenCalledWith("status", "active");
  });
});

describe("AD-1 / AD-2 admin module boundaries", () => {
  it("never imports supabase/admin or service_role in admin modules and enforces requireRole(['admin'])", () => {
    const adminDirs = [
      path.resolve(process.cwd(), "src/lib/admin"),
      path.resolve(process.cwd(), "src/app/admin"),
      path.resolve(process.cwd(), "src/components/admin"),
    ];

    for (const dir of adminDirs) {
      for (const filePath of collectFilesRecursively(dir)) {
        const source = readFileSync(filePath, "utf8");
        expect(source).not.toMatch(/supabase\/admin/);
        expect(source).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
      }
    }

    const adminPages = [
      "src/app/admin/layout.tsx",
      "src/app/admin/page.tsx",
      "src/app/admin/staff/page.tsx",
      "src/app/admin/slots/page.tsx",
      "src/app/admin/appointments/page.tsx",
    ];

    for (const relativePage of adminPages) {
      const pageSource = readFileSync(
        path.resolve(process.cwd(), relativePage),
        "utf8",
      );
      expect(pageSource).toMatch(/requireRole\(\s*\[\s*["']admin["']\s*\]\s*\)/);
    }
  });
});

describe("admin overview metrics", () => {
  it("maps exact head counts per bucket and only counts not-yet-started available slots", async () => {
    const counts = [12, 2, 5, 7, 3, 4, 1];
    const recordedFilters: string[][] = [];
    let queryIndex = 0;

    const from = vi.fn(() => ({
      select: vi.fn((_columns: string, options: unknown) => {
        expect(options).toEqual({ count: "exact", head: true });
        const bucketCount = counts[queryIndex];
        const bucketFilters: string[] = [];
        recordedFilters.push(bucketFilters);
        queryIndex += 1;
        const builder = {
          eq: (column: string, value: unknown) => {
            bucketFilters.push(`${column}=${String(value)}`);
            return builder;
          },
          neq: (column: string, value: unknown) => {
            bucketFilters.push(`${column}!=${String(value)}`);
            return builder;
          },
          gt: (column: string, value: unknown) => {
            bucketFilters.push(`${column}>${String(value)}`);
            return builder;
          },
          then: (resolve: (value: unknown) => void) =>
            resolve({ count: bucketCount, error: null }),
        };
        return builder;
      }),
    }));

    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({ from }),
    }));

    const { fetchOverviewMetrics } = await import("@/lib/admin/overview");
    const result = await fetchOverviewMetrics(new Date("2026-12-02T10:00:00Z"));

    expect(result).toEqual({
      totalProfiles: 12,
      activeDoctors: 2,
      activeStaff: 5,
      totalPatients: 7,
      availableSlots: 3,
      bookedSlots: 4,
      blockedSlots: 1,
      loadError: null,
    });
    expect(recordedFilters).toHaveLength(7);
    const availableFilters = recordedFilters[4] ?? [];
    expect(availableFilters).toContain("status=available");
    expect(
      availableFilters.some(
        (filter) =>
          filter.startsWith("starts_at>") &&
          filter.includes("2026-12-02T10:00:00.000Z"),
      ),
    ).toBe(true);
    expect(recordedFilters[1]).toEqual(
      expect.arrayContaining(["role=doctor", "status=active"]),
    );
    expect(recordedFilters[2]).toContain("role!=patient");
  });

  it("returns zeroed metrics plus a load error when any bucket query fails", async () => {
    let queryIndex = 0;
    const from = vi.fn(() => ({
      select: vi.fn(() => {
        const failing = queryIndex === 2;
        queryIndex += 1;
        const builder = {
          eq: () => builder,
          neq: () => builder,
          gt: () => builder,
          then: (resolve: (value: unknown) => void) =>
            resolve(
              failing
                ? { count: null, error: { message: "boom" } }
                : { count: 9, error: null },
            ),
        };
        return builder;
      }),
    }));

    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({ from }),
    }));

    const { fetchOverviewMetrics, METRICS_LOAD_ERROR } = await import(
      "@/lib/admin/overview"
    );
    const result = await fetchOverviewMetrics(new Date("2026-12-02T10:00:00Z"));

    expect(result.loadError).toBe(METRICS_LOAD_ERROR);
    expect(result.availableSlots).toBe(0);
    expect(result.totalProfiles).toBe(0);
  });
});

describe("staff draft merge", () => {
  it("keeps a dirty draft, refreshes a clean row, and seeds a new profile", async () => {
    const { mergeStaffDrafts, makeDraft, isDraftDirty } = await import(
      "@/lib/admin/staff-drafts"
    );

    const dirtyDoctor = makeProfile({
      id: DOCTOR_ID,
      role: "doctor",
      specialty: "Cardiology",
    });
    const cleanDoctor = makeProfile({
      id: PATIENT_ID,
      role: "doctor",
      specialty: "Dermatology",
    });
    const newProfile = makeProfile({ id: SLOT_ID, role: "patient" });

    const dirtyDraft = { ...makeDraft(dirtyDoctor), specialty: "Neurology" };
    const cleanDraft = makeDraft(cleanDoctor);
    expect(isDraftDirty(dirtyDraft, dirtyDoctor)).toBe(true);
    expect(isDraftDirty(cleanDraft, cleanDoctor)).toBe(false);

    const merged = mergeStaffDrafts(
      [dirtyDoctor, cleanDoctor],
      { [dirtyDoctor.id]: dirtyDraft, [cleanDoctor.id]: cleanDraft },
      [
        { ...dirtyDoctor, specialty: "Cardiology" },
        { ...cleanDoctor, specialty: "Oncology" },
        newProfile,
      ],
    );

    expect(merged[dirtyDoctor.id]).toEqual(dirtyDraft);
    expect(merged[cleanDoctor.id]).toEqual(makeDraft({
      ...cleanDoctor,
      specialty: "Oncology",
    }));
    expect(merged[newProfile.id]).toEqual(makeDraft(newProfile));
  });

  it("treats a stored specialty with padding as unchanged", async () => {
    const { isDraftDirty, makeDraft } = await import("@/lib/admin/staff-drafts");
    const padded = makeProfile({
      id: DOCTOR_ID,
      role: "doctor",
      specialty: "  Cardiology  ",
    });
    expect(isDraftDirty(makeDraft(padded), padded)).toBe(false);
  });
});

describe("admin slots page directory derivation", () => {
  it("keeps a demoted slot owner in the directory while offering only active doctors to the form", async () => {
    const activeDoctor = makeProfile({
      id: DOCTOR_ID,
      role: "doctor",
      full_name: "Active Doctor",
    });
    const inactiveDoctor = makeProfile({
      id: ADMIN_ID,
      role: "doctor",
      full_name: "Inactive Doctor",
      status: "inactive",
    });
    const demotedOwner = makeProfile({
      id: PATIENT_ID,
      role: "patient",
      full_name: "Demoted Owner",
      specialty: null,
    });

    const slotRows = [
      makeSlot({ id: SLOT_ID, doctor_id: DOCTOR_ID }),
      makeSlot({
        id: "55555555-5555-4555-8555-555555555555",
        doctor_id: PATIENT_ID,
      }),
    ];

    vi.doMock("@/lib/auth/session", () => ({
      requireRole: vi.fn().mockResolvedValue(
        makeProfile({ id: ADMIN_ID, role: "admin" }),
      ),
    }));

    const from = vi.fn((table: string) => ({
      select: vi.fn(() => {
        const terminalResult =
          table === "slots"
            ? { data: slotRows, error: null }
            : { data: [activeDoctor, inactiveDoctor], error: null };
        const builder: Record<string, unknown> = {};
        Object.assign(builder, {
          gte: () => builder,
          order: () => builder,
          limit: () => builder,
          eq: () => builder,
          // The referenced-owner lookup is the only `.in` call in this page.
          in: () =>
            Promise.resolve({ data: [demotedOwner], error: null }),
          then: (resolve: (value: unknown) => void) => resolve(terminalResult),
        });
        return builder;
      }),
    }));

    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({ from }),
    }));

    const { default: AdminSlotsPage } = await import("@/app/admin/slots/page");
    const element = await AdminSlotsPage();

    expect(element.props.loadError).toBeNull();
    const directoryIds = (
      element.props.doctorDirectory as Profile[]
    ).map((profile) => profile.id);
    expect(directoryIds).toEqual(
      expect.arrayContaining([DOCTOR_ID, ADMIN_ID, PATIENT_ID]),
    );

    const activeIds = (element.props.activeDoctors as Profile[]).map(
      (profile) => profile.id,
    );
    expect(activeIds).toEqual([DOCTOR_ID]);
  });
});
