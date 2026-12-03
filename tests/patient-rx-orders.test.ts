import { afterEach, describe, expect, it, vi } from "vitest";
import {
  attachmentSignedUrlInputSchema,
  deleteAttachmentInputSchema,
  labReportSignedUrlInputSchema,
  uploadPrescriptionInputSchema,
} from "@/lib/patient/schemas";
import {
  MAX_CLINIC_FILE_BYTES,
  type AppointmentAttachment,
  type LabOrder,
  type PharmacyOrder,
  type Profile,
} from "@/lib/types/domain";

const PATIENT_ID = "33333333-3333-4333-8333-333333333333";
const DOCTOR_ID = "22222222-2222-4222-8222-222222222222";
const APPOINTMENT_ID = "55555555-5555-4555-8555-555555555551";
const ATTACHMENT_ID = "66666666-6666-4666-8666-666666666661";
const PHARMACY_ORDER_ID = "77777777-7777-4777-8777-777777777771";
const LAB_ORDER_ID = "88888888-8888-4888-8888-888888888881";

const PATIENT_AUTH_ERROR = {
  ok: false,
  error: "Only active patients can perform this action.",
} as const;

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  const role = overrides.role ?? "patient";
  return {
    id: overrides.id ?? PATIENT_ID,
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

function makeAttachment(
  overrides: Partial<AppointmentAttachment> = {},
): AppointmentAttachment {
  return {
    id: overrides.id ?? ATTACHMENT_ID,
    appointment_id: overrides.appointment_id ?? APPOINTMENT_ID,
    patient_id: overrides.patient_id ?? PATIENT_ID,
    storage_path:
      overrides.storage_path ??
      `prescriptions/${APPOINTMENT_ID}/11111111-1111-4111-8111-111111111111-rx.pdf`,
    file_name: overrides.file_name ?? "rx.pdf",
    mime_type: overrides.mime_type ?? "application/pdf",
    size_bytes: overrides.size_bytes ?? 1024,
    uploaded_by: overrides.uploaded_by ?? PATIENT_ID,
    created_at: overrides.created_at ?? "2026-12-02T00:00:00Z",
  };
}

afterEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("patient Rx and order Zod schemas", () => {
  it("validates UUIDs and rejects malformed identifiers", () => {
    expect(
      uploadPrescriptionInputSchema.safeParse({ appointmentId: APPOINTMENT_ID })
        .success,
    ).toBe(true);
    expect(
      uploadPrescriptionInputSchema.safeParse({ appointmentId: "bad" }).success,
    ).toBe(false);

    expect(
      deleteAttachmentInputSchema.safeParse({ attachmentId: ATTACHMENT_ID })
        .success,
    ).toBe(true);
    expect(
      deleteAttachmentInputSchema.safeParse({ attachmentId: "bad" }).success,
    ).toBe(false);

    expect(
      attachmentSignedUrlInputSchema.safeParse({ attachmentId: ATTACHMENT_ID })
        .success,
    ).toBe(true);
    expect(
      attachmentSignedUrlInputSchema.safeParse({ attachmentId: "bad" }).success,
    ).toBe(false);

    expect(
      labReportSignedUrlInputSchema.safeParse({ labOrderId: LAB_ORDER_ID })
        .success,
    ).toBe(true);
    expect(
      labReportSignedUrlInputSchema.safeParse({ labOrderId: "bad" }).success,
    ).toBe(false);
  });
});

describe("uploadPatientPrescriptionAction", () => {
  it("rejects non-patient callers and invalid file inputs before touching Supabase", async () => {
    const createClient = vi.fn();
    const getSessionProfile = vi
      .fn()
      .mockResolvedValueOnce(makeProfile({ role: "doctor" }))
      .mockResolvedValue(makeProfile({ role: "patient" }));

    vi.doMock("@/lib/auth/session", () => ({ getSessionProfile }));
    vi.doMock("@/lib/supabase/server", () => ({ createClient }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { uploadPatientPrescriptionAction } = await import(
      "@/lib/patient/actions"
    );

    const validForm = new FormData();
    validForm.set("appointmentId", APPOINTMENT_ID);
    validForm.set(
      "file",
      new File(["%PDF-1.4 rx"], "rx.pdf", { type: "application/pdf" }),
    );
    await expect(uploadPatientPrescriptionAction(validForm)).resolves.toEqual(
      PATIENT_AUTH_ERROR,
    );

    const emptyForm = new FormData();
    emptyForm.set("appointmentId", APPOINTMENT_ID);
    emptyForm.set("file", new File([], "empty.pdf", { type: "application/pdf" }));
    await expect(uploadPatientPrescriptionAction(emptyForm)).resolves.toEqual({
      ok: false,
      error: "Selected file is empty. Please choose a valid prescription file.",
    });

    const badMimeForm = new FormData();
    badMimeForm.set("appointmentId", APPOINTMENT_ID);
    badMimeForm.set("file", new File(["text"], "notes.txt", { type: "text/plain" }));
    await expect(uploadPatientPrescriptionAction(badMimeForm)).resolves.toEqual({
      ok: false,
      error: "Only PDF, PNG, JPEG, and WebP files are allowed.",
    });

    const spoofedMimeForm = new FormData();
    spoofedMimeForm.set("appointmentId", APPOINTMENT_ID);
    spoofedMimeForm.set(
      "file",
      new File(["not-a-pdf"], "spoof.pdf", { type: "application/pdf" }),
    );
    await expect(
      uploadPatientPrescriptionAction(spoofedMimeForm),
    ).resolves.toEqual({
      ok: false,
      error:
        "File contents do not match an allowed PDF, PNG, JPEG, or WebP format.",
    });

    const bigFile = new File(["%PDF-1.4"], "huge.pdf", {
      type: "application/pdf",
    });
    Object.defineProperty(bigFile, "size", {
      value: MAX_CLINIC_FILE_BYTES + 1,
    });
    const bigForm = new FormData();
    bigForm.set("appointmentId", APPOINTMENT_ID);
    bigForm.set("file", bigFile);
    await expect(uploadPatientPrescriptionAction(bigForm)).resolves.toEqual({
      ok: false,
      error: "Prescription file must be 10 MB or smaller.",
    });

    expect(createClient).not.toHaveBeenCalled();
  });

  it("rejects unowned or completed/cancelled appointments without uploading", async () => {
    const maybeSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({
        data: { id: APPOINTMENT_ID, patient_id: PATIENT_ID, status: "completed" },
        error: null,
      });

    const upload = vi.fn();
    const from = vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle,
    }));

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({
        from,
        storage: { from: vi.fn(() => ({ upload })) },
      }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { uploadPatientPrescriptionAction } = await import(
      "@/lib/patient/actions"
    );

    const form = new FormData();
    form.set("appointmentId", APPOINTMENT_ID);
    form.set(
      "file",
      new File(["%PDF-1.4 rx"], "rx.pdf", { type: "application/pdf" }),
    );

    await expect(uploadPatientPrescriptionAction(form)).resolves.toEqual({
      ok: false,
      error: "Appointment not found.",
    });
    await expect(uploadPatientPrescriptionAction(form)).resolves.toEqual({
      ok: false,
      error:
        "Prescriptions can only be uploaded for scheduled or in-progress appointments.",
    });
    expect(upload).not.toHaveBeenCalled();
  });

  it("uploads to private clinic-files, inserts row, and rolls back Storage object on DB insert failure", async () => {
    const attachment = makeAttachment();
    const revalidatePath = vi.fn();

    const appointmentQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: { id: APPOINTMENT_ID, patient_id: PATIENT_ID, status: "scheduled" },
        error: null,
      }),
    };

    const insertSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: { message: "insert failed" } })
      .mockResolvedValueOnce({ data: attachment, error: null });

    const attachmentsTable = {
      insert: vi.fn(() => ({
        select: vi.fn(() => ({ single: insertSingle })),
      })),
    };

    const upload = vi
      .fn()
      .mockResolvedValueOnce({ error: { message: "bucket unavailable" } })
      .mockResolvedValue({ error: null });
    const remove = vi.fn().mockResolvedValue({ error: null });
    const storageFrom = vi.fn(() => ({ upload, remove }));

    const from = vi.fn((table: string) => {
      if (table === "appointments") return appointmentQuery;
      if (table === "appointment_attachments") return attachmentsTable;
      throw new Error(`Unexpected table: ${table}`);
    });

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({
        from,
        storage: { from: storageFrom },
      }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath }));

    const { uploadPatientPrescriptionAction } = await import(
      "@/lib/patient/actions"
    );

    const form = new FormData();
    form.set("appointmentId", APPOINTMENT_ID);
    form.set(
      "file",
      new File(["%PDF-1.4 pdf-bytes"], "../my rx (1).pdf", {
        type: "application/pdf",
      }),
    );

    await expect(uploadPatientPrescriptionAction(form)).resolves.toEqual({
      ok: false,
      error: "Unable to upload prescription file right now. Please try again.",
    });
    expect(attachmentsTable.insert).not.toHaveBeenCalled();

    await expect(uploadPatientPrescriptionAction(form)).resolves.toEqual({
      ok: false,
      error: "Unable to upload prescription file right now. Please try again.",
    });
    expect(storageFrom).toHaveBeenCalledWith("clinic-files");
    expect(upload).toHaveBeenCalledTimes(2);
    const uploadedPath = upload.mock.calls[1]?.[0] as string;
    expect(uploadedPath).toMatch(
      new RegExp(`^prescriptions/${APPOINTMENT_ID}/[0-9a-f-]+-my_rx__1_.pdf$`),
    );
    expect(remove).toHaveBeenCalledWith([uploadedPath]);

    await expect(uploadPatientPrescriptionAction(form)).resolves.toEqual({
      ok: true,
      data: attachment,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/patient");
  });
});

