import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type AdvancePharmacyOrderStatusInput,
  advancePharmacyOrderStatusSchema,
} from "@/lib/pharmacy/schemas";
import type {
  Appointment,
  PharmacyOrder,
  PharmacyOrderStatus,
  Profile,
  Slot,
} from "@/lib/types/domain";

const PHARMACY_ID = "11111111-1111-4111-8111-111111111111";
const DOCTOR_ID = "22222222-2222-4222-8222-222222222222";
const DOCTOR_TWO_ID = "99999999-9999-4999-8999-999999999991";
const PATIENT_ID = "33333333-3333-4333-8333-333333333333";
const PATIENT_TWO_ID = "99999999-9999-4999-8999-999999999992";
const APPOINTMENT_ID = "55555555-5555-4555-8555-555555555551";
const SLOT_ID = "44444444-4444-4444-8444-444444444444";
const ORDER_ID = "77777777-7777-4777-8777-777777777771";
const ORDER_TWO_ID = "77777777-7777-4777-8777-777777777772";
const ORDER_THREE_ID = "77777777-7777-4777-8777-777777777773";

const PHARMACY_AUTH_ERROR = {
  ok: false,
  error: "Only active pharmacy staff can perform this action.",
} as const;

const LOAD_ERROR =
  "Unable to load the medication queue right now. Please refresh and try again.";
const QUEUE_UNREADABLE_ERROR =
  "The medication queue could not be read right now. Please refresh and try again.";
const ORDERS_SKIPPED_NOTICE =
  "Some records could not be verified and are hidden. Please refresh or contact clinic support.";
const PROFILE_NAMES_UNAVAILABLE_NOTICE =
  "Patient and doctor names are unavailable right now. Orders still appear below, but names show as Unknown patient or Unknown doctor.";
const PROFILE_NAMES_SKIPPED_NOTICE =
  "Some patient or doctor names could not be verified. Those orders still show Unknown patient or Unknown doctor.";
const QUEUE_FETCH_LIMIT = 500;

interface PostgrestLikeError {
  code?: string;
  message?: string;
}

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  const role = overrides.role ?? "pharmacy";
  return {
    id: overrides.id ?? PHARMACY_ID,
    email: overrides.email ?? `${role}@clinic.local`,
    full_name: overrides.full_name ?? `Test ${role}`,
    role,
    status: overrides.status ?? "active",
    specialty: role === "doctor" ? "General Medicine" : null,
    phone: null,
    created_at: "2026-12-02T00:00:00Z",
    updated_at: "2026-12-02T00:00:00Z",
  };
}

function makeOrder(overrides: Partial<PharmacyOrder> = {}): PharmacyOrder {
  return {
    id: overrides.id ?? ORDER_ID,
    appointment_id: overrides.appointment_id ?? APPOINTMENT_ID,
    patient_id: overrides.patient_id ?? PATIENT_ID,
    doctor_id: overrides.doctor_id ?? DOCTOR_ID,
    status: overrides.status ?? "pending",
    items: overrides.items ?? [
      {
        medicineName: "Amoxicillin",
        dosage: "500mg",
        frequency: "Twice daily",
        duration: "5 days",
        instructions: "Take after meals",
      },
    ],
    notes: overrides.notes ?? "Penicillin allergy checked",
    updated_by: overrides.updated_by ?? null,
    created_at: overrides.created_at ?? "2026-12-02T00:00:00Z",
    updated_at: overrides.updated_at ?? "2026-12-02T00:00:00Z",
  };
}

function makeSlot(overrides: Partial<Slot> = {}): Slot {
  return {
    id: overrides.id ?? SLOT_ID,
    doctor_id: overrides.doctor_id ?? DOCTOR_ID,
    starts_at: overrides.starts_at ?? "2026-12-03T09:00:00Z",
    ends_at: overrides.ends_at ?? "2026-12-03T09:30:00Z",
    status: overrides.status ?? "booked",
    notes: overrides.notes ?? null,
    created_by: overrides.created_by ?? DOCTOR_ID,
    created_at: overrides.created_at ?? "2026-12-02T00:00:00Z",
    updated_at: overrides.updated_at ?? "2026-12-02T00:00:00Z",
  };
}

