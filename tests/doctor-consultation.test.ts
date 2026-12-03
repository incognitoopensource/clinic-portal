import { afterEach, describe, expect, it, vi } from "vitest";
import {
  COMMON_LAB_TEST_PRESETS,
  completeConsultationSchema,
  createLabOrderSchema,
  createPharmacyOrderSchema,
  getDoctorAttachmentSignedUrlSchema,
  getDoctorLabReportSignedUrlSchema,
  MAX_DOCTOR_OBSERVATIONS_LENGTH,
  MAX_LAB_TEST_NAME_LENGTH,
  saveObservationsSchema,
  startConsultationSchema,
} from "@/lib/doctor/schemas";
import type {
  Appointment,
  LabOrder,
  PharmacyOrder,
  Profile,
} from "@/lib/types/domain";

const DOCTOR_ID = "22222222-2222-4222-8222-222222222222";
const PATIENT_ID = "33333333-3333-4333-8333-333333333333";
const SLOT_ID = "44444444-4444-4444-8444-444444444444";
const APPOINTMENT_ID = "55555555-5555-4555-8555-555555555551";
const ATTACHMENT_ID = "66666666-6666-4666-8666-666666666661";
const PHARMACY_ORDER_ID = "77777777-7777-4777-8777-777777777771";
const LAB_ORDER_ID = "88888888-8888-4888-8888-888888888881";