describe("deletePatientAttachmentAction", () => {
  it("rejects non-patient callers before touching Supabase", async () => {
    const createClient = vi.fn();
    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi
        .fn()
        .mockResolvedValue(makeProfile({ role: "doctor" })),
    }));
    vi.doMock("@/lib/supabase/server", () => ({ createClient }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { deletePatientAttachmentAction } = await import(
      "@/lib/patient/actions"
    );
    await expect(
      deletePatientAttachmentAction({ attachmentId: ATTACHMENT_ID }),
    ).resolves.toEqual(PATIENT_AUTH_ERROR);
    expect(createClient).not.toHaveBeenCalled();
  });

  it("rejects completed/cancelled appointments, handles DB delete failure, and deletes owned active attachments", async () => {
    const attachment = makeAttachment();
    const revalidatePath = vi.fn();

    const fetchAttachmentQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: attachment, error: null }),
    };

    const deleteQuery = {
      delete: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      maybeSingle: vi
        .fn()
        .mockResolvedValueOnce({ data: null, error: { message: "db error" } })
        .mockResolvedValueOnce({ data: { id: ATTACHMENT_ID }, error: null }),
    };

    const apptQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi
        .fn()
        .mockResolvedValueOnce({
          data: { id: APPOINTMENT_ID, status: "cancelled" },
          error: null,
        })
        .mockResolvedValueOnce({
          data: { id: APPOINTMENT_ID, status: "in_progress" },
          error: null,
        })
        .mockResolvedValueOnce({
          data: { id: APPOINTMENT_ID, status: "in_progress" },
          error: null,
        }),
    };

    const remove = vi.fn().mockResolvedValue({ error: null });
    let attCall = 0;
    const from = vi.fn((table: string) => {
      if (table === "appointment_attachments") {
        attCall += 1;
        return attCall === 3 || attCall === 5 ? deleteQuery : fetchAttachmentQuery;
      }
      if (table === "appointments") return apptQuery;
      throw new Error(`Unexpected table: ${table}`);
    });

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({
        from,
        storage: { from: vi.fn(() => ({ remove })) },
      }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath }));

    const { deletePatientAttachmentAction } = await import(
      "@/lib/patient/actions"
    );

    await expect(
      deletePatientAttachmentAction({ attachmentId: ATTACHMENT_ID }),
    ).resolves.toEqual({
      ok: false,
      error:
        "Attachments can only be deleted for scheduled or in-progress appointments.",
    });
    expect(remove).not.toHaveBeenCalled();

    await expect(
      deletePatientAttachmentAction({ attachmentId: ATTACHMENT_ID }),
    ).resolves.toEqual({
      ok: false,
      error: "Unable to delete attachment right now. Please try again.",
    });
    expect(remove).not.toHaveBeenCalled();

    await expect(
      deletePatientAttachmentAction({ attachmentId: ATTACHMENT_ID }),
    ).resolves.toEqual({
      ok: true,
      data: { id: ATTACHMENT_ID },
    });
    expect(remove).toHaveBeenCalledWith([attachment.storage_path]);
    expect(revalidatePath).toHaveBeenCalledWith("/patient");
  });
});

