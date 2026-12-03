import { afterEach, describe, expect, it, vi } from "vitest";
import type { ComponentType } from "react";
import {
  APPOINTMENT_TRANSITIONS,
  LAB_ORDER_TRANSITIONS,
  PHARMACY_ORDER_TRANSITIONS,
  type Appointment,
  type AppointmentStatus,
  type LabOrder,
  type LabOrderStatus,
  type PharmacyOrder,
  type PharmacyOrderStatus,
  type Profile,
  type Slot,
  type UserRole,
  appointmentSchema,
  canTransitionAppointmentStatus,
  canTransitionLabOrderStatus,
  canTransitionPharmacyOrderStatus,
  labOrderSchema,
  pharmacyOrderSchema,
  slotSchema,
} from "@/lib/types/domain";

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const DOCTOR_ID = "22222222-2222-4222-8222-222222222222";
const PATIENT_ID = "33333333-3333-4333-8333-333333333333";
const PHARMACY_ID = "99999999-9999-4999-8999-999999999991";
const LAB_ID = "99999999-9999-4999-8999-999999999992";
const SLOT_ID = "44444444-4444-4444-8444-444444444444";
const APPOINTMENT_ID = "55555555-5555-4555-8555-555555555551";
const PHARMACY_ORDER_ID = "77777777-7777-4777-8777-777777777771";
const LAB_ORDER_ID = "88888888-8888-4888-8888-888888888881";

const db = vi.hoisted(() => ({
  createClient: vi.fn(),
}));

const AUTH_ERRORS = {
  admin: "Only active clinic admins can perform this action.",
  patient: "Only active patients can perform this action.",
  doctor: "Only active doctors can perform this action.",
  pharmacy: "Only active pharmacy staff can perform this action.",
  lab: "Only active lab staff can perform this action.",
} as const;

function makeProfile(
  role: UserRole,
  overrides: Partial<Profile> = {},
): Profile {
  return {
    id:
      overrides.id ??
      ({
        admin: ADMIN_ID,
        doctor: DOCTOR_ID,
        patient: PATIENT_ID,
        pharmacy: PHARMACY_ID,
        lab: LAB_ID,
      }[role] as string),
    email: overrides.email ?? `${role}@clinic.local`,
    full_name: overrides.full_name ?? `Clinic ${role}`,
    role,
    status: overrides.status ?? "active",
    specialty:
      overrides.specialty !== undefined
        ? overrides.specialty
        : role === "doctor"
          ? "General Medicine"
          : null,
    phone: overrides.phone ?? null,
    created_at: overrides.created_at ?? "2026-12-03T08:00:00Z",
    updated_at: overrides.updated_at ?? "2026-12-03T08:00:00Z",
  };
}

function makeSlot(overrides: Partial<Slot> = {}): Slot {
  return {
    id: overrides.id ?? SLOT_ID,
    doctor_id: overrides.doctor_id ?? DOCTOR_ID,
    starts_at: overrides.starts_at ?? "2026-12-04T09:00:00.000Z",
    ends_at: overrides.ends_at ?? "2026-12-04T09:30:00.000Z",
    status: overrides.status ?? "available",
    notes: overrides.notes ?? null,
    created_by: overrides.created_by ?? ADMIN_ID,
    created_at: overrides.created_at ?? "2026-12-03T08:00:00Z",
    updated_at: overrides.updated_at ?? "2026-12-03T08:00:00Z",
  };
}

function makeAppointment(overrides: Partial<Appointment> = {}): Appointment {
  return {
    id: overrides.id ?? APPOINTMENT_ID,
    slot_id: overrides.slot_id ?? SLOT_ID,
    patient_id: overrides.patient_id ?? PATIENT_ID,
    doctor_id: overrides.doctor_id ?? DOCTOR_ID,
    status: overrides.status ?? "scheduled",
    reason_for_visit:
      overrides.reason_for_visit ?? "Persistent dry cough for two weeks",
    medical_history: overrides.medical_history ?? "Mild asthma since 2019",
    doctor_observations: overrides.doctor_observations ?? null,
    booked_by: overrides.booked_by ?? PATIENT_ID,
    created_at: overrides.created_at ?? "2026-12-03T08:00:00Z",
    updated_at: overrides.updated_at ?? "2026-12-03T08:00:00Z",
  };
}