const DOCTOR_AUTH_ERROR = {
  ok: false,
  error: "Only active doctors can perform this action.",
} as const;

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  const role = overrides.role ?? "doctor";
  return {
    id: overrides.id ?? DOCTOR_ID,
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

function makeAppointment(overrides: Partial<Appointment> = {}): Appointment {
  return {
    id: overrides.id ?? APPOINTMENT_ID,
    slot_id: overrides.slot_id ?? SLOT_ID,
    patient_id: overrides.patient_id ?? PATIENT_ID,
    doctor_id: overrides.doctor_id ?? DOCTOR_ID,
    status: overrides.status ?? "scheduled",
    reason_for_visit: overrides.reason_for_visit ?? "Persistent cough",
    medical_history: overrides.medical_history ?? "Mild asthma",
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

describe("doctor consultation Zod schemas", () => {
  it("validates UUIDs and observation length bounds", () => {
    expect(
      startConsultationSchema.safeParse({ appointmentId: APPOINTMENT_ID })
        .success,
    ).toBe(true);
    expect(
      startConsultationSchema.safeParse({ appointmentId: "invalid" }).success,
    ).toBe(false);

    expect(
      getDoctorAttachmentSignedUrlSchema.safeParse({
        attachmentId: ATTACHMENT_ID,
      }).success,
    ).toBe(true);
    expect(
      getDoctorAttachmentSignedUrlSchema.safeParse({ attachmentId: "bad" })
        .success,
    ).toBe(false);

    const trimmed = saveObservationsSchema.safeParse({
      appointmentId: APPOINTMENT_ID,
      doctorObservations: "  Vitals normal.  ",
    });
    expect(trimmed.success).toBe(true);
    if (trimmed.success) {
      expect(trimmed.data.doctorObservations).toBe("Vitals normal.");
    }

    expect(
      saveObservationsSchema.safeParse({
        appointmentId: APPOINTMENT_ID,
        doctorObservations: "a".repeat(MAX_DOCTOR_OBSERVATIONS_LENGTH + 1),
      }).success,
    ).toBe(false);

    expect(
      completeConsultationSchema.safeParse({
        appointmentId: APPOINTMENT_ID,
      }).success,
    ).toBe(true);
    expect(
      completeConsultationSchema.safeParse({
        appointmentId: APPOINTMENT_ID,
        doctorObservations: "a".repeat(MAX_DOCTOR_OBSERVATIONS_LENGTH + 1),
      }).success,
    ).toBe(false);
  });
});

describe("doctor role and status guards", () => {
  it("rejects unauthenticated, inactive, and non-doctor callers before touching Supabase", async () => {
    const createClient = vi.fn();
    const getSessionProfile = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(makeProfile({ role: "doctor", status: "inactive" }))
      .mockResolvedValueOnce(makeProfile({ role: "patient" }))
      .mockResolvedValueOnce(makeProfile({ role: "admin" }))
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(makeProfile({ role: "patient" }))
      .mockResolvedValueOnce(makeProfile({ role: "lab" }));

    vi.doMock("@/lib/auth/session", () => ({ getSessionProfile }));
    vi.doMock("@/lib/supabase/server", () => ({ createClient }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const {
      startConsultationAction,
      saveDoctorObservationsAction,
      completeConsultationAction,
      getDoctorAttachmentSignedUrlAction,
      createPharmacyOrderAction,
      createLabOrderAction,
      getDoctorLabReportSignedUrlAction,
    } = await import("@/lib/doctor/actions");

    expect(
      await startConsultationAction({ appointmentId: APPOINTMENT_ID }),
    ).toEqual(DOCTOR_AUTH_ERROR);
    expect(
      await saveDoctorObservationsAction({
        appointmentId: APPOINTMENT_ID,
        doctorObservations: "Notes",
      }),
    ).toEqual(DOCTOR_AUTH_ERROR);
    expect(
      await completeConsultationAction({ appointmentId: APPOINTMENT_ID }),
    ).toEqual(DOCTOR_AUTH_ERROR);
    expect(
      await getDoctorAttachmentSignedUrlAction({ attachmentId: ATTACHMENT_ID }),
    ).toEqual(DOCTOR_AUTH_ERROR);
    expect(
      await createPharmacyOrderAction({
        appointmentId: APPOINTMENT_ID,
        items: [
          {
            medicineName: "Amoxicillin",
            dosage: "500mg",
            frequency: "Twice daily",
            duration: "5 days",
          },
        ],
      }),
    ).toEqual(DOCTOR_AUTH_ERROR);
    expect(
      await createLabOrderAction({
        appointmentId: APPOINTMENT_ID,
        testName: "CBC",
      }),
    ).toEqual(DOCTOR_AUTH_ERROR);
    expect(
      await getDoctorLabReportSignedUrlAction({ labOrderId: LAB_ORDER_ID }),
    ).toEqual(DOCTOR_AUTH_ERROR);

    expect(createClient).not.toHaveBeenCalled();
  });
});

describe("getDoctorAttachmentSignedUrlAction", () => {
  it("returns a 300s signed URL when the attachment belongs to the calling doctor's appointment", async () => {
    const createSignedUrl = vi.fn().mockResolvedValue({
      data: { signedUrl: "https://signed.example/rx.pdf" },
      error: null,
    });

    const attachmentMaybeSingle = vi.fn().mockResolvedValue({
      data: {
        id: ATTACHMENT_ID,
        appointment_id: APPOINTMENT_ID,
        storage_path: `prescriptions/${APPOINTMENT_ID}/rx.pdf`,
        file_name: "prior-rx.pdf",
      },
      error: null,
    });
    const appointmentMaybeSingle = vi.fn().mockResolvedValue({
      data: { id: APPOINTMENT_ID },
      error: null,
    });

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "appointment_attachments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({ maybeSingle: attachmentMaybeSingle })),
            })),
          };
        }
        if (table === "appointments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({ maybeSingle: appointmentMaybeSingle })),
              })),
            })),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      }),
      storage: {
        from: vi.fn(() => ({ createSignedUrl })),
      },
    };

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { getDoctorAttachmentSignedUrlAction } = await import(
      "@/lib/doctor/actions"
    );

    const result = await getDoctorAttachmentSignedUrlAction({
      attachmentId: ATTACHMENT_ID,
    });

    expect(result).toEqual({
      ok: true,
      data: {
        signedUrl: "https://signed.example/rx.pdf",
        fileName: "prior-rx.pdf",
      },
    });
    expect(supabase.storage.from).toHaveBeenCalledWith("clinic-files");
    expect(createSignedUrl).toHaveBeenCalledWith(
      `prescriptions/${APPOINTMENT_ID}/rx.pdf`,
      300,
    );
  });

  it("rejects non-owner or missing attachments before calling createSignedUrl", async () => {
    const createSignedUrl = vi.fn();

    const attachmentMaybeSingle = vi.fn().mockResolvedValue({
      data: {
        id: ATTACHMENT_ID,
        appointment_id: APPOINTMENT_ID,
        storage_path: `prescriptions/${APPOINTMENT_ID}/rx.pdf`,
        file_name: "prior-rx.pdf",
      },
      error: null,
    });
    const appointmentMaybeSingle = vi.fn().mockResolvedValue({
      data: null,
      error: null,
    });

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "appointment_attachments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({ maybeSingle: attachmentMaybeSingle })),
            })),
          };
        }
        if (table === "appointments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({ maybeSingle: appointmentMaybeSingle })),
              })),
            })),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      }),
      storage: {
        from: vi.fn(() => ({ createSignedUrl })),
      },
    };

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { getDoctorAttachmentSignedUrlAction } = await import(
      "@/lib/doctor/actions"
    );

    const result = await getDoctorAttachmentSignedUrlAction({
      attachmentId: ATTACHMENT_ID,
    });

    expect(result).toEqual({
      ok: false,
      error: "Attachment not found.",
    });
    expect(createSignedUrl).not.toHaveBeenCalled();
  });

  it("returns an error when storage signing fails", async () => {
    const createSignedUrl = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "Storage error" },
    });

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "appointment_attachments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: {
                    id: ATTACHMENT_ID,
                    appointment_id: APPOINTMENT_ID,
                    storage_path: `prescriptions/${APPOINTMENT_ID}/rx.pdf`,
                    file_name: "prior-rx.pdf",
                  },
                  error: null,
                }),
              })),
            })),
          };
        }
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { id: APPOINTMENT_ID },
                  error: null,
                }),
              })),
            })),
          })),
        };
      }),
      storage: {
        from: vi.fn(() => ({ createSignedUrl })),
      },
    };

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { getDoctorAttachmentSignedUrlAction } = await import(
      "@/lib/doctor/actions"
    );

    const result = await getDoctorAttachmentSignedUrlAction({
      attachmentId: ATTACHMENT_ID,
    });

    expect(result).toEqual({
      ok: false,
      error: "Unable to open attachment right now. Please try again.",
    });
  });
});