describe("signed URL Server Actions (AD-4)", () => {
  it("rejects non-patient callers before touching Supabase", async () => {
    const createClient = vi.fn();
    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi
        .fn()
        .mockResolvedValue(makeProfile({ role: "lab" })),
    }));
    vi.doMock("@/lib/supabase/server", () => ({ createClient }));

    const {
      getPatientAttachmentSignedUrlAction,
      getPatientLabReportSignedUrlAction,
    } = await import("@/lib/patient/actions");

    await expect(
      getPatientAttachmentSignedUrlAction({ attachmentId: ATTACHMENT_ID }),
    ).resolves.toEqual(PATIENT_AUTH_ERROR);
    await expect(
      getPatientLabReportSignedUrlAction({ labOrderId: LAB_ORDER_ID }),
    ).resolves.toEqual(PATIENT_AUTH_ERROR);
    expect(createClient).not.toHaveBeenCalled();
  });
  it("verifies ownership and returns 300s signed URLs for attachments and lab reports", async () => {
    const createSignedUrl = vi
      .fn()
      .mockResolvedValueOnce({
        data: { signedUrl: "https://storage.local/signed-rx" },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { signedUrl: "https://storage.local/signed-lab" },
        error: null,
      });

    const attachmentQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi
        .fn()
        .mockResolvedValueOnce({ data: null, error: null })
        .mockResolvedValueOnce({
          data: {
            id: ATTACHMENT_ID,
            storage_path: `prescriptions/${APPOINTMENT_ID}/rx.pdf`,
          },
          error: null,
        }),
    };

    const labOrderQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi
        .fn()
        .mockResolvedValueOnce({
          data: { id: LAB_ORDER_ID, report_storage_path: null },
          error: null,
        })
        .mockResolvedValueOnce({
          data: {
            id: LAB_ORDER_ID,
            report_storage_path: `lab-reports/${LAB_ORDER_ID}/cbc.pdf`,
          },
          error: null,
        }),
    };

    const from = vi.fn((table: string) => {
      if (table === "appointment_attachments") return attachmentQuery;
      if (table === "lab_orders") return labOrderQuery;
      throw new Error(`Unexpected table: ${table}`);
    });

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue({
        from,
        storage: { from: vi.fn(() => ({ createSignedUrl })) },
      }),
    }));

    const {
      getPatientAttachmentSignedUrlAction,
      getPatientLabReportSignedUrlAction,
    } = await import("@/lib/patient/actions");

    await expect(
      getPatientAttachmentSignedUrlAction({ attachmentId: ATTACHMENT_ID }),
    ).resolves.toEqual({ ok: false, error: "Attachment not found." });

    await expect(
      getPatientAttachmentSignedUrlAction({ attachmentId: ATTACHMENT_ID }),
    ).resolves.toEqual({
      ok: true,
      data: { signedUrl: "https://storage.local/signed-rx" },
    });
    expect(createSignedUrl).toHaveBeenNthCalledWith(
      1,
      `prescriptions/${APPOINTMENT_ID}/rx.pdf`,
      300,
    );

    await expect(
      getPatientLabReportSignedUrlAction({ labOrderId: LAB_ORDER_ID }),
    ).resolves.toEqual({
      ok: false,
      error: "Lab report is not available yet.",
    });

    await expect(
      getPatientLabReportSignedUrlAction({ labOrderId: LAB_ORDER_ID }),
    ).resolves.toEqual({
      ok: true,
      data: { signedUrl: "https://storage.local/signed-lab" },
    });
    expect(createSignedUrl).toHaveBeenNthCalledWith(
      2,
      `lab-reports/${LAB_ORDER_ID}/cbc.pdf`,
      300,
    );
  });
});