function makeAppointment(overrides: Partial<Appointment> = {}): Appointment {
  return {
    id: overrides.id ?? APPOINTMENT_ID,
    slot_id: overrides.slot_id ?? SLOT_ID,
    patient_id: overrides.patient_id ?? PATIENT_ID,
    doctor_id: overrides.doctor_id ?? DOCTOR_ID,
    status: overrides.status ?? "completed",
    reason_for_visit: overrides.reason_for_visit ?? "Persistent cough",
    medical_history: overrides.medical_history ?? null,
    doctor_observations: overrides.doctor_observations ?? null,
    booked_by: overrides.booked_by ?? PATIENT_ID,
    created_at: overrides.created_at ?? "2026-12-02T00:00:00Z",
    updated_at: overrides.updated_at ?? "2026-12-02T00:00:00Z",
  };
}

interface ActionMockOptions {
  existing?: { id: string; status: string } | null;
  fetchError?: PostgrestLikeError | null;
  updateData?: unknown;
  updateError?: PostgrestLikeError | null;
}

function makeActionSupabase(options: ActionMockOptions = {}) {
  const {
    existing = { id: ORDER_ID, status: "pending" },
    fetchError = null,
    updateData = makeOrder({
      status: "preparing",
      updated_by: PHARMACY_ID,
      updated_at: "2026-12-03T09:00:00Z",
    }),
    updateError = null,
  } = options;

  const fetchMaybeSingle = vi
    .fn()
    .mockResolvedValue({ data: existing, error: fetchError });
  const fetchEq = vi.fn(() => ({ maybeSingle: fetchMaybeSingle }));
  const fetchSelect = vi.fn(() => ({ eq: fetchEq }));

  const updateMaybeSingle = vi
    .fn()
    .mockResolvedValue({ data: updateData, error: updateError });
  const updateSelect = vi.fn(() => ({ maybeSingle: updateMaybeSingle }));
  const updateStatusEq = vi.fn(() => ({ select: updateSelect }));
  const updateIdEq = vi.fn(() => ({ eq: updateStatusEq }));
  const update = vi.fn(() => ({ eq: updateIdEq }));

  const supabase = {
    from: vi.fn(() => ({ select: fetchSelect, update })),
  };

  return {
    supabase,
    update,
    updateStatusEq,
    updateMaybeSingle,
  };
}

async function loadActionWith(
  profile: Profile | null,
  supabase: unknown,
): Promise<{
  advancePharmacyOrderStatusAction: (
    input: AdvancePharmacyOrderStatusInput,
  ) => Promise<unknown>;
  createClient: ReturnType<typeof vi.fn>;
  revalidatePath: ReturnType<typeof vi.fn>;
}> {
  const createClient = vi.fn().mockResolvedValue(supabase);
  const revalidatePath = vi.fn();

  vi.doMock("@/lib/auth/session", () => ({
    getSessionProfile: vi.fn().mockResolvedValue(profile),
  }));
  vi.doMock("@/lib/supabase/server", () => ({ createClient }));
  vi.doMock("next/cache", () => ({ revalidatePath }));

  const { advancePharmacyOrderStatusAction } = await import(
    "@/lib/pharmacy/actions"
  );

  return { advancePharmacyOrderStatusAction, createClient, revalidatePath };
}

afterEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("pharmacy fulfillment schemas", () => {
  it("accepts a valid order id and known status", () => {
    for (const status of ["pending", "preparing", "delivered"] as const) {
      expect(
        advancePharmacyOrderStatusSchema.safeParse({
          orderId: ORDER_ID,
          status,
        }).success,
      ).toBe(true);
    }
  });

  it("rejects malformed order ids and unknown statuses", () => {
    expect(
      advancePharmacyOrderStatusSchema.safeParse({
        orderId: "not-a-uuid",
        status: "preparing",
      }).success,
    ).toBe(false);

    expect(
      advancePharmacyOrderStatusSchema.safeParse({
        orderId: ORDER_ID,
        status: "cancelled",
      }).success,
    ).toBe(false);
  });
});

describe("advancePharmacyOrderStatusAction role isolation", () => {
  it("refuses doctor, patient, lab, admin, and inactive pharmacy callers before touching the database", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const deniedProfiles: Array<Profile | null> = [
      makeProfile({ role: "doctor" }),
      makeProfile({ role: "patient" }),
      makeProfile({ role: "lab" }),
      makeProfile({ role: "admin" }),
      makeProfile({ role: "pharmacy", status: "inactive" }),
      null,
    ];

    for (const deniedProfile of deniedProfiles) {
      const { supabase } = makeActionSupabase();
      const { advancePharmacyOrderStatusAction, createClient } =
        await loadActionWith(deniedProfile, supabase);

      await expect(
        advancePharmacyOrderStatusAction({
          orderId: ORDER_ID,
          status: "preparing",
        }),
      ).resolves.toEqual(PHARMACY_AUTH_ERROR);
      expect(createClient).not.toHaveBeenCalled();

      vi.resetModules();
    }
  });

  it("rejects invalid input before touching the database", async () => {
    const { supabase } = makeActionSupabase();
    const { advancePharmacyOrderStatusAction, createClient } =
      await loadActionWith(makeProfile(), supabase);

    await expect(
      advancePharmacyOrderStatusAction({
        orderId: "bad-id",
        status: "preparing",
      }),
    ).resolves.toEqual({
      ok: false,
      error: "Select a valid medication order.",
    });

    await expect(
      advancePharmacyOrderStatusAction({
        orderId: ORDER_ID,
        status: "cancelled",
      } as unknown as AdvancePharmacyOrderStatusInput),
    ).resolves.toEqual({
      ok: false,
      error: "Select a valid order status.",
    });

    expect(createClient).not.toHaveBeenCalled();
  });
});