describe("startConsultationAction", () => {
  it("transitions a scheduled appointment to in_progress and revalidates /doctor", async () => {
    const revalidatePath = vi.fn();
    const updatedAppointment = makeAppointment({ status: "in_progress" });

    const fetchMaybeSingle = vi.fn().mockResolvedValue({
      data: { id: APPOINTMENT_ID, status: "scheduled" },
      error: null,
    });
    const updateMaybeSingle = vi.fn().mockResolvedValue({
      data: updatedAppointment,
      error: null,
    });

    const supabase = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: fetchMaybeSingle })),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                select: vi.fn(() => ({ maybeSingle: updateMaybeSingle })),
              })),
            })),
          })),
        })),
      })),
    };

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath }));

    const { startConsultationAction } = await import("@/lib/doctor/actions");

    const result = await startConsultationAction({
      appointmentId: APPOINTMENT_ID,
    });

    expect(result).toEqual({ ok: true, data: updatedAppointment });
    expect(revalidatePath).toHaveBeenCalledWith("/doctor");
  });

  it("rejects starting an appointment that is not scheduled or not owned", async () => {
    const updateSpy = vi.fn();
    const fetchMaybeSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({
        data: { id: APPOINTMENT_ID, status: "completed" },
        error: null,
      });

    const supabase = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: fetchMaybeSingle })),
          })),
        })),
        update: updateSpy,
      })),
    };

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { startConsultationAction } = await import("@/lib/doctor/actions");

    expect(
      await startConsultationAction({ appointmentId: APPOINTMENT_ID }),
    ).toEqual({ ok: false, error: "Appointment not found." });

    expect(
      await startConsultationAction({ appointmentId: APPOINTMENT_ID }),
    ).toEqual({
      ok: false,
      error: "Only scheduled appointments can be started.",
    });

    expect(updateSpy).not.toHaveBeenCalled();
  });
});

describe("saveDoctorObservationsAction", () => {
  it("saves trimmed observations on scheduled or in_progress appointments", async () => {
    const revalidatePath = vi.fn();
    const updatedAppointment = makeAppointment({
      status: "in_progress",
      doctor_observations: "Clear lungs, mild fever.",
    });

    const updatePayloadSpy = vi.fn(() => ({
      eq: vi.fn(() => ({
        eq: vi.fn(() => ({
          in: vi.fn(() => ({
            select: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: updatedAppointment,
                error: null,
              }),
            })),
          })),
        })),
      })),
    }));

    const supabase = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: APPOINTMENT_ID, status: "in_progress" },
                error: null,
              }),
            })),
          })),
        })),
        update: updatePayloadSpy,
      })),
    };

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath }));

    const { saveDoctorObservationsAction } = await import(
      "@/lib/doctor/actions"
    );

    const result = await saveDoctorObservationsAction({
      appointmentId: APPOINTMENT_ID,
      doctorObservations: "  Clear lungs, mild fever.  ",
    });

    expect(result).toEqual({ ok: true, data: updatedAppointment });
    expect(updatePayloadSpy).toHaveBeenCalledWith({
      doctor_observations: "Clear lungs, mild fever.",
    });
    expect(revalidatePath).toHaveBeenCalledWith("/doctor");
  });

  it("rejects saving observations on completed or cancelled appointments", async () => {
    const updateSpy = vi.fn();
    const fetchMaybeSingle = vi
      .fn()
      .mockResolvedValueOnce({
        data: { id: APPOINTMENT_ID, status: "completed" },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { id: APPOINTMENT_ID, status: "cancelled" },
        error: null,
      });

    const supabase = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: fetchMaybeSingle })),
          })),
        })),
        update: updateSpy,
      })),
    };

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { saveDoctorObservationsAction } = await import(
      "@/lib/doctor/actions"
    );

    const expectedError = {
      ok: false,
      error:
        "Observations can only be edited on scheduled or in-progress appointments.",
    };

    expect(
      await saveDoctorObservationsAction({
        appointmentId: APPOINTMENT_ID,
        doctorObservations: "Note",
      }),
    ).toEqual(expectedError);
    expect(
      await saveDoctorObservationsAction({
        appointmentId: APPOINTMENT_ID,
        doctorObservations: "Note",
      }),
    ).toEqual(expectedError);
    expect(updateSpy).not.toHaveBeenCalled();
  });
});

describe("completeConsultationAction", () => {
  it("completes an in_progress appointment and optionally persists observations", async () => {
    const revalidatePath = vi.fn();
    const completedAppointment = makeAppointment({
      status: "completed",
      doctor_observations: "Follow up in 7 days.",
    });

    const updatePayloadSpy = vi.fn(() => ({
      eq: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            select: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: completedAppointment,
                error: null,
              }),
            })),
          })),
        })),
      })),
    }));

    const supabase = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: APPOINTMENT_ID, status: "in_progress" },
                error: null,
              }),
            })),
          })),
        })),
        update: updatePayloadSpy,
      })),
    };

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath }));

    const { completeConsultationAction } = await import(
      "@/lib/doctor/actions"
    );

    const result = await completeConsultationAction({
      appointmentId: APPOINTMENT_ID,
      doctorObservations: "  Follow up in 7 days.  ",
    });

    expect(result).toEqual({ ok: true, data: completedAppointment });
    expect(updatePayloadSpy).toHaveBeenCalledWith({
      status: "completed",
      doctor_observations: "Follow up in 7 days.",
    });
    expect(revalidatePath).toHaveBeenCalledWith("/doctor");
  });

  it("rejects completing scheduled, completed, or cancelled appointments", async () => {
    const updateSpy = vi.fn();
    const fetchMaybeSingle = vi
      .fn()
      .mockResolvedValueOnce({
        data: { id: APPOINTMENT_ID, status: "scheduled" },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { id: APPOINTMENT_ID, status: "completed" },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { id: APPOINTMENT_ID, status: "cancelled" },
        error: null,
      });

    const supabase = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: fetchMaybeSingle })),
          })),
        })),
        update: updateSpy,
      })),
    };

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { completeConsultationAction } = await import(
      "@/lib/doctor/actions"
    );

    const expectedError = {
      ok: false,
      error: "Only in-progress appointments can be completed.",
    };

    expect(
      await completeConsultationAction({ appointmentId: APPOINTMENT_ID }),
    ).toEqual(expectedError);
    expect(
      await completeConsultationAction({ appointmentId: APPOINTMENT_ID }),
    ).toEqual(expectedError);
    expect(
      await completeConsultationAction({ appointmentId: APPOINTMENT_ID }),
    ).toEqual(expectedError);
    expect(updateSpy).not.toHaveBeenCalled();
  });
});


