import { afterEach, describe, expect, it, vi } from "vitest";
import {
  completeConsultationSchema,
  getDoctorAttachmentSignedUrlSchema,
  MAX_DOCTOR_OBSERVATIONS_LENGTH,
  saveObservationsSchema,
  startConsultationSchema,
} from "@/lib/doctor/schemas";
import type { Appointment, Profile } from "@/lib/types/domain";

const DOCTOR_ID = "22222222-2222-4222-8222-222222222222";
const PATIENT_ID = "33333333-3333-4333-8333-333333333333";
const SLOT_ID = "44444444-4444-4444-8444-444444444444";
const APPOINTMENT_ID = "55555555-5555-4555-8555-555555555551";
const ATTACHMENT_ID = "66666666-6666-4666-8666-666666666661";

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
      .mockResolvedValueOnce(makeProfile({ role: "admin" }));

    vi.doMock("@/lib/auth/session", () => ({ getSessionProfile }));
    vi.doMock("@/lib/supabase/server", () => ({ createClient }));
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));

    const {
      startConsultationAction,
      saveDoctorObservationsAction,
      completeConsultationAction,
      getDoctorAttachmentSignedUrlAction,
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
