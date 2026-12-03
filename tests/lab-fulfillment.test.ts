import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type SaveLabResultNotesInput,
  saveLabResultNotesSchema,
  type UpdateLabOrderStatusInput,
  updateLabOrderStatusSchema,
  uploadLabReportSchema,
} from "@/lib/lab/schemas";
import { LAB_ORDER_SELECT_COLUMNS } from "@/lib/lab/select-columns";
import {
  MAX_CLINIC_FILE_BYTES,
  type Appointment,
  type LabOrder,
  type LabOrderStatus,
  labOrderSchema,
  type Profile,
  type Slot,
} from "@/lib/types/domain";
const LAB_ID = "11111111-1111-4111-8111-111111111111";
const DOCTOR_ID = "22222222-2222-4222-8222-222222222222";
const DOCTOR_TWO_ID = "99999999-9999-4999-8999-999999999991";
const PATIENT_ID = "33333333-3333-4333-8333-333333333333";
const PATIENT_TWO_ID = "99999999-9999-4999-8999-999999999992";
const APPOINTMENT_ID = "55555555-5555-4555-8555-555555555551";
const SLOT_ID = "44444444-4444-4444-8444-444444444444";
const ORDER_ID = "77777777-7777-4777-8777-777777777771";
const ORDER_TWO_ID = "77777777-7777-4777-8777-777777777772";
const ORDER_THREE_ID = "77777777-7777-4777-8777-777777777773";

const LAB_AUTH_ERROR = {
  ok: false,
  error: "Only active lab staff can perform this action.",
} as const;

const LOAD_ERROR =
  "Unable to load the test queue right now. Please refresh and try again.";
const ROWS_SKIPPED_NOTICE =
  "Some records could not be verified and are hidden. Please refresh or contact clinic support.";
const PROFILES_SKIPPED_NOTICE =
  "Some patient or doctor names could not be verified. Orders are shown with placeholder names.";
const NAMES_UNAVAILABLE_NOTICE =
  "Patient and doctor names are unavailable right now. Orders are shown without names.";
const UPDATED_UNVERIFIED_ERROR =
  "The lab order was updated, but the new state could not be verified. Refresh to see it.";
const UPLOADED_UNVERIFIED_ERROR =
  "The report was uploaded, but its record could not be verified. Refresh to see it.";
const COMPLETED_RESULT_ERROR =
  "Completed lab orders are locked. Results and the report can no longer be changed.";
const COMPLETED_STATUS_ERROR =
  "Completed lab orders can no longer be updated.";
const COMPLETION_REQUIRES_RESULT_ERROR =
  "Add result notes or attach a report before completing this test.";
const CONCURRENT_STATUS_ERROR =
  "Order status changed concurrently. Refresh and try again.";