describe("saveDoctorObservationsAction additional coverage", () => {
  it("saves observations on scheduled appointments, normalizes whitespace to null, and supports FormData", async () => {
    const revalidatePath = vi.fn();
    const inSpy = vi.fn(() => ({
      select: vi.fn(() => ({
        maybeSingle: vi.fn().mockResolvedValue({
          data: makeAppointment({
            status: "scheduled",
            doctor_observations: null,
          }),
          error: null,
        }),
      })),
    }));
    const updatePayloadSpy = vi.fn(() => ({
      eq: vi.fn(() => ({
        eq: vi.fn(() => ({
          in: inSpy,
        })),
      })),
    }));

    const supabase = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: APPOINTMENT_ID, status: "scheduled" },
                error: null,
              }),
            })),
          })),
        })),
        update: updatePayloadSpy,
      })),
    };

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath }));

    const { saveDoctorObservationsAction } = await import(
      "@/lib/doctor/actions"
    );

    const formData = new FormData();
    formData.set("appointmentId", APPOINTMENT_ID);
    formData.set("doctorObservations", "   ");

    const result = await saveDoctorObservationsAction(formData);
    expect(result.ok).toBe(true);
    expect(updatePayloadSpy).toHaveBeenCalledWith({
      doctor_observations: null,
    });
    expect(inSpy).toHaveBeenCalledWith("status", ["scheduled", "in_progress"]);
    expect(revalidatePath).toHaveBeenCalledWith("/doctor");
  });
});

describe("completeConsultationAction additional coverage", () => {
  it("completes an in_progress appointment without overwriting observations when doctorObservations is omitted", async () => {
    const revalidatePath = vi.fn();
    const completedAppointment = makeAppointment({
      status: "completed",
      doctor_observations: "Existing note",
    });

    const updatePayloadSpy = vi.fn(() => ({
      eq: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            select: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: completedAppointment,
                error: null,
              }),
            })),
          })),
        })),
      })),
    }));

    const supabase = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: APPOINTMENT_ID, status: "in_progress" },
                error: null,
              }),
            })),
          })),
        })),
        update: updatePayloadSpy,
      })),
    };

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath }));

    const { completeConsultationAction } = await import(
      "@/lib/doctor/actions"
    );

    const result = await completeConsultationAction({
      appointmentId: APPOINTMENT_ID,
    });

    expect(result).toEqual({ ok: true, data: completedAppointment });
    expect(updatePayloadSpy).toHaveBeenCalledWith({ status: "completed" });
    expect(revalidatePath).toHaveBeenCalledWith("/doctor");
  });

  it("rejects non-string FormData File entry for doctorObservations", async () => {
    const createClient = vi.fn();
    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({ createClient }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { completeConsultationAction } = await import(
      "@/lib/doctor/actions"
    );

    const formData = new FormData();
    formData.set("appointmentId", APPOINTMENT_ID);
    formData.set(
      "doctorObservations",
      new File(["data"], "note.txt", { type: "text/plain" }),
    );

    const result = await completeConsultationAction(formData);
    expect(result.ok).toBe(false);
    expect(createClient).not.toHaveBeenCalled();
  });
});

describe("doctor action concurrency and DB error mapping", () => {
  it("returns CONCURRENT_STATUS_ERROR without revalidating when compare-and-set update affects 0 rows", async () => {
    const revalidatePath = vi.fn();
    const selectMaybeSingle = vi
      .fn()
      .mockResolvedValueOnce({
        data: { id: APPOINTMENT_ID, status: "scheduled" },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { id: APPOINTMENT_ID, status: "in_progress" },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { id: APPOINTMENT_ID, status: "in_progress" },
        error: null,
      });

    const updateMaybeSingle = vi
      .fn()
      .mockResolvedValue({ data: null, error: null });

    const supabase = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: selectMaybeSingle })),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                select: vi.fn(() => ({ maybeSingle: updateMaybeSingle })),
              })),
              in: vi.fn(() => ({
                select: vi.fn(() => ({ maybeSingle: updateMaybeSingle })),
              })),
            })),
          })),
        })),
      })),
    };

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath }));

    const {
      startConsultationAction,
      saveDoctorObservationsAction,
      completeConsultationAction,
    } = await import("@/lib/doctor/actions");

    const expectedError = {
      ok: false,
      error: "Appointment status changed concurrently. Refresh and try again.",
    };

    expect(
      await startConsultationAction({ appointmentId: APPOINTMENT_ID }),
    ).toEqual(expectedError);
    expect(
      await saveDoctorObservationsAction({
        appointmentId: APPOINTMENT_ID,
        doctorObservations: "Note",
      }),
    ).toEqual(expectedError);
    expect(
      await completeConsultationAction({ appointmentId: APPOINTMENT_ID }),
    ).toEqual(expectedError);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("maps 42501 and P0001 database errors cleanly", async () => {
    const updateMaybeSingle = vi
      .fn()
      .mockResolvedValueOnce({
        data: null,
        error: { code: "42501", message: "permission denied" },
      })
      .mockResolvedValueOnce({
        data: null,
        error: { code: "P0001", message: "Invalid appointment transition" },
      });

    const supabase = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: APPOINTMENT_ID, status: "scheduled" },
                error: null,
              }),
            })),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                select: vi.fn(() => ({ maybeSingle: updateMaybeSingle })),
              })),
            })),
          })),
        })),
      })),
    };

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { startConsultationAction } = await import("@/lib/doctor/actions");

    expect(
      await startConsultationAction({ appointmentId: APPOINTMENT_ID }),
    ).toEqual(DOCTOR_AUTH_ERROR);
    expect(
      await startConsultationAction({ appointmentId: APPOINTMENT_ID }),
    ).toEqual({
      ok: false,
      error: "Invalid appointment transition",
    });
  });
});