describe("advancePharmacyOrderStatusAction transitions", () => {
  it("moves a pending order to preparing and stamps the acting pharmacy user", async () => {
    const updatedOrder = makeOrder({
      status: "preparing",
      updated_by: PHARMACY_ID,
      updated_at: "2026-12-03T09:00:00Z",
    });
    const { supabase, update, updateStatusEq } = makeActionSupabase({
      updateData: updatedOrder,
    });
    const { advancePharmacyOrderStatusAction, revalidatePath } =
      await loadActionWith(makeProfile(), supabase);

    await expect(
      advancePharmacyOrderStatusAction({
        orderId: ORDER_ID,
        status: "preparing",
      }),
    ).resolves.toEqual({ ok: true, data: updatedOrder });

    expect(update).toHaveBeenCalledWith({
      status: "preparing",
      updated_by: PHARMACY_ID,
    });
    expect(updateStatusEq).toHaveBeenCalledWith("status", "pending");
    expect(revalidatePath).toHaveBeenCalledWith("/pharmacy");
  });

  it("moves a preparing order to delivered and stamps the delivery", async () => {
    const deliveredOrder = makeOrder({
      status: "delivered",
      updated_by: PHARMACY_ID,
      updated_at: "2026-12-03T10:30:00Z",
    });
    const { supabase, update, updateStatusEq } = makeActionSupabase({
      existing: { id: ORDER_ID, status: "preparing" },
      updateData: deliveredOrder,
    });
    const { advancePharmacyOrderStatusAction, revalidatePath } =
      await loadActionWith(makeProfile(), supabase);

    await expect(
      advancePharmacyOrderStatusAction({
        orderId: ORDER_ID,
        status: "delivered",
      }),
    ).resolves.toEqual({ ok: true, data: deliveredOrder });

    expect(update).toHaveBeenCalledWith({
      status: "delivered",
      updated_by: PHARMACY_ID,
    });
    expect(updateStatusEq).toHaveBeenCalledWith("status", "preparing");
    expect(revalidatePath).toHaveBeenCalledWith("/pharmacy");
  });

  it.each([
    {
      current: "pending" as PharmacyOrderStatus,
      target: "delivered" as PharmacyOrderStatus,
      message:
        "Cannot move a Pending order to Delivered. Orders move Pending → Preparing → Delivered.",
    },
    {
      current: "preparing" as PharmacyOrderStatus,
      target: "pending" as PharmacyOrderStatus,
      message:
        "Cannot move a Preparing order to Pending. Orders move Pending → Preparing → Delivered.",
    },
    {
      current: "pending" as PharmacyOrderStatus,
      target: "pending" as PharmacyOrderStatus,
      message:
        "Cannot move a Pending order to Pending. Orders move Pending → Preparing → Delivered.",
    },
    {
      current: "delivered" as PharmacyOrderStatus,
      target: "delivered" as PharmacyOrderStatus,
      message:
        "Cannot move a Delivered order to Delivered. Orders move Pending → Preparing → Delivered.",
    },
  ])(
    "refuses $current -> $target before any write",
    async ({ current, target, message }) => {
      const { supabase, update } = makeActionSupabase({
        existing: { id: ORDER_ID, status: current },
      });
      const { advancePharmacyOrderStatusAction, revalidatePath } =
        await loadActionWith(makeProfile(), supabase);

      await expect(
        advancePharmacyOrderStatusAction({ orderId: ORDER_ID, status: target }),
      ).resolves.toEqual({ ok: false, error: message });

      expect(update).not.toHaveBeenCalled();
      expect(revalidatePath).not.toHaveBeenCalled();
    },
  );

  it("refuses an order RLS does not return", async () => {
    const { supabase, update } = makeActionSupabase({ existing: null });
    const { advancePharmacyOrderStatusAction } = await loadActionWith(
      makeProfile(),
      supabase,
    );

    await expect(
      advancePharmacyOrderStatusAction({
        orderId: ORDER_ID,
        status: "preparing",
      }),
    ).resolves.toEqual({ ok: false, error: "Medication order not found." });

    expect(update).not.toHaveBeenCalled();
  });

  it("fails closed when the status changed between read and update", async () => {
    const { supabase, update } = makeActionSupabase({ updateData: null });
    const { advancePharmacyOrderStatusAction, revalidatePath } =
      await loadActionWith(makeProfile(), supabase);

    await expect(
      advancePharmacyOrderStatusAction({
        orderId: ORDER_ID,
        status: "preparing",
      }),
    ).resolves.toEqual({
      ok: false,
      error: "Order status changed concurrently. Refresh and try again.",
    });

    expect(update).toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("maps an UPDATE error (not the SELECT error) and skips revalidation", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const transitionFailure = makeActionSupabase({
      updateError: {
        code: "P0001",
        message: "Invalid pharmacy order transition",
      },
    });
    const first = await loadActionWith(makeProfile(), transitionFailure.supabase);

    await expect(
      first.advancePharmacyOrderStatusAction({
        orderId: ORDER_ID,
        status: "preparing",
      }),
    ).resolves.toEqual({
      ok: false,
      error: "Invalid pharmacy order transition",
    });

    expect(transitionFailure.update).toHaveBeenCalled();
    expect(first.revalidatePath).not.toHaveBeenCalled();

    vi.resetModules();

    const permissionFailure = makeActionSupabase({
      updateError: { code: "42501", message: "permission denied" },
    });
    const second = await loadActionWith(makeProfile(), permissionFailure.supabase);

    await expect(
      second.advancePharmacyOrderStatusAction({
        orderId: ORDER_ID,
        status: "preparing",
      }),
    ).resolves.toEqual(PHARMACY_AUTH_ERROR);

    expect(permissionFailure.update).toHaveBeenCalled();
    expect(second.revalidatePath).not.toHaveBeenCalled();
  });

  it("revalidates and reports an unverified update when the written row cannot be parsed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { supabase, update } = makeActionSupabase({
      updateData: { id: "not-a-uuid", status: "preparing" },
    });
    const { advancePharmacyOrderStatusAction, revalidatePath } =
      await loadActionWith(makeProfile(), supabase);

    const result = (await advancePharmacyOrderStatusAction({
      orderId: ORDER_ID,
      status: "preparing",
    })) as { ok: boolean; error: string };

    expect(update).toHaveBeenCalled();
    expect(result.ok).toBe(false);
    expect(result.error).toContain("could not be verified");
    expect(result.error).not.toBe(
      "Unable to update the medication order right now. Please try again.",
    );
    expect(revalidatePath).toHaveBeenCalledWith("/pharmacy");
  });

  it("maps 42501 and P0001 database errors cleanly", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const fetchMaybeSingle = vi
      .fn()
      .mockResolvedValueOnce({
        data: null,
        error: { code: "42501", message: "permission denied" },
      })
      .mockResolvedValueOnce({
        data: null,
        error: { code: "P0001", message: "Invalid pharmacy order transition" },
      });
    const supabase = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({ maybeSingle: fetchMaybeSingle })),
        })),
        update: vi.fn(),
      })),
    };
    const { advancePharmacyOrderStatusAction } = await loadActionWith(
      makeProfile(),
      supabase,
    );

    await expect(
      advancePharmacyOrderStatusAction({
        orderId: ORDER_ID,
        status: "preparing",
      }),
    ).resolves.toEqual(PHARMACY_AUTH_ERROR);

    await expect(
      advancePharmacyOrderStatusAction({
        orderId: ORDER_ID,
        status: "preparing",
      }),
    ).resolves.toEqual({
      ok: false,
      error: "Invalid pharmacy order transition",
    });
  });
});