interface PostgrestLikeError {
  code?: string;
  message?: string;
}

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  const role = overrides.role ?? "lab";
  return {
    id: overrides.id ?? LAB_ID,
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

function makeLabOrder(overrides: Partial<LabOrder> = {}): LabOrder {
  return {
    id: overrides.id ?? ORDER_ID,
    appointment_id: overrides.appointment_id ?? APPOINTMENT_ID,
    patient_id: overrides.patient_id ?? PATIENT_ID,
    doctor_id: overrides.doctor_id ?? DOCTOR_ID,
    test_name: overrides.test_name ?? "Complete Blood Count (CBC)",
    status: overrides.status ?? "ordered",
    clinical_notes: overrides.clinical_notes ?? "Fasting sample required",
    result_notes: overrides.result_notes ?? null,
    report_storage_path: overrides.report_storage_path ?? null,
    report_file_name: overrides.report_file_name ?? null,
    report_mime_type: overrides.report_mime_type ?? null,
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

const PDF_MAGIC_BYTES = new Uint8Array([
  0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37,
]);

function makePdfFile(name = "result.pdf"): File {
  return new File([PDF_MAGIC_BYTES], name, { type: "application/pdf" });
}

function makeReportFormData(orderId = ORDER_ID, file: File = makePdfFile()) {
  const formData = new FormData();
  formData.set("orderId", orderId);
  formData.set("file", file);
  return formData;
}

interface MutationMockOptions {
  existing?: Record<string, unknown> | null;
  fetchError?: PostgrestLikeError | null;
  updateData?: unknown;
  updateError?: PostgrestLikeError | null;
}

function makeMutationSupabase(options: MutationMockOptions = {}) {
  const {
    existing = {
      id: ORDER_ID,
      status: "ordered",
      result_notes: null,
      report_storage_path: null,
      updated_at: "2026-12-02T00:00:00Z",
    },
    fetchError = null,
    updateData = makeLabOrder({
      status: "sample_collected",
      updated_by: LAB_ID,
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
  const updateEq = vi.fn();
  const updateIs = vi.fn();
  const updateChain = { eq: updateEq, is: updateIs, select: updateSelect };
  updateEq.mockReturnValue(updateChain);
  updateIs.mockReturnValue(updateChain);
  const update = vi.fn(() => updateChain);

  const supabase = {
    from: vi.fn(() => ({ select: fetchSelect, update })),
  };

  return {
    supabase,
    update,
    updateEq,
    updateIs,
    updateSelect,
    updateMaybeSingle,
    fetchMaybeSingle,
  };
}

interface UploadMockOptions extends MutationMockOptions {
  storageError?: PostgrestLikeError | null;
  removeError?: PostgrestLikeError | null;
}

function makeUploadSupabase(options: UploadMockOptions = {}) {
  const mutation = makeMutationSupabase(options);
  const upload = vi
    .fn()
    .mockResolvedValue({ data: null, error: options.storageError ?? null });
  const remove = vi
    .fn()
    .mockResolvedValue({ data: null, error: options.removeError ?? null });
  const storageFrom = vi.fn(() => ({ upload, remove }));

  const supabase = {
    ...mutation.supabase,
    storage: { from: storageFrom },
  };

  return { ...mutation, supabase, upload, remove, storageFrom };
}

async function loadLabActions(profile: Profile | null, supabase: unknown) {
  const createClient = vi.fn().mockResolvedValue(supabase);
  const revalidatePath = vi.fn();

  vi.doMock("@/lib/auth/session", () => ({
    getSessionProfile: vi.fn().mockResolvedValue(profile),
  }));
  vi.doMock("@/lib/supabase/server", () => ({ createClient }));
  vi.doMock("next/cache", () => ({ revalidatePath }));

  const actions = await import("@/lib/lab/actions");

  return { ...actions, createClient, revalidatePath };
}

afterEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("lab fulfillment schemas", () => {
  it("accepts a valid order id and known status", () => {
    for (const status of [
      "ordered",
      "sample_collected",
      "completed",
    ] as const) {
      expect(
        updateLabOrderStatusSchema.safeParse({ orderId: ORDER_ID, status })
          .success,
      ).toBe(true);
    }
  });

  it("rejects malformed order ids and unknown statuses", () => {
    expect(
      updateLabOrderStatusSchema.safeParse({
        orderId: "not-a-uuid",
        status: "sample_collected",
      }).success,
    ).toBe(false);

    expect(
      updateLabOrderStatusSchema.safeParse({
        orderId: ORDER_ID,
        status: "cancelled",
      }).success,
    ).toBe(false);
  });

  it("trims result notes, turns blanks into null, and bounds their length", () => {
    expect(
      saveLabResultNotesSchema.parse({
        orderId: ORDER_ID,
        resultNotes: "  Haemoglobin 13.4 g/dL  ",
      }).resultNotes,
    ).toBe("Haemoglobin 13.4 g/dL");

    expect(
      saveLabResultNotesSchema.parse({
        orderId: ORDER_ID,
        resultNotes: "   ",
      }).resultNotes,
    ).toBeNull();

    expect(
      saveLabResultNotesSchema.parse({ orderId: ORDER_ID, resultNotes: null })
        .resultNotes,
    ).toBeNull();

    expect(
      saveLabResultNotesSchema.safeParse({ orderId: ORDER_ID }).success,
    ).toBe(false);

    expect(
      saveLabResultNotesSchema.safeParse({
        orderId: ORDER_ID,
        resultNotes: "x".repeat(4001),
      }).success,
    ).toBe(false);
  });

  it("validates the report upload order id", () => {
    expect(
      uploadLabReportSchema.safeParse({ orderId: ORDER_ID }).success,
    ).toBe(true);
    expect(
      uploadLabReportSchema.safeParse({ orderId: "bad" }).success,
    ).toBe(false);
  });
});

describe("lab order projection", () => {
  it("selects exactly the lab order schema columns in the page and the actions", async () => {
    vi.doMock("@/lib/auth/session", () => ({
      requireRole: vi.fn(),
      getSessionProfile: vi.fn(),
    }));
    vi.doMock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));
    vi.doMock("next/navigation", () => ({
      useRouter: () => ({ refresh: vi.fn() }),
    }));

    const pageModule = await import("@/app/lab/page");

    const expected = new Set(Object.keys(labOrderSchema.shape));

    for (const columns of [
      pageModule.LAB_ORDER_SELECT_COLUMNS,
      LAB_ORDER_SELECT_COLUMNS,
    ]) {
      const selected = columns.split(",").map((column) => column.trim());
      expect(selected).toHaveLength(expected.size);
      expect(new Set(selected)).toEqual(expected);
    }
  });
});

describe("lab actions role isolation", () => {
  it("refuses doctor, pharmacy, patient, admin, inactive lab, and anonymous callers before touching the database", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const deniedProfiles: Array<Profile | null> = [
      makeProfile({ role: "doctor" }),
      makeProfile({ role: "pharmacy" }),
      makeProfile({ role: "patient" }),
      makeProfile({ role: "admin" }),
      makeProfile({ role: "lab", status: "inactive" }),
      null,
    ];

    for (const deniedProfile of deniedProfiles) {
      const { supabase } = makeMutationSupabase();
      const {
        updateLabOrderStatusAction,
        saveLabResultNotesAction,
        uploadLabReportAction,
        createClient,
      } = await loadLabActions(deniedProfile, supabase);

      await expect(
        updateLabOrderStatusAction({
          orderId: ORDER_ID,
          status: "sample_collected",
        }),
      ).resolves.toEqual(LAB_AUTH_ERROR);

      await expect(
        saveLabResultNotesAction({ orderId: ORDER_ID, resultNotes: "Note" }),
      ).resolves.toEqual(LAB_AUTH_ERROR);

      await expect(
        uploadLabReportAction(makeReportFormData()),
      ).resolves.toEqual(LAB_AUTH_ERROR);

      expect(createClient).not.toHaveBeenCalled();

      vi.resetModules();
    }
  });

  it("rejects invalid status input before touching the database", async () => {
    const { supabase } = makeMutationSupabase();
    const { updateLabOrderStatusAction, createClient } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      updateLabOrderStatusAction({
        orderId: "bad-id",
        status: "sample_collected",
      }),
    ).resolves.toEqual({
      ok: false,
      error: "Select a valid lab order.",
    });

    await expect(
      updateLabOrderStatusAction({
        orderId: ORDER_ID,
        status: "cancelled",
      } as unknown as UpdateLabOrderStatusInput),
    ).resolves.toEqual({
      ok: false,
      error: "Select a valid order status.",
    });

    expect(createClient).not.toHaveBeenCalled();
  });
});

describe("updateLabOrderStatusAction", () => {
  it("marks an ordered test's sample collected and stamps the acting lab user", async () => {
    const updatedOrder = makeLabOrder({
      status: "sample_collected",
      updated_by: LAB_ID,
      updated_at: "2026-12-03T09:00:00Z",
    });
    const { supabase, update, updateEq } = makeMutationSupabase({
      updateData: updatedOrder,
    });
    const { updateLabOrderStatusAction, revalidatePath } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      updateLabOrderStatusAction({
        orderId: ORDER_ID,
        status: "sample_collected",
      }),
    ).resolves.toEqual({ ok: true, data: updatedOrder });

    expect(update).toHaveBeenCalledWith({
      status: "sample_collected",
      updated_by: LAB_ID,
    });
    expect(updateEq).toHaveBeenCalledWith("status", "ordered");
    expect(revalidatePath).toHaveBeenCalledWith("/lab");
  });

  it.each([
    {
      current: "ordered" as LabOrderStatus,
      target: "completed" as LabOrderStatus,
      resultNotes: "Ready",
      reportPath: null,
      message:
        "Cannot move an Ordered test to Completed. Tests move Ordered → Sample collected → Completed.",
    },
    {
      current: "ordered" as LabOrderStatus,
      target: "ordered" as LabOrderStatus,
      resultNotes: null,
      reportPath: null,
      message:
        "Cannot move an Ordered test to Ordered. Tests move Ordered → Sample collected → Completed.",
    },
    {
      current: "sample_collected" as LabOrderStatus,
      target: "ordered" as LabOrderStatus,
      resultNotes: null,
      reportPath: null,
      message:
        "Cannot move a Sample collected test to Ordered. Tests move Ordered → Sample collected → Completed.",
    },
  ])(
    "refuses $current -> $target before any write",
    async ({ current, target, resultNotes, reportPath, message }) => {
      const { supabase, update } = makeMutationSupabase({
        existing: {
          id: ORDER_ID,
          status: current,
          result_notes: resultNotes,
          report_storage_path: reportPath,
        },
      });
      const { updateLabOrderStatusAction, revalidatePath } =
        await loadLabActions(makeProfile(), supabase);

      await expect(
        updateLabOrderStatusAction({ orderId: ORDER_ID, status: target }),
      ).resolves.toEqual({ ok: false, error: message });

      expect(update).not.toHaveBeenCalled();
      expect(revalidatePath).not.toHaveBeenCalled();
    },
  );

  it("refuses to edit a completed order", async () => {
    const { supabase, update } = makeMutationSupabase({
      existing: {
        id: ORDER_ID,
        status: "completed",
        result_notes: "All values within range",
        report_storage_path: `lab-reports/${ORDER_ID}/report.pdf`,
      },
    });
    const { updateLabOrderStatusAction } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      updateLabOrderStatusAction({ orderId: ORDER_ID, status: "completed" }),
    ).resolves.toEqual({ ok: false, error: COMPLETED_STATUS_ERROR });

    expect(update).not.toHaveBeenCalled();
  });

  it("refuses completion when there is neither a result note nor a report", async () => {
    const { supabase, update } = makeMutationSupabase({
      existing: {
        id: ORDER_ID,
        status: "sample_collected",
        result_notes: "   ",
        report_storage_path: null,
      },
    });
    const { updateLabOrderStatusAction, revalidatePath } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      updateLabOrderStatusAction({ orderId: ORDER_ID, status: "completed" }),
    ).resolves.toEqual({
      ok: false,
      error: COMPLETION_REQUIRES_RESULT_ERROR,
    });

    expect(update).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([
    { label: "result notes", resultNotes: "Within range", reportPath: null },
    {
      label: "a report",
      resultNotes: null,
      reportPath: `lab-reports/${ORDER_ID}/report.pdf`,
    },
  ])(
    "completes a sample_collected test with $label",
    async ({ resultNotes, reportPath }) => {
      const completedOrder = makeLabOrder({
        status: "completed",
        result_notes: resultNotes,
        report_storage_path: reportPath,
        updated_by: LAB_ID,
        updated_at: "2026-12-03T10:00:00Z",
      });
      const { supabase, update, updateEq } = makeMutationSupabase({
        existing: {
          id: ORDER_ID,
          status: "sample_collected",
          result_notes: resultNotes,
          report_storage_path: reportPath,
        },
        updateData: completedOrder,
      });
      const { updateLabOrderStatusAction, revalidatePath } =
        await loadLabActions(makeProfile(), supabase);

      await expect(
        updateLabOrderStatusAction({ orderId: ORDER_ID, status: "completed" }),
      ).resolves.toEqual({ ok: true, data: completedOrder });

      expect(update).toHaveBeenCalledWith({
        status: "completed",
        updated_by: LAB_ID,
      });
      expect(updateEq).toHaveBeenCalledWith(
        "status",
        "sample_collected",
      );
      expect(revalidatePath).toHaveBeenCalledWith("/lab");
    },
  );

  it("refuses an order RLS does not return", async () => {
    const { supabase, update } = makeMutationSupabase({ existing: null });
    const { updateLabOrderStatusAction } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      updateLabOrderStatusAction({
        orderId: ORDER_ID,
        status: "sample_collected",
      }),
    ).resolves.toEqual({ ok: false, error: "Lab order not found." });

    expect(update).not.toHaveBeenCalled();
  });

  it("fails closed when the status changed between read and update", async () => {
    const { supabase, update } = makeMutationSupabase({ updateData: null });
    const { updateLabOrderStatusAction, revalidatePath } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      updateLabOrderStatusAction({
        orderId: ORDER_ID,
        status: "sample_collected",
      }),
    ).resolves.toEqual({ ok: false, error: CONCURRENT_STATUS_ERROR });

    expect(update).toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("revalidates and reports honestly when the updated row fails validation", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { supabase } = makeMutationSupabase({
      updateData: { id: ORDER_ID, status: "sample_collected" },
    });
    const { updateLabOrderStatusAction, revalidatePath } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      updateLabOrderStatusAction({
        orderId: ORDER_ID,
        status: "sample_collected",
      }),
    ).resolves.toEqual({ ok: false, error: UPDATED_UNVERIFIED_ERROR });

    expect(revalidatePath).toHaveBeenCalledWith("/lab");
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
        data: { id: ORDER_ID, status: "ordered" },
        error: null,
      });
    const updateMaybeSingle = vi.fn().mockResolvedValue({
      data: null,
      error: {
        code: "P0001",
        message:
          "Add result notes or attach a report before completing this test.",
      },
    });

    const supabase = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({ maybeSingle: fetchMaybeSingle })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              select: vi.fn(() => ({ maybeSingle: updateMaybeSingle })),
            })),
          })),
        })),
      })),
    };

    const { updateLabOrderStatusAction } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      updateLabOrderStatusAction({
        orderId: ORDER_ID,
        status: "sample_collected",
      }),
    ).resolves.toEqual(LAB_AUTH_ERROR);

    await expect(
      updateLabOrderStatusAction({
        orderId: ORDER_ID,
        status: "sample_collected",
      }),
    ).resolves.toEqual({
      ok: false,
      error:
        "Add result notes or attach a report before completing this test.",
    });
  });
});