describe("DoctorPortalPage", () => {
  it("loads doctor-scoped appointments, slots, patients, and attachments", async () => {
    const doctorProfile = makeProfile();
    const patientProfile = makeProfile({
      id: PATIENT_ID,
      role: "patient",
      full_name: "Alice Patient",
    });
    const appointment = makeAppointment();
    const slot = {
      id: SLOT_ID,
      doctor_id: DOCTOR_ID,
      starts_at: "2026-12-03T10:00:00Z",
      ends_at: "2026-12-03T10:30:00Z",
      status: "booked",
      notes: null,
      created_by: DOCTOR_ID,
      created_at: "2026-12-02T00:00:00Z",
      updated_at: "2026-12-02T00:00:00Z",
    };
    const attachment = {
      id: ATTACHMENT_ID,
      appointment_id: APPOINTMENT_ID,
      patient_id: PATIENT_ID,
      storage_path: `prescriptions/${APPOINTMENT_ID}/rx.pdf`,
      file_name: "rx.pdf",
      mime_type: "application/pdf",
      size_bytes: 1024,
      uploaded_by: PATIENT_ID,
      created_at: "2026-12-02T00:00:00Z",
    };

    const appointmentsEq = vi.fn(() => ({
      order: vi.fn(() => ({
        limit: vi.fn().mockResolvedValue({ data: [appointment], error: null }),
      })),
    }));
    const slotsEq = vi.fn(() => ({
      in: vi.fn().mockResolvedValue({ data: [slot], error: null }),
    }));

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "appointments") {
          return { select: vi.fn(() => ({ eq: appointmentsEq })) };
        }
        if (table === "slots") {
          return { select: vi.fn(() => ({ eq: slotsEq })) };
        }
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              in: vi
                .fn()
                .mockResolvedValue({ data: [patientProfile], error: null }),
            })),
          };
        }
        if (table === "appointment_attachments") {
          return {
            select: vi.fn(() => ({
              in: vi.fn(() => ({
                order: vi
                  .fn()
                  .mockResolvedValue({ data: [attachment], error: null }),
              })),
            })),
          };
        }
        if (table === "pharmacy_orders") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => ({
                  order: vi.fn().mockResolvedValue({
                    data: [
                      {
                        id: PHARMACY_ORDER_ID,
                        appointment_id: APPOINTMENT_ID,
                        patient_id: PATIENT_ID,
                        doctor_id: DOCTOR_ID,
                        status: "pending",
                        items: [
                          {
                            medicineName: "Amoxicillin",
                            dosage: "500mg",
                            frequency: "Twice daily",
                            duration: "5 days",
                          },
                        ],
                        notes: null,
                        updated_by: null,
                        created_at: "2026-12-02T00:00:00Z",
                        updated_at: "2026-12-02T00:00:00Z",
                      },
                    ],
                    error: null,
                  }),
                })),
              })),
            })),
          };
        }
        if (table === "lab_orders") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => ({
                  order: vi.fn().mockResolvedValue({
                    data: [
                      {
                        id: LAB_ORDER_ID,
                        appointment_id: APPOINTMENT_ID,
                        patient_id: PATIENT_ID,
                        doctor_id: DOCTOR_ID,
                        test_name: "Complete Blood Count (CBC)",
                        status: "ordered",
                        clinical_notes: null,
                        result_notes: null,
                        report_storage_path: null,
                        report_file_name: null,
                        report_mime_type: null,
                        updated_by: null,
                        created_at: "2026-12-02T00:00:00Z",
                        updated_at: "2026-12-02T00:00:00Z",
                      },
                    ],
                    error: null,
                  }),
                })),
              })),
            })),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      }),
    };

    const requireRole = vi.fn().mockResolvedValue(doctorProfile);
    vi.doMock("@/lib/auth/session", () => ({ requireRole }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));

    const { default: DoctorPortalPage } = await import("@/app/doctor/page");
    const element = (await DoctorPortalPage()) as {
      props: {
        doctor: Profile;
        appointments: Appointment[];
        slots: unknown[];
        patients: Profile[];
        attachments: unknown[];
        pharmacyOrders: PharmacyOrder[];
        labOrders: LabOrder[];
        loadError: string | null;
      };
    };

    expect(requireRole).toHaveBeenCalledWith(["doctor"]);
    expect(appointmentsEq).toHaveBeenCalledWith("doctor_id", DOCTOR_ID);
    expect(slotsEq).toHaveBeenCalledWith("doctor_id", DOCTOR_ID);
    expect(element.props.loadError).toBeNull();
    expect(element.props.appointments).toEqual([appointment]);
    expect(element.props.slots).toEqual([slot]);
    expect(element.props.patients).toEqual([patientProfile]);
    expect(element.props.attachments).toEqual([attachment]);
    expect(element.props.pharmacyOrders).toHaveLength(1);
    expect(element.props.labOrders).toHaveLength(1);
  });

  it("sets loadError when appointments query fails", async () => {
    const supabase = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            order: vi.fn(() => ({
              limit: vi.fn().mockResolvedValue({
                data: null,
                error: { message: "db error" },
              }),
            })),
          })),
        })),
      })),
    };

    vi.doMock("@/lib/auth/session", () => ({
      requireRole: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));

    const { default: DoctorPortalPage } = await import("@/app/doctor/page");
    const element = (await DoctorPortalPage()) as {
      props: {
        appointments: Appointment[];
        loadError: string | null;
      };
    };

    expect(element.props.appointments).toEqual([]);
    expect(element.props.loadError).toBe(
      "Unable to load your consultation queue right now. Please refresh and try again.",
    );
  });

  it("sets loadError when pharmacy_orders or lab_orders query fails", async () => {
    const appointment = makeAppointment();
    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "appointments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(() => ({
                  limit: vi.fn().mockResolvedValue({
                    data: [appointment],
                    error: null,
                  }),
                })),
              })),
            })),
          };
        }
        if (table === "slots") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn().mockResolvedValue({ data: [], error: null }),
              })),
            })),
          };
        }
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              in: vi.fn().mockResolvedValue({ data: [], error: null }),
            })),
          };
        }
        if (table === "appointment_attachments") {
          return {
            select: vi.fn(() => ({
              in: vi.fn(() => ({
                order: vi.fn().mockResolvedValue({ data: [], error: null }),
              })),
            })),
          };
        }
        if (table === "pharmacy_orders") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => ({
                  order: vi.fn().mockResolvedValue({
                    data: null,
                    error: { message: "orders db error" },
                  }),
                })),
              })),
            })),
          };
        }
        if (table === "lab_orders") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => ({
                  order: vi.fn().mockResolvedValue({ data: [], error: null }),
                })),
              })),
            })),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      }),
    };

    vi.doMock("@/lib/auth/session", () => ({
      requireRole: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));

    const { default: DoctorPortalPage } = await import("@/app/doctor/page");
    const element = (await DoctorPortalPage()) as {
      props: {
        loadError: string | null;
      };
    };

    expect(element.props.loadError).toBe(
      "Unable to load your consultation queue right now. Please refresh and try again.",
    );
  });
});