describe("PharmacyPortalPage", () => {
  function makePageSupabase(options: {
    orders: unknown[] | null;
    ordersError?: PostgrestLikeError | null;
    profiles?: unknown[] | null;
    profilesError?: PostgrestLikeError | null;
  }) {
    const limit = vi.fn().mockResolvedValue({
      data: options.orders,
      error: options.ordersError ?? null,
    });
    const order = vi.fn();
    const ordersQuery = { order, limit };
    order.mockReturnValue(ordersQuery);

    const profilesIn = vi.fn().mockResolvedValue({
      data: options.profiles ?? [],
      error: options.profilesError ?? null,
    });
    const profileSelect = vi.fn(() => ({ in: profilesIn }));

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "pharmacy_orders") {
          return {
            select: vi.fn(() => ordersQuery),
          };
        }
        if (table === "profiles") {
          return {
            select: profileSelect,
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      }),
    };

    return { supabase, order, limit, profilesIn, profileSelect };
  }

  async function loadPage(
    supabase: unknown,
    pharmacyProfile: Profile = makeProfile(),
  ) {
    const requireRole = vi.fn().mockResolvedValue(pharmacyProfile);
    vi.doMock("@/lib/auth/session", () => ({ requireRole }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));

    const { default: PharmacyPortalPage } = await import(
      "@/app/pharmacy/page"
    );
    const element = (await PharmacyPortalPage()) as {
      props: {
        pharmacy: Profile;
        orders: PharmacyOrder[];
        profiles: Array<Pick<Profile, "id" | "full_name" | "role">>;
        loadError: string | null;
        skippedNotice: string | null;
        namesNotice: string | null;
        truncationNotice: string | null;
      };
    };

    return { element, requireRole };
  }

  it("loads one bounded page of orders, newest first with an id tie-break, plus the patient and doctor profiles", async () => {
    const pendingOrder = makeOrder({
      id: ORDER_ID,
      status: "pending",
      created_at: "2026-12-03T09:00:00Z",
    });
    const preparingOrder = makeOrder({
      id: ORDER_TWO_ID,
      status: "preparing",
      doctor_id: DOCTOR_TWO_ID,
      patient_id: PATIENT_TWO_ID,
      created_at: "2026-12-03T08:00:00Z",
    });
    const deliveredOrder = makeOrder({
      id: ORDER_THREE_ID,
      status: "delivered",
      doctor_id: DOCTOR_TWO_ID,
      created_at: "2026-12-03T07:00:00Z",
      updated_by: PHARMACY_ID,
    });

    const doctor = makeProfile({
      id: DOCTOR_ID,
      role: "doctor",
      full_name: "Dr. Ada",
    });
    const doctorTwo = makeProfile({
      id: DOCTOR_TWO_ID,
      role: "doctor",
      full_name: "Dr. Ben",
    });
    const patient = makeProfile({
      id: PATIENT_ID,
      role: "patient",
      full_name: "Alice Patient",
    });
    const patientTwo = makeProfile({
      id: PATIENT_TWO_ID,
      role: "patient",
      full_name: "Bob Patient",
    });

    const { supabase, order, limit, profilesIn, profileSelect } =
      makePageSupabase({
        orders: [pendingOrder, preparingOrder, deliveredOrder],
        profiles: [doctor, doctorTwo, patient, patientTwo],
      });

    const { element, requireRole } = await loadPage(supabase);

    expect(requireRole).toHaveBeenCalledWith(["pharmacy"]);
    expect(order).toHaveBeenNthCalledWith(1, "created_at", {
      ascending: false,
    });
    expect(order).toHaveBeenNthCalledWith(2, "id", { ascending: true });
    expect(limit).toHaveBeenCalledWith(QUEUE_FETCH_LIMIT);
    expect(profileSelect).toHaveBeenCalledWith("id, full_name, role");
    expect(profilesIn).toHaveBeenCalledWith(
      "id",
      expect.arrayContaining([
        DOCTOR_ID,
        DOCTOR_TWO_ID,
        PATIENT_ID,
        PATIENT_TWO_ID,
      ]),
    );
    expect(element.props.loadError).toBeNull();
    expect(element.props.skippedNotice).toBeNull();
    expect(element.props.namesNotice).toBeNull();
    expect(element.props.truncationNotice).toBeNull();
    expect(element.props.orders).toEqual([
      pendingOrder,
      preparingOrder,
      deliveredOrder,
    ]);
    expect(new Set(element.props.orders.map((item) => item.id)).size).toBe(3);
    expect(element.props.profiles).toEqual([
      { id: DOCTOR_ID, full_name: "Dr. Ada", role: "doctor" },
      { id: DOCTOR_TWO_ID, full_name: "Dr. Ben", role: "doctor" },
      { id: PATIENT_ID, full_name: "Alice Patient", role: "patient" },
      { id: PATIENT_TWO_ID, full_name: "Bob Patient", role: "patient" },
    ]);
  });

  it("renders a load error instead of an empty queue when the order query fails", async () => {
    const { supabase } = makePageSupabase({
      orders: null,
      ordersError: { message: "db down" },
    });

    const { element } = await loadPage(supabase);

    expect(element.props.orders).toEqual([]);
    expect(element.props.loadError).toBe(LOAD_ERROR);
  });

  it("renders a load error instead of an empty queue when every order row is unreadable", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { supabase, profilesIn } = makePageSupabase({
      orders: [
        { id: "not-a-uuid", status: "pending" },
        { id: "also-not-a-uuid", status: "unknown" },
      ],
    });

    const { element } = await loadPage(supabase);

    expect(element.props.orders).toEqual([]);
    expect(element.props.loadError).toBe(QUEUE_UNREADABLE_ERROR);
    expect(element.props.loadError).not.toBe(LOAD_ERROR);
    expect(profilesIn).not.toHaveBeenCalled();
  });

  it("keeps parsed orders when the profiles query fails and only flags the missing names", async () => {
    const { supabase } = makePageSupabase({
      orders: [makeOrder()],
      profiles: null,
      profilesError: { message: "profiles down" },
    });

    const { element } = await loadPage(supabase);

    expect(element.props.loadError).toBeNull();
    expect(element.props.orders).toHaveLength(1);
    expect(element.props.namesNotice).toBe(PROFILE_NAMES_UNAVAILABLE_NOTICE);
  });

  it("keeps parsed orders and surfaces invalid rows through a non-blocking notice", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const validOrder = makeOrder();
    const { supabase } = makePageSupabase({
      orders: [{ id: "not-a-uuid", status: "pending" }, validOrder],
    });

    const { element } = await loadPage(supabase);

    expect(element.props.loadError).toBeNull();
    expect(element.props.orders).toEqual([validOrder]);
    expect(element.props.skippedNotice).toBe(ORDERS_SKIPPED_NOTICE);
    expect(element.props.namesNotice).toBeNull();
  });

  it("reports unreadable profile rows separately from unreadable order rows", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { supabase } = makePageSupabase({
      orders: [makeOrder()],
      profiles: [
        makeProfile({ id: DOCTOR_ID, role: "doctor", full_name: "Dr. Ada" }),
        { id: "not-a-uuid", full_name: "Broken", role: "patient" },
      ],
    });

    const { element } = await loadPage(supabase);

    expect(element.props.loadError).toBeNull();
    expect(element.props.orders).toHaveLength(1);
    expect(element.props.skippedNotice).toBeNull();
    expect(element.props.namesNotice).toBe(PROFILE_NAMES_SKIPPED_NOTICE);
  });

  it("flags a full result page as truncated and a short page as complete", async () => {
    const fullPage = Array.from({ length: QUEUE_FETCH_LIMIT }, (_, index) =>
      makeOrder({ id: `77777777-7777-4777-8777-${String(index + 1).padStart(12, "0")}` }),
    );

    const { supabase: fullSupabase } = makePageSupabase({ orders: fullPage });
    const { element: fullElement } = await loadPage(fullSupabase);

    expect(fullElement.props.orders).toHaveLength(QUEUE_FETCH_LIMIT);
    expect(fullElement.props.loadError).toBeNull();
    expect(fullElement.props.truncationNotice).toContain(
      String(QUEUE_FETCH_LIMIT),
    );

    const { supabase: shortSupabase } = makePageSupabase({
      orders: fullPage.slice(0, QUEUE_FETCH_LIMIT - 1),
    });
    vi.resetModules();
    const { element: shortElement } = await loadPage(shortSupabase);

    expect(shortElement.props.truncationNotice).toBeNull();
  });

  it("returns an explicit empty state for a pharmacy with no orders", async () => {
    const { supabase, profilesIn } = makePageSupabase({ orders: [] });

    const { element } = await loadPage(supabase);

    expect(element.props.orders).toEqual([]);
    expect(element.props.profiles).toEqual([]);
    expect(element.props.loadError).toBeNull();
    expect(element.props.skippedNotice).toBeNull();
    expect(element.props.namesNotice).toBeNull();
    expect(element.props.truncationNotice).toBeNull();
    expect(profilesIn).not.toHaveBeenCalled();
  });
});