describe("saveLabResultNotesAction", () => {
  it("saves trimmed notes on an ordered test and stamps the acting lab user", async () => {
    const updatedOrder = makeLabOrder({
      result_notes: "Haemoglobin 13.4 g/dL",
      updated_by: LAB_ID,
      updated_at: "2026-12-03T09:00:00Z",
    });
    const { supabase, update, updateEq } = makeMutationSupabase({
      updateData: updatedOrder,
    });
    const { saveLabResultNotesAction, revalidatePath } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      saveLabResultNotesAction({
        orderId: ORDER_ID,
        resultNotes: "  Haemoglobin 13.4 g/dL  ",
      }),
    ).resolves.toEqual({ ok: true, data: updatedOrder });

    expect(update).toHaveBeenCalledWith({
      result_notes: "Haemoglobin 13.4 g/dL",
      updated_by: LAB_ID,
    });
    expect(updateEq).toHaveBeenCalledWith("status", "ordered");
    expect(updateEq).toHaveBeenCalledWith(
      "updated_at",
      "2026-12-02T00:00:00Z",
    );
    expect(revalidatePath).toHaveBeenCalledWith("/lab");
  });

  it("clears the notes when the lab user submits a blank value", async () => {
    const clearedOrder = makeLabOrder({ result_notes: null });
    const { supabase, update } = makeMutationSupabase({
      existing: {
        id: ORDER_ID,
        status: "sample_collected",
        result_notes: "Old note",
        report_storage_path: null,
        updated_at: "2026-12-02T00:00:00Z",
      },
      updateData: clearedOrder,
    });
    const { saveLabResultNotesAction } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      saveLabResultNotesAction({ orderId: ORDER_ID, resultNotes: "   " }),
    ).resolves.toEqual({ ok: true, data: clearedOrder });

    expect(update).toHaveBeenCalledWith({
      result_notes: null,
      updated_by: LAB_ID,
    });
  });

  it("refuses to edit notes on a completed order", async () => {
    const { supabase, update } = makeMutationSupabase({
      existing: { id: ORDER_ID, status: "completed" },
    });
    const { saveLabResultNotesAction } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      saveLabResultNotesAction({
        orderId: ORDER_ID,
        resultNotes: "Attempted edit",
      }),
    ).resolves.toEqual({ ok: false, error: COMPLETED_RESULT_ERROR });

    expect(update).not.toHaveBeenCalled();
  });

  it("fails closed when the status changed between read and update", async () => {
    const { supabase, update } = makeMutationSupabase({ updateData: null });
    const { saveLabResultNotesAction } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      saveLabResultNotesAction({ orderId: ORDER_ID, resultNotes: "Note" }),
    ).resolves.toEqual({ ok: false, error: CONCURRENT_STATUS_ERROR });

    expect(update).toHaveBeenCalled();
  });

  it("rejects a missing resultNotes field instead of clearing stored notes", async () => {
    const { supabase, update } = makeMutationSupabase({
      existing: {
        id: ORDER_ID,
        status: "sample_collected",
        result_notes: "Stored note",
        report_storage_path: null,
        updated_at: "2026-12-02T00:00:00Z",
      },
    });
    const { saveLabResultNotesAction, createClient } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      saveLabResultNotesAction({
        orderId: ORDER_ID,
      } as unknown as SaveLabResultNotesInput),
    ).resolves.toEqual({
      ok: false,
      error:
        "Enter result notes as text, or save a blank value to clear them.",
    });

    expect(createClient).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("rejects notes longer than the configured bound before any write", async () => {
    const { supabase, update } = makeMutationSupabase();
    const { saveLabResultNotesAction, createClient } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      saveLabResultNotesAction({
        orderId: ORDER_ID,
        resultNotes: "x".repeat(4001),
      } as SaveLabResultNotesInput),
    ).resolves.toEqual({
      ok: false,
      error: "Result notes must be 4000 characters or fewer.",
    });

    expect(createClient).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("refuses an order RLS does not return", async () => {
    const { supabase } = makeMutationSupabase({ existing: null });
    const { saveLabResultNotesAction } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      saveLabResultNotesAction({ orderId: ORDER_ID, resultNotes: "Note" }),
    ).resolves.toEqual({ ok: false, error: "Lab order not found." });
  });
});