function makePharmacyOrder(
  overrides: Partial<PharmacyOrder> = {},
): PharmacyOrder {
  return {
    id: overrides.id ?? PHARMACY_ORDER_ID,
    appointment_id: overrides.appointment_id ?? APPOINTMENT_ID,
    patient_id: overrides.patient_id ?? PATIENT_ID,
    doctor_id: overrides.doctor_id ?? DOCTOR_ID,
    status: overrides.status ?? "pending",
    items: overrides.items ?? [
      {
        medicineName: "Amoxicillin",
        dosage: "500 mg",
        frequency: "Twice daily",
        duration: "5 days",
        instructions: "Take after meals",
      },
    ],
    notes: overrides.notes ?? "Complete the full course.",
    updated_by: overrides.updated_by ?? null,
    created_at: overrides.created_at ?? "2026-12-03T09:00:00Z",
    updated_at: overrides.updated_at ?? "2026-12-03T09:00:00Z",
  };
}

function makeLabOrder(overrides: Partial<LabOrder> = {}): LabOrder {
  return {
    id: overrides.id ?? LAB_ORDER_ID,
    appointment_id: overrides.appointment_id ?? APPOINTMENT_ID,
    patient_id: overrides.patient_id ?? PATIENT_ID,
    doctor_id: overrides.doctor_id ?? DOCTOR_ID,
    test_name: overrides.test_name ?? "Complete Blood Count",
    status: overrides.status ?? "ordered",
    clinical_notes: overrides.clinical_notes ?? "Fasting sample preferred",
    result_notes: overrides.result_notes ?? null,
    report_storage_path: overrides.report_storage_path ?? null,
    report_file_name: overrides.report_file_name ?? null,
    report_mime_type: overrides.report_mime_type ?? null,
    updated_by: overrides.updated_by ?? null,
    created_at: overrides.created_at ?? "2026-12-03T09:00:00Z",
    updated_at: overrides.updated_at ?? "2026-12-03T09:00:00Z",
  };
}

afterEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});


describe("one visit's rows and transitions line up across all five role surfaces (OKR-1)", () => {
  it("advances the slot, appointment, and both orders through their full chains", () => {
    // Admin publishes a slot; the patient books it.
    const availableSlot = slotSchema.parse(makeSlot({ status: "available" }));
    const bookedSlot = slotSchema.parse({
      ...availableSlot,
      status: "booked",
      updated_at: "2026-12-03T08:05:00Z",
    });
    expect(availableSlot.status).toBe("available");
    expect(bookedSlot.status).toBe("booked");

    // The booking creates a scheduled appointment at that slot.
    const scheduled = appointmentSchema.parse(makeAppointment());
    expect(scheduled.slot_id).toBe(bookedSlot.id);
    expect(scheduled.patient_id).toBe(PATIENT_ID);
    expect(scheduled.doctor_id).toBe(DOCTOR_ID);

    const appointmentChain: AppointmentStatus[] = [
      "scheduled",
      "in_progress",
      "completed",
    ];
    for (let i = 0; i < appointmentChain.length - 1; i += 1) {
      expect(
        canTransitionAppointmentStatus(
          appointmentChain[i]!,
          appointmentChain[i + 1]!,
        ),
      ).toBe(true);
    }

    const inProgress = appointmentSchema.parse({
      ...scheduled,
      status: "in_progress",
      updated_at: "2026-12-04T09:02:00Z",
    });
    const completed = appointmentSchema.parse({
      ...inProgress,
      status: "completed",
      doctor_observations:
        "Chest clear. Likely viral bronchitis; CBC ordered to exclude bacterial infection.",
      updated_at: "2026-12-04T09:20:00Z",
    });
    expect(completed.doctor_observations).toContain("viral bronchitis");

    // The doctor's orders belong to that completed visit.
    const pendingOrder = pharmacyOrderSchema.parse(makePharmacyOrder());
    const orderedTest = labOrderSchema.parse(makeLabOrder());
    for (const order of [pendingOrder, orderedTest]) {
      expect(order.appointment_id).toBe(completed.id);
      expect(order.patient_id).toBe(completed.patient_id);
      expect(order.doctor_id).toBe(completed.doctor_id);
    }

    const pharmacyChain: PharmacyOrderStatus[] = [
      "pending",
      "preparing",
      "delivered",
    ];
    for (let i = 0; i < pharmacyChain.length - 1; i += 1) {
      expect(
        canTransitionPharmacyOrderStatus(
          pharmacyChain[i]!,
          pharmacyChain[i + 1]!,
        ),
      ).toBe(true);
    }
    const deliveredOrder = pharmacyOrderSchema.parse({
      ...pendingOrder,
      status: "delivered",
      updated_by: PHARMACY_ID,
      updated_at: "2026-12-04T10:00:00Z",
    });
    expect(deliveredOrder.updated_by).toBe(PHARMACY_ID);

    const labChain: LabOrderStatus[] = [
      "ordered",
      "sample_collected",
      "completed",
    ];
    for (let i = 0; i < labChain.length - 1; i += 1) {
      expect(
        canTransitionLabOrderStatus(labChain[i]!, labChain[i + 1]!),
      ).toBe(true);
    }

    const collected = labOrderSchema.parse({
      ...orderedTest,
      status: "sample_collected",
      updated_by: LAB_ID,
      updated_at: "2026-12-04T10:15:00Z",
    });
    // The completion gate (results or a report) is proven by the E05 lab
    // suite and migration 0008; here the chain proves the rows agree.
    const completedTest = labOrderSchema.parse({
      ...collected,
      status: "completed",
      result_notes: "Haemoglobin 13.4 g/dL — within range",
      report_storage_path: `lab-reports/${LAB_ORDER_ID}/cbc.pdf`,
      report_file_name: "cbc.pdf",
      report_mime_type: "application/pdf",
      updated_by: LAB_ID,
      updated_at: "2026-12-04T11:00:00Z",
    });
    expect(completedTest.report_storage_path).toContain(completedTest.id);
    expect(completedTest.result_notes).not.toBeNull();
  });

  it("refuses representative skipped, reversed, and terminal transitions", () => {
    expect(canTransitionAppointmentStatus("scheduled", "completed")).toBe(false);
    expect(canTransitionAppointmentStatus("scheduled", "cancelled")).toBe(true);
    expect(canTransitionAppointmentStatus("in_progress", "cancelled")).toBe(
      false,
    );
    expect(canTransitionAppointmentStatus("completed", "in_progress")).toBe(
      false,
    );
    expect(canTransitionAppointmentStatus("cancelled", "scheduled")).toBe(false);
    expect(APPOINTMENT_TRANSITIONS.completed).toEqual([]);
    expect(APPOINTMENT_TRANSITIONS.cancelled).toEqual([]);

    expect(canTransitionPharmacyOrderStatus("pending", "delivered")).toBe(false);
    expect(canTransitionPharmacyOrderStatus("preparing", "pending")).toBe(false);
    expect(canTransitionPharmacyOrderStatus("delivered", "preparing")).toBe(
      false,
    );
    expect(PHARMACY_ORDER_TRANSITIONS.delivered).toEqual([]);

    expect(canTransitionLabOrderStatus("ordered", "completed")).toBe(false);
    expect(canTransitionLabOrderStatus("sample_collected", "ordered")).toBe(
      false,
    );
    expect(canTransitionLabOrderStatus("completed", "sample_collected")).toBe(
      false,
    );
    expect(LAB_ORDER_TRANSITIONS.completed).toEqual([]);
  });
});