describe("doctor order Zod schemas", () => {
  it("validates pharmacy orders, lab orders, and lab report signed URL inputs", () => {
    expect(COMMON_LAB_TEST_PRESETS.length).toBeGreaterThan(0);

    expect(
      createPharmacyOrderSchema.safeParse({
        appointmentId: APPOINTMENT_ID,
        items: [],
      }).success,
    ).toBe(false);

    expect(
      createPharmacyOrderSchema.safeParse({
        appointmentId: APPOINTMENT_ID,
        items: [
          {
            medicineName: "  Amoxicillin  ",
            dosage: "500mg",
            frequency: "Twice daily",
            duration: "5 days",
            instructions: "  After meals ",
          },
        ],
        notes: "  Check penicillin allergy ",
      }).success,
    ).toBe(true);

    expect(
      createPharmacyOrderSchema.safeParse({
        appointmentId: APPOINTMENT_ID,
        items: [
          {
            medicineName: " ",
            dosage: "500mg",
            frequency: "Twice daily",
            duration: "5 days",
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      createLabOrderSchema.safeParse({
        appointmentId: APPOINTMENT_ID,
        testName: "   ",
      }).success,
    ).toBe(false);

    expect(
      createLabOrderSchema.safeParse({
        appointmentId: APPOINTMENT_ID,
        testName: "a".repeat(MAX_LAB_TEST_NAME_LENGTH + 1),
      }).success,
    ).toBe(false);

    expect(
      createLabOrderSchema.safeParse({
        appointmentId: "invalid-uuid",
        testName: "CBC",
      }).success,
    ).toBe(false);

    expect(
      getDoctorLabReportSignedUrlSchema.safeParse({
        labOrderId: LAB_ORDER_ID,
      }).success,
    ).toBe(true);
    expect(
      getDoctorLabReportSignedUrlSchema.safeParse({
        labOrderId: "not-a-uuid",
      }).success,
    ).toBe(false);
  });
});

describe("createPharmacyOrderAction", () => {
  it("creates a pending pharmacy order for an active owned appointment and revalidates /doctor", async () => {
    const createdOrder: PharmacyOrder = {
      id: PHARMACY_ORDER_ID,
      appointment_id: APPOINTMENT_ID,
      patient_id: PATIENT_ID,
      doctor_id: DOCTOR_ID,
      status: "pending",
      items: [
        {
          medicineName: "Amoxicillin",
          dosage: "500mg",
          frequency: "Twice daily",
          duration: "5 days",
          instructions: "After meals",
        },
      ],
      notes: null,
      updated_by: null,
      created_at: "2026-12-03T01:00:00Z",
      updated_at: "2026-12-03T01:00:00Z",
    };

    const insertMock = vi.fn(() => ({
      select: vi.fn(() => ({
        maybeSingle: vi.fn().mockResolvedValue({
          data: createdOrder,
          error: null,
        }),
      })),
    }));

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "appointments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: {
                      id: APPOINTMENT_ID,
                      patient_id: PATIENT_ID,
                      status: "in_progress",
                    },
                    error: null,
                  }),
                })),
              })),
            })),
          };
        }
        if (table === "pharmacy_orders") {
          return { insert: insertMock };
        }
        throw new Error(`Unexpected table: ${table}`);
      }),
    };

    const revalidatePath = vi.fn();
    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath }));

    const { createPharmacyOrderAction } = await import("@/lib/doctor/actions");
    const result = await createPharmacyOrderAction({
      appointmentId: APPOINTMENT_ID,
      items: [
        {
          medicineName: "  Amoxicillin ",
          dosage: "500mg",
          frequency: "Twice daily",
          duration: "5 days",
          instructions: "  After meals ",
        },
      ],
      notes: "   ",
    });

    expect(result).toEqual({ ok: true, data: createdOrder });
    expect(insertMock).toHaveBeenCalledWith({
      appointment_id: APPOINTMENT_ID,
      patient_id: PATIENT_ID,
      doctor_id: DOCTOR_ID,
      status: "pending",
      items: [
        {
          medicineName: "Amoxicillin",
          dosage: "500mg",
          frequency: "Twice daily",
          duration: "5 days",
          instructions: "After meals",
        },
      ],
      notes: null,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/doctor");
  });

  it("rejects pharmacy order creation for unowned, completed, or cancelled appointments", async () => {
    const insertMock = vi.fn();
    const maybeSingleMock = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({
        data: { id: APPOINTMENT_ID, patient_id: PATIENT_ID, status: "completed" },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { id: APPOINTMENT_ID, patient_id: PATIENT_ID, status: "cancelled" },
        error: null,
      });

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "appointments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  maybeSingle: maybeSingleMock,
                })),
              })),
            })),
          };
        }
        if (table === "pharmacy_orders") {
          return { insert: insertMock };
        }
        throw new Error(`Unexpected table: ${table}`);
      }),
    };

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { createPharmacyOrderAction } = await import("@/lib/doctor/actions");
    const payload = {
      appointmentId: APPOINTMENT_ID,
      items: [
        {
          medicineName: "Ibuprofen",
          dosage: "400mg",
          frequency: "SOS",
          duration: "3 days",
        },
      ],
    };

    expect(await createPharmacyOrderAction(payload)).toEqual({
      ok: false,
      error: "Appointment not found.",
    });
    expect(await createPharmacyOrderAction(payload)).toEqual({
      ok: false,
      error:
        "Orders can only be issued for scheduled or in-progress consultations.",
    });
    expect(await createPharmacyOrderAction(payload)).toEqual({
      ok: false,
      error:
        "Orders can only be issued for scheduled or in-progress consultations.",
    });
    expect(insertMock).not.toHaveBeenCalled();
  });
});