describe("uploadLabReportAction", () => {
  it("stores a valid report under the order folder and records its metadata", async () => {
    const storagePath = `lab-reports/${ORDER_ID}/generated-CBC_Report__.pdf`;
    const updatedOrder = makeLabOrder({
      report_storage_path: storagePath,
      report_file_name: "CBC_Report__.pdf",
      report_mime_type: "application/pdf",
      updated_by: LAB_ID,
      updated_at: "2026-12-03T09:30:00Z",
    });
    const { supabase, update, updateEq, updateIs, upload, remove } =
      makeUploadSupabase({ updateData: updatedOrder });
    const { uploadLabReportAction, revalidatePath } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      uploadLabReportAction(
        makeReportFormData(ORDER_ID, makePdfFile("CBC Report!!.pdf")),
      ),
    ).resolves.toEqual({ ok: true, data: updatedOrder });

    expect(upload).toHaveBeenCalledTimes(1);
    const [storedPath, storedFile, storedOptions] = upload.mock.calls[0] ?? [];
    expect(storedPath).toMatch(
      new RegExp(`^lab-reports/${ORDER_ID}/[0-9a-f-]+-CBC_Report__\\.pdf$`),
    );
    expect(storedFile).toBeInstanceOf(File);
    expect(storedOptions).toEqual({
      contentType: "application/pdf",
      upsert: false,
    });

    expect(update).toHaveBeenCalledWith({
      report_storage_path: storedPath,
      report_file_name: "CBC_Report__.pdf",
      report_mime_type: "application/pdf",
      updated_by: LAB_ID,
    });
    expect(updateEq).toHaveBeenCalledWith("status", "ordered");
    expect(updateIs).toHaveBeenCalledWith("report_storage_path", null);
    expect(updateEq).not.toHaveBeenCalledWith(
      "updated_at",
      expect.anything(),
    );
    expect(remove).not.toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledWith("/lab");
  });

  it("removes the superseded report object when replacing a pre-completion report", async () => {
    const oldPath = `lab-reports/${ORDER_ID}/old-report.pdf`;
    const newPath = `lab-reports/${ORDER_ID}/new-report.pdf`;
    const updatedOrder = makeLabOrder({
      report_storage_path: newPath,
      report_file_name: "new-report.pdf",
      report_mime_type: "application/pdf",
      updated_by: LAB_ID,
    });
    const { supabase, updateEq, updateIs, remove } = makeUploadSupabase({
      existing: {
        id: ORDER_ID,
        status: "sample_collected",
        result_notes: null,
        report_storage_path: oldPath,
        updated_at: "2026-12-02T00:00:00Z",
      },
      updateData: updatedOrder,
    });
    const { uploadLabReportAction } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      uploadLabReportAction(
        makeReportFormData(ORDER_ID, makePdfFile("new-report.pdf")),
      ),
    ).resolves.toEqual({ ok: true, data: updatedOrder });

    expect(updateEq).toHaveBeenCalledWith("report_storage_path", oldPath);
    expect(updateIs).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith([oldPath]);
  });

  it.each([
    {
      label: "an unsupported type",
      file: () => new File([PDF_MAGIC_BYTES], "note.txt", { type: "text/plain" }),
      message: "Only PDF, PNG, JPEG, and WebP files are allowed.",
    },
    {
      label: "contents that do not match the declared type",
      file: () =>
        new File([new Uint8Array([1, 2, 3, 4])], "fake.pdf", {
          type: "application/pdf",
        }),
      message:
        "File contents do not match an allowed PDF, PNG, JPEG, or WebP format.",
    },
    {
      label: "a file over 10 MB",
      file: () =>
        new File(
          [new Uint8Array(MAX_CLINIC_FILE_BYTES + 1)],
          "too-big.pdf",
          { type: "application/pdf" },
        ),
      message: "Report file must be 10 MB or smaller.",
    },
    {
      label: "an empty file",
      file: () =>
        new File([new Uint8Array(0)], "empty.pdf", {
          type: "application/pdf",
        }),
      message: "Selected file is empty. Please choose a valid report file.",
    },
  ])(
    "refuses $label before touching storage or the order",
    async ({ file, message }) => {
      const { supabase, upload, update } = makeUploadSupabase();
      const { uploadLabReportAction, createClient } = await loadLabActions(
        makeProfile(),
        supabase,
      );

      await expect(
        uploadLabReportAction(makeReportFormData(ORDER_ID, file())),
      ).resolves.toEqual({ ok: false, error: message });

      expect(createClient).not.toHaveBeenCalled();
      expect(upload).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
    },
  );

  it("refuses a missing file", async () => {
    const { supabase } = makeUploadSupabase();
    const { uploadLabReportAction, createClient } = await loadLabActions(
      makeProfile(),
      supabase,
    );
    const formData = new FormData();
    formData.set("orderId", ORDER_ID);

    await expect(uploadLabReportAction(formData)).resolves.toEqual({
      ok: false,
      error: "Please select a report file to upload.",
    });
    expect(createClient).not.toHaveBeenCalled();
  });

  it("refuses to replace a report on a completed order before storing anything", async () => {
    const { supabase, upload, update } = makeUploadSupabase({
      existing: {
        id: ORDER_ID,
        status: "completed",
        result_notes: "Done",
        report_storage_path: `lab-reports/${ORDER_ID}/report.pdf`,
      },
    });
    const { uploadLabReportAction } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      uploadLabReportAction(makeReportFormData()),
    ).resolves.toEqual({ ok: false, error: COMPLETED_RESULT_ERROR });

    expect(upload).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("refuses an order RLS does not return", async () => {
    const { supabase, upload } = makeUploadSupabase({ existing: null });
    const { uploadLabReportAction } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      uploadLabReportAction(makeReportFormData()),
    ).resolves.toEqual({ ok: false, error: "Lab order not found." });

    expect(upload).not.toHaveBeenCalled();
  });

  it("does not write metadata when storage refuses the upload", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { supabase, update, remove } = makeUploadSupabase({
      storageError: { message: "storage down" },
    });
    const { uploadLabReportAction, revalidatePath } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      uploadLabReportAction(makeReportFormData()),
    ).resolves.toEqual({
      ok: false,
      error: "Unable to upload the lab report right now. Please try again.",
    });

    expect(update).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("removes the uploaded object when the metadata update fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { supabase, update, remove, upload } = makeUploadSupabase({
      updateError: {
        code: "P0001",
        message: COMPLETED_RESULT_ERROR,
      },
    });
    const { uploadLabReportAction, revalidatePath } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      uploadLabReportAction(makeReportFormData()),
    ).resolves.toEqual({ ok: false, error: COMPLETED_RESULT_ERROR });

    expect(update).toHaveBeenCalled();
    expect(upload).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith([upload.mock.calls[0]?.[0]]);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("removes the uploaded object when the status changed concurrently", async () => {
    const { supabase, remove, upload } = makeUploadSupabase({
      updateData: null,
    });
    const { uploadLabReportAction } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      uploadLabReportAction(makeReportFormData()),
    ).resolves.toEqual({ ok: false, error: CONCURRENT_STATUS_ERROR });

    expect(remove).toHaveBeenCalledWith([upload.mock.calls[0]?.[0]]);
  });

  it("removes the uploaded object when the metadata write throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { supabase, updateMaybeSingle, remove, upload } =
      makeUploadSupabase();
    updateMaybeSingle.mockRejectedValueOnce(new Error("connection reset"));
    const { uploadLabReportAction } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      uploadLabReportAction(makeReportFormData()),
    ).resolves.toEqual({
      ok: false,
      error: "Unable to upload the lab report right now. Please try again.",
    });

    expect(remove).toHaveBeenCalledWith([upload.mock.calls[0]?.[0]]);
  });

  it("keeps the stored report and reports honestly when the metadata fails validation", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { supabase, remove } = makeUploadSupabase({
      updateData: { id: ORDER_ID, status: "ordered" },
    });
    const { uploadLabReportAction, revalidatePath } = await loadLabActions(
      makeProfile(),
      supabase,
    );

    await expect(
      uploadLabReportAction(makeReportFormData()),
    ).resolves.toEqual({ ok: false, error: UPLOADED_UNVERIFIED_ERROR });

    expect(revalidatePath).toHaveBeenCalledWith("/lab");
    expect(remove).not.toHaveBeenCalled();
  });
});