describe("every role module refuses the other roles before touching the database (OKR-3)", () => {
  let sessionProfile: Profile | null = null;
  let activeRows: Record<string, unknown> | null = null;

  /**
   * A permissive client used only on the owning role's path, so the matrix can
   * assert the action actually succeeds (not just that it avoided the auth
   * error). Every refused caller still hits the throwing client below.
   */
  function happyPathClient(rows: Record<string, unknown>) {
    return {
      from(table: string) {
        const row = rows[table] as Record<string, unknown> | undefined;
        let patch: Record<string, unknown> = {};
        const builder: Record<string, unknown> = {
          select: () => builder,
          eq: () => builder,
          neq: () => builder,
          gt: () => builder,
          order: () => builder,
          limit: () => builder,
          update: (next: Record<string, unknown>) => {
            patch = next;
            return builder;
          },
          delete: () => builder,
          insert: () => builder,
          maybeSingle: async () => ({
            data: row ? { ...row, ...patch } : null,
            error: null,
          }),
          single: async () => ({ data: row ?? null, error: null }),
        };
        return builder;
      },
    };
  }

  function installMocks() {
    db.createClient.mockReset();
    db.createClient.mockImplementation(async () => {
      if (!activeRows) {
        throw new Error("lifecycle-test: database must not be touched");
      }
      return happyPathClient(activeRows);
    });

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn(async () => sessionProfile),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: db.createClient,
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));
  }

  interface ModuleCase {
    role: UserRole;
    authError: string;
    rows: Record<string, unknown>;
    invoke: () => Promise<{ ok: boolean; error?: string }>;
  }

  async function loadModules(): Promise<ModuleCase[]> {
    const [adminActions, patientActions, doctorActions, pharmacyActions, labActions] =
      await Promise.all([
        import("@/lib/admin/actions"),
        import("@/lib/patient/actions"),
        import("@/lib/doctor/actions"),
        import("@/lib/pharmacy/actions"),
        import("@/lib/lab/actions"),
      ]);

    return [
      {
        role: "admin",
        authError: AUTH_ERRORS.admin,
        rows: { slots: makeSlot() },
        invoke: () => adminActions.deleteSlotAction({ slotId: SLOT_ID }),
      },
      {
        role: "patient",
        authError: AUTH_ERRORS.patient,
        rows: { appointments: makeAppointment() },
        invoke: () =>
          patientActions.cancelPatientAppointmentAction({
            appointmentId: APPOINTMENT_ID,
          }),
      },
      {
        role: "doctor",
        authError: AUTH_ERRORS.doctor,
        rows: { appointments: makeAppointment() },
        invoke: () =>
          doctorActions.startConsultationAction({
            appointmentId: APPOINTMENT_ID,
          }),
      },
      {
        role: "pharmacy",
        authError: AUTH_ERRORS.pharmacy,
        rows: { pharmacy_orders: makePharmacyOrder() },
        invoke: () =>
          pharmacyActions.advancePharmacyOrderStatusAction({
            orderId: PHARMACY_ORDER_ID,
            status: "preparing",
          }),
      },
      {
        role: "lab",
        authError: AUTH_ERRORS.lab,
        rows: { lab_orders: makeLabOrder() },
        invoke: () =>
          labActions.updateLabOrderStatusAction({
            orderId: LAB_ORDER_ID,
            status: "sample_collected",
          }),
      },
    ];
  }

  const identities: Array<{
    label: string;
    profile: () => Profile | null;
  }> = [
    { label: "admin", profile: () => makeProfile("admin") },
    { label: "doctor", profile: () => makeProfile("doctor") },
    { label: "patient", profile: () => makeProfile("patient") },
    { label: "pharmacy", profile: () => makeProfile("pharmacy") },
    { label: "lab", profile: () => makeProfile("lab") },
    { label: "anonymous", profile: () => null },
  ];

  it("lets exactly the owning role past each guard and refuses the other five", async () => {
    installMocks();
    const modules = await loadModules();

    for (const moduleCase of modules) {
      for (const identity of identities) {
        sessionProfile = identity.profile();
        const isOwner =
          sessionProfile !== null && sessionProfile.role === moduleCase.role;
        activeRows = isOwner ? moduleCase.rows : null;
        const callsBefore = db.createClient.mock.calls.length;

        const result = await moduleCase.invoke();

        expect(
          db.createClient.mock.calls.length - callsBefore,
          `${moduleCase.role} module should ${
            isOwner ? "" : "not "
          }reach the database for ${identity.label}`,
        ).toBe(isOwner ? 1 : 0);

        if (isOwner) {
          expect(
            result,
            `${moduleCase.role} owner action should succeed`,
          ).toEqual(expect.objectContaining({ ok: true }));
        } else {
          expect(result).toEqual({
            ok: false,
            error: moduleCase.authError,
          });
        }
      }
    }
  });

  it("refuses an inactive owner the same way it refuses a wrong role", async () => {
    installMocks();
    const modules = await loadModules();

    for (const moduleCase of modules) {
      sessionProfile = makeProfile(moduleCase.role, { status: "inactive" });
      activeRows = null;
      const callsBefore = db.createClient.mock.calls.length;

      const result = await moduleCase.invoke();

      expect(result).toEqual({ ok: false, error: moduleCase.authError });
      expect(db.createClient.mock.calls.length).toBe(callsBefore);
    }
  });
});