describe("PharmacyQueueWorkspace", () => {
  interface WorkspaceProps {
    pharmacy: Profile;
    orders: PharmacyOrder[];
    profiles: Array<Pick<Profile, "id" | "full_name" | "role">>;
    loadError: string | null;
    skippedNotice: string | null;
    namesNotice: string | null;
    truncationNotice: string | null;
  }

  async function renderWorkspace(props: WorkspaceProps): Promise<string> {
    vi.doMock("next/navigation", () => ({
      useRouter: () => ({ refresh: vi.fn() }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { PharmacyQueueWorkspace } = await import(
      "@/app/pharmacy/pharmacy-queue-workspace"
    );

    return renderToStaticMarkup(createElement(PharmacyQueueWorkspace, props));
  }

  it("renders every queued order with names, items, notes, badges, stamps, and its action", async () => {
    const doctor = makeProfile({
      id: DOCTOR_ID,
      role: "doctor",
      full_name: "Dr. Ada",
    });
    const doctorTwo = makeProfile({
      id: DOCTOR_TWO_ID,
      role: "doctor",
      full_name: "Dr. Ben",
    });
    const patient = makeProfile({
      id: PATIENT_ID,
      role: "patient",
      full_name: "Alice Patient",
    });
    const patientTwo = makeProfile({
      id: PATIENT_TWO_ID,
      role: "patient",
      full_name: "Bob Patient",
    });

    const html = await renderWorkspace({
      pharmacy: makeProfile(),
      orders: [
        makeOrder({ id: ORDER_ID, status: "pending" }),
        makeOrder({
          id: ORDER_TWO_ID,
          status: "preparing",
          doctor_id: DOCTOR_TWO_ID,
          patient_id: PATIENT_TWO_ID,
        }),
        makeOrder({
          id: ORDER_THREE_ID,
          status: "delivered",
          doctor_id: DOCTOR_TWO_ID,
          patient_id: PATIENT_TWO_ID,
          updated_by: PHARMACY_ID,
        }),
      ],
      profiles: [doctor, doctorTwo, patient, patientTwo],
      loadError: null,
      skippedNotice: null,
      namesNotice: null,
      truncationNotice: null,
    });

    expect(html.match(/Prescribed by/g)).toHaveLength(3);
    expect(html).toContain("Alice Patient");
    expect(html).toContain("Bob Patient");
    expect(html).toContain("Dr. Ada");
    expect(html).toContain("Dr. Ben");
    expect(html).toContain("Amoxicillin");
    expect(html).toContain("500mg");
    expect(html).toContain("Twice daily");
    expect(html).toContain("5 days");
    expect(html).toContain("Take after meals");
    expect(html).toContain("Penicillin allergy checked");
    expect(html).toContain("Pending");
    expect(html).toContain("Preparing");
    expect(html).toContain("Delivered");
    expect(html).toContain("Ordered:");
    expect(html).toContain("Updated:");
    expect(html).toContain("Start preparing");
    expect(html).toContain("Mark delivered");
    expect(html).toContain("no further action in v1");
  });

  it("counts an uneven queue per status instead of assuming a flat mix", async () => {
    const html = await renderWorkspace({
      pharmacy: makeProfile(),
      orders: [
        makeOrder({ id: ORDER_ID, status: "pending" }),
        makeOrder({ id: ORDER_TWO_ID, status: "pending" }),
        makeOrder({
          id: ORDER_THREE_ID,
          status: "delivered",
          updated_by: PHARMACY_ID,
        }),
      ],
      profiles: [
        makeProfile({ id: DOCTOR_ID, role: "doctor", full_name: "Dr. Ada" }),
        makeProfile({ id: PATIENT_ID, role: "patient", full_name: "Alice Patient" }),
      ],
      loadError: null,
      skippedNotice: null,
      namesNotice: null,
      truncationNotice: null,
    });

    expect(html).toContain("Pending: 2");
    expect(html).toContain("Preparing: 0");
    expect(html).toContain("Delivered: 1");
  });

  it("shows the ordered and updated timestamps independently", async () => {
    const html = await renderWorkspace({
      pharmacy: makeProfile(),
      orders: [
        makeOrder({
          created_at: "2026-12-03T09:00:00Z",
          updated_at: "2026-12-03T10:30:00Z",
        }),
      ],
      profiles: [
        makeProfile({ id: DOCTOR_ID, role: "doctor", full_name: "Dr. Ada" }),
        makeProfile({ id: PATIENT_ID, role: "patient", full_name: "Alice Patient" }),
      ],
      loadError: null,
      skippedNotice: null,
      namesNotice: null,
      truncationNotice: null,
    });

    expect(html).toContain("Ordered:");
    expect(html).toContain("09:00 AM");
    expect(html).toContain("Updated:");
    expect(html).toContain("10:30 AM");
    expect(html).toContain("Dec 3, 2026");
  });

  it("renders the empty state when no orders exist", async () => {
    const html = await renderWorkspace({
      pharmacy: makeProfile(),
      orders: [],
      profiles: [],
      loadError: null,
      skippedNotice: null,
      namesNotice: null,
      truncationNotice: null,
    });

    expect(html).toContain("No medication orders in the queue");
    expect(html).not.toContain("Prescribed by");
  });

  it("renders a load error instead of the empty state when the query fails", async () => {
    const html = await renderWorkspace({
      pharmacy: makeProfile(),
      orders: [],
      profiles: [],
      loadError: LOAD_ERROR,
      skippedNotice: null,
      namesNotice: null,
      truncationNotice: null,
    });

    expect(html).toContain(LOAD_ERROR);
    expect(html).not.toContain("No medication orders in the queue");
    expect(html).not.toContain("Pending:");
    expect(html).not.toContain("Preparing:");
    expect(html).not.toContain("Delivered:");
    expect(html).toContain("Queue unavailable");
  });

  it("renders skipped rows as a non-blocking notice beside the valid queue", async () => {
    const html = await renderWorkspace({
      pharmacy: makeProfile(),
      orders: [makeOrder()],
      profiles: [
        makeProfile({ id: DOCTOR_ID, role: "doctor", full_name: "Dr. Ada" }),
        makeProfile({ id: PATIENT_ID, role: "patient", full_name: "Alice Patient" }),
      ],
      loadError: null,
      skippedNotice: ORDERS_SKIPPED_NOTICE,
      namesNotice: null,
      truncationNotice: null,
    });

    expect(html).toContain(ORDERS_SKIPPED_NOTICE);
    expect(html).toContain('role="status"');
    expect(html).toContain("Prescribed by Dr. Ada");
    expect(html).toContain("Alice Patient");
  });

  it("renders the names and truncation notices without blocking the queue", async () => {
    const html = await renderWorkspace({
      pharmacy: makeProfile(),
      orders: [makeOrder()],
      profiles: [],
      loadError: null,
      skippedNotice: null,
      namesNotice: PROFILE_NAMES_UNAVAILABLE_NOTICE,
      truncationNotice: "Showing the first 500 medication orders.",
    });

    expect(html).toContain(PROFILE_NAMES_UNAVAILABLE_NOTICE);
    expect(html).toContain("Showing the first 500 medication orders.");
    expect(html.match(/role="status"/g)).toHaveLength(2);
    expect(html).not.toContain('role="alert"');
    expect(html).toContain("Prescribed by Unknown doctor");
    expect(html).toContain("Unknown patient");
  });

  it("hides the non-blocking notices when the load error takes over", async () => {
    const html = await renderWorkspace({
      pharmacy: makeProfile(),
      orders: [],
      profiles: [],
      loadError: LOAD_ERROR,
      skippedNotice: ORDERS_SKIPPED_NOTICE,
      namesNotice: PROFILE_NAMES_UNAVAILABLE_NOTICE,
      truncationNotice: "Showing the first 500 medication orders.",
    });

    expect(html).toContain(LOAD_ERROR);
    expect(html).not.toContain(ORDERS_SKIPPED_NOTICE);
    expect(html).not.toContain(PROFILE_NAMES_UNAVAILABLE_NOTICE);
    expect(html).not.toContain("Showing the first 500 medication orders.");
  });
});

describe("delivered status reflects in the Doctor and Patient portals (R3)", () => {
  const deliveredOrder = () =>
    makeOrder({
      status: "delivered",
      updated_by: PHARMACY_ID,
      updated_at: "2026-12-03T10:30:00Z",
    });

  it("shows Delivered on the prescribing doctor's order panel", async () => {
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { DoctorOrdersPanel } = await import(
      "@/app/doctor/doctor-orders-panel"
    );

    const html = renderToStaticMarkup(
      createElement(DoctorOrdersPanel, {
        appointmentId: APPOINTMENT_ID,
        isActiveAppointment: false,
        pharmacyOrders: [deliveredOrder()],
        labOrders: [],
        onFeedback: vi.fn(),
        onOrderCreated: vi.fn(),
      }),
    );

    expect(html).toContain("Delivered");
    expect(html).toContain("Amoxicillin");
  });

  it("shows Delivered on the patient's appointment card", async () => {
    vi.doMock("next/navigation", () => ({
      useRouter: () => ({ refresh: vi.fn() }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { PatientPortalWorkspace } = await import(
      "@/app/patient/patient-portal-workspace"
    );

    const html = renderToStaticMarkup(
      createElement(PatientPortalWorkspace, {
        patientName: "Alice Patient",
        doctors: [
          makeProfile({ id: DOCTOR_ID, role: "doctor", full_name: "Dr. Ada" }),
        ],
        availableSlots: [],
        appointments: [makeAppointment()],
        appointmentSlots: [makeSlot()],
        pharmacyOrders: [deliveredOrder()],
      }),
    );

    expect(html).toContain("Delivered");
    expect(html).toContain("Amoxicillin");
  });
});