describe("LabPortalPage", () => {
  function makePageSupabase(options: {
    orders: unknown[] | null;
    ordersError?: PostgrestLikeError | null;
    profiles?: unknown[] | null;
    profilesError?: PostgrestLikeError | null;
  }) {
    const limit = vi.fn(() =>
      Promise.resolve({
        data: options.orders,
        error: options.ordersError ?? null,
      }),
    );
    const order = vi.fn();
    const orderChain = { order, limit };
    order.mockReturnValue(orderChain);

    const profilesIn = vi.fn().mockResolvedValue({
      data: options.profiles ?? [],
      error: options.profilesError ?? null,
    });
    const profileSelect = vi.fn(() => ({ in: profilesIn }));

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "lab_orders") {
          return {
            select: vi.fn(() => ({ order })),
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
    labProfile: Profile = makeProfile(),
  ) {
    const requireRole = vi.fn().mockResolvedValue(labProfile);
    vi.doMock("@/lib/auth/session", () => ({ requireRole }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { default: LabPortalPage } = await import("@/app/lab/page");
    const element = (await LabPortalPage()) as {
      props: {
        lab: Profile;
        orders: LabOrder[];
        profiles: Array<Pick<Profile, "id" | "full_name" | "role">>;
        loadError: string | null;
        skippedNotice: string | null;
        profileNotice: string | null;
        truncatedNotice: string | null;
      };
    };

    return { element, requireRole };
  }

  it("loads every order once, newest first, with the patient and doctor profiles", async () => {
    const orderedTest = makeLabOrder({
      id: ORDER_ID,
      status: "ordered",
      created_at: "2026-12-03T09:00:00Z",
    });
    const collectedTest = makeLabOrder({
      id: ORDER_TWO_ID,
      status: "sample_collected",
      doctor_id: DOCTOR_TWO_ID,
      patient_id: PATIENT_TWO_ID,
      created_at: "2026-12-03T08:00:00Z",
    });
    const completedTest = makeLabOrder({
      id: ORDER_THREE_ID,
      status: "completed",
      doctor_id: DOCTOR_TWO_ID,
      created_at: "2026-12-03T07:00:00Z",
      result_notes: "Within range",
      report_storage_path: `lab-reports/${ORDER_THREE_ID}/report.pdf`,
      report_file_name: "report.pdf",
      report_mime_type: "application/pdf",
      updated_by: LAB_ID,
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
        orders: [orderedTest, collectedTest, completedTest],
        profiles: [doctor, doctorTwo, patient, patientTwo],
      });

    const { element, requireRole } = await loadPage(supabase);

    expect(requireRole).toHaveBeenCalledWith(["lab"]);
    expect(order).toHaveBeenCalledWith("created_at", { ascending: false });
    expect(order).toHaveBeenCalledWith("id", { ascending: true });
    expect(limit).toHaveBeenCalledWith(500);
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
    expect(element.props.orders).toEqual([
      orderedTest,
      collectedTest,
      completedTest,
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

  it("keeps orders and shows a names notice when the profiles query fails", async () => {
    const order = makeLabOrder();
    const { supabase } = makePageSupabase({
      orders: [order],
      profiles: null,
      profilesError: { message: "profiles down" },
    });

    const { element } = await loadPage(supabase);

    expect(element.props.orders).toEqual([order]);
    expect(element.props.loadError).toBeNull();
    expect(element.props.profileNotice).toBe(NAMES_UNAVAILABLE_NOTICE);
  });

  it("keeps orders and notices skipped profile rows separately from skipped orders", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { supabase } = makePageSupabase({
      orders: [makeLabOrder()],
      profiles: [
        { id: PATIENT_ID, full_name: "Alice Patient", role: "patient" },
        { id: "not-a-uuid" },
      ],
    });

    const { element } = await loadPage(supabase);

    expect(element.props.orders).toHaveLength(1);
    expect(element.props.skippedNotice).toBeNull();
    expect(element.props.profileNotice).toBe(PROFILES_SKIPPED_NOTICE);
  });

  it("shows a truncation notice when the queue page is full", async () => {
    const orders = Array.from({ length: 500 }, (_, index) =>
      makeLabOrder({
        id: `77777777-7777-4777-8777-${String(index).padStart(12, "0")}`,
      }),
    );
    const { supabase } = makePageSupabase({ orders });

    const { element } = await loadPage(supabase);

    expect(element.props.orders).toHaveLength(500);
    expect(element.props.loadError).toBeNull();
    expect(element.props.truncatedNotice).toContain("500 most recent");
  });

  it("renders a load error when every order row is invalid", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { supabase } = makePageSupabase({
      orders: [
        { id: "not-a-uuid", status: "ordered" },
        { id: "still-not-a-uuid", status: "completed" },
      ],
    });

    const { element } = await loadPage(supabase);

    expect(element.props.orders).toEqual([]);
    expect(element.props.loadError).toBe(LOAD_ERROR);
  });

  it("keeps parsed orders and surfaces invalid rows through a non-blocking notice", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const validOrder = makeLabOrder();
    const { supabase } = makePageSupabase({
      orders: [{ id: "not-a-uuid", status: "ordered" }, validOrder],
    });

    const { element } = await loadPage(supabase);

    expect(element.props.loadError).toBeNull();
    expect(element.props.orders).toEqual([validOrder]);
    expect(element.props.skippedNotice).toBe(ROWS_SKIPPED_NOTICE);
  });

  it("returns an explicit empty state for a lab with no orders", async () => {
    const { supabase, profilesIn } = makePageSupabase({ orders: [] });

    const { element } = await loadPage(supabase);

    expect(element.props.orders).toEqual([]);
    expect(element.props.profiles).toEqual([]);
    expect(element.props.loadError).toBeNull();
    expect(profilesIn).not.toHaveBeenCalled();
  });
});

describe("LabQueueWorkspace", () => {
  interface WorkspaceProps {
    lab: Profile;
    orders: LabOrder[];
    profiles: Array<Pick<Profile, "id" | "full_name" | "role">>;
    loadError: string | null;
    skippedNotice: string | null;
    profileNotice: string | null;
    truncatedNotice: string | null;
  }

  async function renderWorkspace(props: WorkspaceProps): Promise<string> {
    vi.doMock("next/navigation", () => ({
      useRouter: () => ({ refresh: vi.fn() }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { LabQueueWorkspace } = await import(
      "@/app/lab/lab-queue-workspace"
    );

    return renderToStaticMarkup(createElement(LabQueueWorkspace, props));
  }

  const doctorProfile = makeProfile({
    id: DOCTOR_ID,
    role: "doctor",
    full_name: "Dr. Ada",
  });
  const doctorTwoProfile = makeProfile({
    id: DOCTOR_TWO_ID,
    role: "doctor",
    full_name: "Dr. Ben",
  });
  const patientProfile = makeProfile({
    id: PATIENT_ID,
    role: "patient",
    full_name: "Alice Patient",
  });
  const patientTwoProfile = makeProfile({
    id: PATIENT_TWO_ID,
    role: "patient",
    full_name: "Bob Patient",
  });

  it("renders every order once, ordered first and newest first within a status", async () => {
    const html = await renderWorkspace({
      lab: makeProfile(),
      orders: [
        makeLabOrder({
          id: ORDER_THREE_ID,
          status: "completed",
          test_name: "Gamma Test",
          doctor_id: DOCTOR_TWO_ID,
          patient_id: PATIENT_TWO_ID,
          result_notes: "All values within range.",
          report_storage_path: `lab-reports/${ORDER_THREE_ID}/gamma.pdf`,
          report_file_name: "gamma.pdf",
          updated_by: LAB_ID,
        }),
        makeLabOrder({
          id: ORDER_ID,
          status: "ordered",
          test_name: "Alpha Old Test",
          created_at: "2026-12-03T07:00:00Z",
        }),
        makeLabOrder({
          id: ORDER_TWO_ID,
          status: "ordered",
          test_name: "Alpha New Test",
          created_at: "2026-12-03T09:00:00Z",
        }),
        makeLabOrder({
          id: "77777777-7777-4777-8777-777777777774",
          status: "sample_collected",
          test_name: "Beta Test",
          doctor_id: DOCTOR_TWO_ID,
          patient_id: PATIENT_TWO_ID,
          result_notes: "Awaiting pathologist sign-off",
        }),
      ],
      profiles: [
        doctorProfile,
        doctorTwoProfile,
        patientProfile,
        patientTwoProfile,
      ],
      loadError: null,
      skippedNotice: null,
      profileNotice: null,
      truncatedNotice: null,
    });

    expect(html.match(/Updated:/g)).toHaveLength(4);
    expect(html).toContain("Alice Patient");
    expect(html).toContain("Bob Patient");
    expect(html).toContain("Dr. Ada");
    expect(html).toContain("Dr. Ben");
    expect(html).toContain("Alpha Old Test");
    expect(html).toContain("Alpha New Test");
    expect(html).toContain("Beta Test");
    expect(html).toContain("Gamma Test");
    expect(html).toContain("Fasting sample required");
    expect(html).toContain("All values within range.");
    expect(html).toContain("gamma.pdf");
    expect(html).toContain("Ordered");
    expect(html).toContain("Sample collected");
    expect(html).toContain("Completed");
    expect(html).toContain("Mark sample collected");
    expect(html).toContain("Save results");
    expect(html).toContain("Mark completed");
    expect(html).toContain("Add result notes or a report before completing.");

    const alphaNew = html.indexOf("Alpha New Test");
    const alphaOld = html.indexOf("Alpha Old Test");
    const beta = html.indexOf("Beta Test");
    const gamma = html.indexOf("Gamma Test");
    expect(alphaNew).toBeGreaterThan(-1);
    expect(alphaNew).toBeLessThan(alphaOld);
    expect(alphaOld).toBeLessThan(beta);
    expect(beta).toBeLessThan(gamma);
  });

  it("renders completed cards read-only with their notes and locked report", async () => {
    const html = await renderWorkspace({
      lab: makeProfile(),
      orders: [
        makeLabOrder({
          id: ORDER_THREE_ID,
          status: "completed",
          result_notes: "Haemoglobin 13.4 g/dL",
          report_storage_path: `lab-reports/${ORDER_THREE_ID}/cbc.pdf`,
          report_file_name: "cbc.pdf",
          report_mime_type: "application/pdf",
          updated_by: LAB_ID,
        }),
      ],
      profiles: [doctorProfile, patientProfile],
      loadError: null,
      skippedNotice: null,
      profileNotice: null,
      truncatedNotice: null,
    });

    expect(html).toContain("Haemoglobin 13.4 g/dL");
    expect(html).toContain("cbc.pdf");
    expect(html).toContain("Reports are locked once the test is completed.");
    expect(html).toContain(
      "Completed — results and the report are locked.",
    );
    expect(html).not.toContain("Save results");
    expect(html).not.toContain("Mark completed");
    expect(html).not.toContain("Mark sample collected");
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain("type=\"file\"");
  });

  it("renders the empty state when no orders exist", async () => {
    const html = await renderWorkspace({
      lab: makeProfile(),
      orders: [],
      profiles: [],
      loadError: null,
      skippedNotice: null,
      profileNotice: null,
      truncatedNotice: null,
    });

    expect(html).toContain("No lab tests in the queue");
    expect(html).not.toContain("Updated:");
  });

  it("renders a load error instead of the empty state when the query fails", async () => {
    const html = await renderWorkspace({
      lab: makeProfile(),
      orders: [],
      profiles: [],
      loadError: LOAD_ERROR,
      skippedNotice: null,
      profileNotice: null,
      truncatedNotice: null,
    });

    expect(html).toContain(LOAD_ERROR);
    expect(html).not.toContain("No lab tests in the queue");
    expect(html).not.toContain("Ordered:");
    expect(html).not.toContain("Sample collected:");
    expect(html).not.toContain("Completed:");
    expect(html).toContain("Queue unavailable");
  });

  it("renders skipped rows as a non-blocking notice beside the valid queue", async () => {
    const html = await renderWorkspace({
      lab: makeProfile(),
      orders: [makeLabOrder()],
      profiles: [doctorProfile, patientProfile],
      loadError: null,
      skippedNotice: ROWS_SKIPPED_NOTICE,
      profileNotice: null,
      truncatedNotice: null,
    });

    expect(html).toContain(ROWS_SKIPPED_NOTICE);
    expect(html).toContain("Ordered by Dr. Ada");
    expect(html).toContain("Alice Patient");
  });

  it("renders the profile and truncation notices and names the report file input", async () => {
    const html = await renderWorkspace({
      lab: makeProfile(),
      orders: [makeLabOrder()],
      profiles: [doctorProfile, patientProfile],
      loadError: null,
      skippedNotice: null,
      profileNotice: NAMES_UNAVAILABLE_NOTICE,
      truncatedNotice: "Showing the 500 most recent test orders.",
    });

    expect(html).toContain(NAMES_UNAVAILABLE_NOTICE);
    expect(html).toContain("Showing the 500 most recent test orders.");
    expect(html).toContain('aria-label="Lab report file"');
  });
});

describe("completed lab results reflect in the Doctor and Patient portals (R3)", () => {
  const completedOrder = () =>
    makeLabOrder({
      status: "completed",
      result_notes: "Haemoglobin 13.4 g/dL — within range",
      report_storage_path: `lab-reports/${ORDER_ID}/cbc.pdf`,
      report_file_name: "cbc.pdf",
      report_mime_type: "application/pdf",
      updated_by: LAB_ID,
      updated_at: "2026-12-03T10:00:00Z",
    });

  it("shows Completed, the result notes, and the report on the ordering doctor's panel", async () => {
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
        pharmacyOrders: [],
        labOrders: [completedOrder()],
        onFeedback: vi.fn(),
        onOrderCreated: vi.fn(),
      }),
    );

    expect(html).toContain("Completed");
    expect(html).toContain("Haemoglobin 13.4 g/dL — within range");
    expect(html).toContain("cbc.pdf");
    expect(html).toContain("View Lab Report");
  });

  it("shows Completed, the result notes, and the report on the patient's appointment card", async () => {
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
        labOrders: [completedOrder()],
      }),
    );

    expect(html).toContain("Completed");
    expect(html).toContain("Haemoglobin 13.4 g/dL — within range");
    expect(html).toContain("cbc.pdf");
    expect(html).toContain("View Report");
  });
});