describe("the same completed visit is readable in every portal (OKR-1)", () => {
  const doctor = makeProfile("doctor", { full_name: "Dr. Asha Mehta" });
  const patient = makeProfile("patient", { full_name: "Rohan Sharma" });
  const pharmacy = makeProfile("pharmacy", { full_name: "Clinic Pharmacy" });
  const lab = makeProfile("lab", { full_name: "Clinic Diagnostics Lab" });

  const completedAppointment = () =>
    makeAppointment({
      status: "completed",
      doctor_observations: "Chest clear. CBC ordered.",
      updated_at: "2026-12-04T09:20:00Z",
    });
  const deliveredOrder = () =>
    makePharmacyOrder({
      status: "delivered",
      updated_by: PHARMACY_ID,
      updated_at: "2026-12-04T10:00:00Z",
    });
  const completedTest = () =>
    makeLabOrder({
      status: "completed",
      result_notes: "Haemoglobin 13.4 g/dL — within range",
      report_storage_path: `lab-reports/${LAB_ORDER_ID}/cbc.pdf`,
      report_file_name: "cbc.pdf",
      report_mime_type: "application/pdf",
      updated_by: LAB_ID,
      updated_at: "2026-12-04T11:00:00Z",
    });

  function installRenderMocks() {
    vi.doMock("next/navigation", () => ({
      useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));
  }

  async function render(
    load: () => Promise<ComponentType<Record<string, unknown>>>,
    props: Record<string, unknown>,
  ): Promise<string> {
    installRenderMocks();
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const Component = await load();
    return renderToStaticMarkup(createElement(Component, props));
  }

  it("shows the fulfilled visit to the ordering doctor", async () => {
    const html = await render(
      async () =>
        (await import("@/app/doctor/doctor-orders-panel"))
          .DoctorOrdersPanel as unknown as ComponentType<Record<string, unknown>>,
      {
        appointmentId: APPOINTMENT_ID,
        isActiveAppointment: false,
        pharmacyOrders: [deliveredOrder()],
        labOrders: [completedTest()],
        onFeedback: vi.fn(),
        onOrderCreated: vi.fn(),
      },
    );

    expect(html).toContain("Delivered");
    expect(html).toContain("Completed");
    expect(html).toContain("Haemoglobin 13.4 g/dL — within range");
    expect(html).toContain("cbc.pdf");
    expect(html).toContain("View Lab Report");
  });

  it("shows the fulfilled visit to the patient", async () => {
    const html = await render(
      async () =>
        (await import("@/app/patient/patient-portal-workspace"))
          .PatientPortalWorkspace as unknown as ComponentType<Record<string, unknown>>,
      {
        patientName: "Rohan Sharma",
        doctors: [doctor],
        availableSlots: [],
        appointments: [completedAppointment()],
        appointmentSlots: [makeSlot({ status: "booked" })],
        pharmacyOrders: [deliveredOrder()],
        labOrders: [completedTest()],
      },
    );

    expect(html).toContain("Doctor notes:");
    expect(html).toContain("Delivered");
    expect(html).toContain("Completed");
    expect(html).toContain("Haemoglobin 13.4 g/dL — within range");
    expect(html).toContain("View Report");
  });

  it("shows the delivered order to pharmacy without other roles' controls", async () => {
    const html = await render(
      async () =>
        (await import("@/app/pharmacy/pharmacy-queue-workspace"))
          .PharmacyQueueWorkspace as unknown as ComponentType<Record<string, unknown>>,
      {
        pharmacy,
        orders: [deliveredOrder()],
        profiles: [doctor, patient],
        loadError: null,
        skippedNotice: null,
        namesNotice: null,
        truncationNotice: null,
      },
    );

    expect(html).toContain("Rohan Sharma");
    expect(html).toContain("Dr. Asha Mehta");
    expect(html).toContain("Delivered");
    expect(html).not.toContain("View Report");
    expect(html).not.toContain("Mark completed");
  });

  it("shows the completed test to lab without other roles' controls", async () => {
    const html = await render(
      async () =>
        (await import("@/app/lab/lab-queue-workspace"))
          .LabQueueWorkspace as unknown as ComponentType<Record<string, unknown>>,
      {
        lab,
        orders: [completedTest()],
        profiles: [doctor, patient],
        loadError: null,
        skippedNotice: null,
        profileNotice: null,
        truncatedNotice: null,
      },
    );

    expect(html).toContain("Rohan Sharma");
    expect(html).toContain("Dr. Asha Mehta");
    expect(html).toContain("Completed");
    expect(html).toContain("Haemoglobin 13.4 g/dL — within range");
    expect(html).toContain("cbc.pdf");
    expect(html).not.toContain("Start preparing");
    expect(html).not.toContain("View Report");
  });

  it("shows the completed appointment to admin", async () => {
    const html = await render(
      async () =>
        (await import("@/components/admin/appointment-manager"))
          .AppointmentManager as unknown as ComponentType<Record<string, unknown>>,
      {
        initialAppointments: [completedAppointment()],
        initialSlots: [makeSlot({ status: "booked" })],
        availableSlots: [],
        profiles: [doctor, patient],
      },
    );

    expect(html).toContain("Rohan Sharma");
    expect(html).toContain("Dr. Asha Mehta");
    expect(html).toContain("Completed");
    expect(html).toContain("Persistent dry cough for two weeks");
    expect(html).not.toContain("Mark sample collected");
    expect(html).not.toContain("Start preparing");
  });
});