describe("createLabOrderAction", () => {
  it("creates an ordered lab order from FormData or object and normalizes blank clinicalNotes", async () => {
    const createdLabOrder: LabOrder = {
      id: LAB_ORDER_ID,
      appointment_id: APPOINTMENT_ID,
      patient_id: PATIENT_ID,
      doctor_id: DOCTOR_ID,
      test_name: "Complete Blood Count (CBC)",
      status: "ordered",
      clinical_notes: null,
      result_notes: null,
      report_storage_path: null,
      report_file_name: null,
      report_mime_type: null,
      updated_by: null,
      created_at: "2026-12-03T01:00:00Z",
      updated_at: "2026-12-03T01:00:00Z",
    };

    const insertMock = vi.fn(() => ({
      select: vi.fn(() => ({
        maybeSingle: vi.fn().mockResolvedValue({
          data: createdLabOrder,
          error: null,
        }),
      })),
    }));

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "appointments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: {
                      id: APPOINTMENT_ID,
                      patient_id: PATIENT_ID,
                      status: "scheduled",
                    },
                    error: null,
                  }),
                })),
              })),
            })),
          };
        }
        if (table === "lab_orders") {
          return { insert: insertMock };
        }
        throw new Error(`Unexpected table: ${table}`);
      }),
    };

    const revalidatePath = vi.fn();
    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath }));

    const { createLabOrderAction } = await import("@/lib/doctor/actions");
    const formData = new FormData();
    formData.set("appointmentId", APPOINTMENT_ID);
    formData.set("testName", "  Complete Blood Count (CBC) ");
    formData.set("clinicalNotes", "   ");

    const result = await createLabOrderAction(formData);
    expect(result).toEqual({ ok: true, data: createdLabOrder });
    expect(insertMock).toHaveBeenCalledWith({
      appointment_id: APPOINTMENT_ID,
      patient_id: PATIENT_ID,
      doctor_id: DOCTOR_ID,
      test_name: "Complete Blood Count (CBC)",
      status: "ordered",
      clinical_notes: null,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/doctor");
  });

  it("rejects lab order creation for unowned or completed appointments", async () => {
    const insertMock = vi.fn();
    const maybeSingleMock = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({
        data: { id: APPOINTMENT_ID, patient_id: PATIENT_ID, status: "completed" },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { id: APPOINTMENT_ID, patient_id: PATIENT_ID, status: "cancelled" },
        error: null,
      });

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "appointments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  maybeSingle: maybeSingleMock,
                })),
              })),
            })),
          };
        }
        if (table === "lab_orders") {
          return { insert: insertMock };
        }
        throw new Error(`Unexpected table: ${table}`);
      }),
    };

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { createLabOrderAction } = await import("@/lib/doctor/actions");

    expect(
      await createLabOrderAction({
        appointmentId: APPOINTMENT_ID,
        testName: "Lipid Panel",
      }),
    ).toEqual({ ok: false, error: "Appointment not found." });
    expect(
      await createLabOrderAction({
        appointmentId: APPOINTMENT_ID,
        testName: "Lipid Panel",
      }),
    ).toEqual({
      ok: false,
      error:
        "Orders can only be issued for scheduled or in-progress consultations.",
    });
    expect(
      await createLabOrderAction({
        appointmentId: APPOINTMENT_ID,
        testName: "Lipid Panel",
      }),
    ).toEqual({
      ok: false,
      error:
        "Orders can only be issued for scheduled or in-progress consultations.",
    });
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("persists trimmed non-empty notes and clinicalNotes in pharmacy and lab orders", async () => {
    const pharmacyOrder: PharmacyOrder = {
      id: PHARMACY_ORDER_ID,
      appointment_id: APPOINTMENT_ID,
      patient_id: PATIENT_ID,
      doctor_id: DOCTOR_ID,
      status: "pending",
      items: [
        {
          medicineName: "Paracetamol",
          dosage: "500mg",
          frequency: "TID",
          duration: "3 days",
        },
      ],
      notes: "Take with water",
      updated_by: null,
      created_at: "2026-12-03T01:00:00Z",
      updated_at: "2026-12-03T01:00:00Z",
    };
    const labOrder: LabOrder = {
      id: LAB_ORDER_ID,
      appointment_id: APPOINTMENT_ID,
      patient_id: PATIENT_ID,
      doctor_id: DOCTOR_ID,
      test_name: "HbA1c",
      status: "ordered",
      clinical_notes: "Fasting sample preferred",
      result_notes: null,
      report_storage_path: null,
      report_file_name: null,
      report_mime_type: null,
      updated_by: null,
      created_at: "2026-12-03T01:00:00Z",
      updated_at: "2026-12-03T01:00:00Z",
    };

    const pharmacyInsertMock = vi.fn(() => ({
      select: vi.fn(() => ({
        maybeSingle: vi.fn().mockResolvedValue({ data: pharmacyOrder, error: null }),
      })),
    }));
    const labInsertMock = vi.fn(() => ({
      select: vi.fn(() => ({
        maybeSingle: vi.fn().mockResolvedValue({ data: labOrder, error: null }),
      })),
    }));

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "appointments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: {
                      id: APPOINTMENT_ID,
                      patient_id: PATIENT_ID,
                      status: "in_progress",
                    },
                    error: null,
                  }),
                })),
              })),
            })),
          };
        }
        if (table === "pharmacy_orders") {
          return { insert: pharmacyInsertMock };
        }
        if (table === "lab_orders") {
          return { insert: labInsertMock };
        }
        throw new Error(`Unexpected table: ${table}`);
      }),
    };

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const { createPharmacyOrderAction, createLabOrderAction } = await import(
      "@/lib/doctor/actions"
    );

    const pharmacyRes = await createPharmacyOrderAction({
      appointmentId: APPOINTMENT_ID,
      items: pharmacyOrder.items,
      notes: "  Take with water  ",
    });
    expect(pharmacyRes).toEqual({ ok: true, data: pharmacyOrder });
    expect(pharmacyInsertMock).toHaveBeenCalledWith(
      expect.objectContaining({ notes: "Take with water" }),
    );

    const labRes = await createLabOrderAction({
      appointmentId: APPOINTMENT_ID,
      testName: "HbA1c",
      clinicalNotes: "  Fasting sample preferred  ",
    });
    expect(labRes).toEqual({ ok: true, data: labOrder });
    expect(labInsertMock).toHaveBeenCalledWith(
      expect.objectContaining({ clinical_notes: "Fasting sample preferred" }),
    );
  });
});

