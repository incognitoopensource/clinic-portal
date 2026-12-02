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
    const parsed = updateStaffProfileSchema.safeParse({
      profileId: PATIENT_ID,
      role: "doctor",
      status: "active",
      specialty: "   ",
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({
        profileId: PATIENT_ID,
        role: "doctor",
        status: "active",
        specialty: null,
      });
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
      }).success,
    ).toBe(true);

    expect(
      createDoctorSlotsSchema.safeParse({
        doctorId: DOCTOR_ID,
        date: "2099-02-30",
        startTime: "09:00",
        endTime: "10:00",
        mode: "single",
      }).success,
    ).toBe(false);

    expect(
      createDoctorSlotsSchema.safeParse({
        doctorId: DOCTOR_ID,
        date: "2099-06-15",
        startTime: "09:00",
        endTime: "10:00",
        mode: "interval",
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
        now: fixedNow,
      }),
    ).toEqual({ ok: false, error: "End time must be after start time." });

    expect(
      generateSlotWindows({
        date: "2026-12-01",
        startTime: "09:00",
        endTime: "09:30",
        mode: "single",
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
    const updatedDoctor = makeProfile({
      id: PATIENT_ID,
      email: "patient@clinic.local",
      full_name: "Rohan Sharma",
      role: "doctor",
      status: "active",
      specialty: "Dermatology",
    });

    const maybeSingle = vi.fn().mockResolvedValue({
      data: updatedDoctor,
      error: null,
    });
    const select = vi.fn().mockReturnValue({ maybeSingle });
    const eq = vi.fn().mockReturnValue({ select });
    const update = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ update });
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

    const promoteResult = await updateStaffProfileAction({
      profileId: PATIENT_ID,
      role: "doctor",
      status: "active",
      specialty: "Dermatology",
    });
    expect(promoteResult).toEqual({ ok: true, data: updatedDoctor });
    expect(update).toHaveBeenCalledWith({
      role: "doctor",
      status: "active",
      specialty: "Dermatology",
    });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/staff");
    expect(revalidatePath).toHaveBeenCalledWith("/admin/slots");

    const nonDoctorForm = new FormData();
    nonDoctorForm.set("profileId", PATIENT_ID);
    nonDoctorForm.set("role", "pharmacy");
    nonDoctorForm.set("status", "active");
    nonDoctorForm.set("specialty", "Dermatology");

    maybeSingle.mockResolvedValueOnce({
      data: makeProfile({
        id: PATIENT_ID,
        role: "pharmacy",
        specialty: null,
      }),
      error: null,
    });

    await updateStaffProfileAction(nonDoctorForm);
    expect(update).toHaveBeenLastCalledWith({
      role: "pharmacy",
      status: "active",
      specialty: null,
    });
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