describe("PatientPortalPage attachments & clinical orders loading", () => {
  it("loads patient attachments, pharmacy orders, and lab orders scoped to caller", async () => {
    const patientProfile = makeProfile({ id: PATIENT_ID, role: "patient" });
    const attachment = makeAttachment();
    const pharmacyOrder: PharmacyOrder = {
      id: PHARMACY_ORDER_ID,
      appointment_id: APPOINTMENT_ID,
      patient_id: PATIENT_ID,
      doctor_id: DOCTOR_ID,
      status: "preparing",
      items: [
        {
          medicineName: "Amoxicillin",
          dosage: "500mg",
          frequency: "TID",
          duration: "7 days",
        },
      ],
      notes: "Take with food",
      updated_by: DOCTOR_ID,
      created_at: "2026-12-02T00:00:00Z",
      updated_at: "2026-12-02T00:00:00Z",
    };
    const labOrder: LabOrder = {
      id: LAB_ORDER_ID,
      appointment_id: APPOINTMENT_ID,
      patient_id: PATIENT_ID,
      doctor_id: DOCTOR_ID,
      test_name: "Complete Blood Count",
      status: "completed",
      clinical_notes: "Check WBC",
      result_notes: "Normal range",
      report_storage_path: `lab-reports/${LAB_ORDER_ID}/cbc.pdf`,
      report_file_name: "cbc.pdf",
      report_mime_type: "application/pdf",
      updated_by: DOCTOR_ID,
      created_at: "2026-12-02T00:00:00Z",
      updated_at: "2026-12-02T00:00:00Z",
    };

    const makeQuery = (data: unknown[]) => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      gt: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data, error: null }),
    });

    const attachmentsQuery = makeQuery([attachment]);
    const pharmacyQuery = makeQuery([pharmacyOrder]);
    const labQuery = makeQuery([labOrder]);

    const from = vi.fn((table: string) => {
      if (table === "profiles") return makeQuery([]);
      if (table === "slots") {
        return {
          ...makeQuery([]),
          in: vi.fn().mockResolvedValue({ data: [], error: null }),
        };
      }
      if (table === "appointments") return makeQuery([]);
      if (table === "appointment_attachments") return attachmentsQuery;
      if (table === "pharmacy_orders") return pharmacyQuery;
      if (table === "lab_orders") return labQuery;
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

    expect(attachmentsQuery.eq).toHaveBeenCalledWith("patient_id", PATIENT_ID);
    expect(pharmacyQuery.eq).toHaveBeenCalledWith("patient_id", PATIENT_ID);
    expect(labQuery.eq).toHaveBeenCalledWith("patient_id", PATIENT_ID);
    expect(element.props.attachments).toEqual([attachment]);
    expect(element.props.pharmacyOrders).toEqual([pharmacyOrder]);
    expect(element.props.labOrders).toEqual([labOrder]);
    expect(element.props.loadError).toBeNull();
  });

  it("sets loadError when attachments or clinical orders queries fail", async () => {
    const patientProfile = makeProfile({ id: PATIENT_ID, role: "patient" });
    const makeQuery = (data: unknown[] | null, error: { message: string } | null = null) => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      gt: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data, error }),
    });

    const from = vi.fn((table: string) => {
      if (table === "profiles") return makeQuery([]);
      if (table === "slots") {
        return {
          ...makeQuery([]),
          in: vi.fn().mockResolvedValue({ data: [], error: null }),
        };
      }
      if (table === "appointments") return makeQuery([]);
      if (table === "appointment_attachments") return makeQuery([]);
      if (table === "pharmacy_orders") return makeQuery([]);
      if (table === "lab_orders") return makeQuery(null, { message: "boom" });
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

    expect(element.props.loadError).toBe(
      "Unable to load your patient portal data right now. Please refresh and try again.",
    );
  });
});