describe("getDoctorLabReportSignedUrlAction", () => {
  it("returns a 300s signed URL for an owned lab order with a report", async () => {
    const createSignedUrl = vi.fn().mockResolvedValue({
      data: { signedUrl: "https://signed.example.com/lab-report.pdf" },
      error: null,
    });
    const supabase = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: {
                  id: LAB_ORDER_ID,
                  report_storage_path: `lab-reports/${LAB_ORDER_ID}/report.pdf`,
                },
                error: null,
              }),
            })),
          })),
        })),
      })),
      storage: {
        from: vi.fn(() => ({ createSignedUrl })),
      },
    };

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));

    const { getDoctorLabReportSignedUrlAction } = await import(
      "@/lib/doctor/actions"
    );
    const result = await getDoctorLabReportSignedUrlAction({
      labOrderId: LAB_ORDER_ID,
    });

    expect(result).toEqual({
      ok: true,
      data: { signedUrl: "https://signed.example.com/lab-report.pdf" },
    });
    expect(createSignedUrl).toHaveBeenCalledWith(
      `lab-reports/${LAB_ORDER_ID}/report.pdf`,
      300,
    );
  });

  it("rejects non-owner/missing lab orders or missing reports before calling createSignedUrl", async () => {
    const createSignedUrl = vi.fn();
    const maybeSingleMock = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({
        data: { id: LAB_ORDER_ID, report_storage_path: null },
        error: null,
      });

    const supabase = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: maybeSingleMock,
            })),
          })),
        })),
      })),
      storage: {
        from: vi.fn(() => ({ createSignedUrl })),
      },
    };

    vi.doMock("@/lib/auth/session", () => ({
      getSessionProfile: vi.fn().mockResolvedValue(makeProfile()),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(supabase),
    }));

    const { getDoctorLabReportSignedUrlAction } = await import(
      "@/lib/doctor/actions"
    );

    expect(
      await getDoctorLabReportSignedUrlAction({ labOrderId: LAB_ORDER_ID }),
    ).toEqual({ ok: false, error: "Lab order not found." });
    expect(
      await getDoctorLabReportSignedUrlAction({ labOrderId: LAB_ORDER_ID }),
    ).toEqual({ ok: false, error: "Lab report is not available yet." });
    expect(createSignedUrl).not.toHaveBeenCalled();
  });
});
