import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "../src/lib/supabase/admin";
import type { UserRole } from "../src/lib/types/domain";

interface DemoAccount {
  email: string;
  fullName: string;
  role: UserRole;
  specialty: string | null;
}

export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  {
    email: "admin@clinic.local",
    fullName: "Clinic Admin",
    role: "admin",
    specialty: null,
  },
  {
    email: "doctor1@clinic.local",
    fullName: "Dr. Asha Mehta",
    role: "doctor",
    specialty: "General Medicine",
  },
  {
    email: "doctor2@clinic.local",
    fullName: "Dr. Vikram Rao",
    role: "doctor",
    specialty: "Pediatrics",
  },
  {
    email: "pharmacy@clinic.local",
    fullName: "Clinic Pharmacy",
    role: "pharmacy",
    specialty: null,
  },
  {
    email: "lab@clinic.local",
    fullName: "Clinic Diagnostics Lab",
    role: "lab",
    specialty: null,
  },
  {
    email: "patient@clinic.local",
    fullName: "Rohan Sharma",
    role: "patient",
    specialty: null,
  },
];

/**
 * One ready-to-work demo visit. The rows start at `scheduled`, `pending`, and
 * `ordered` on purpose: Doctor, Pharmacy, and Lab each get real work on first
 * login, and re-seeding never resets progress.
 */
export const DEMO_VISIT = {
  reasonForVisit: "Demo visit — persistent dry cough",
  medicalHistory:
    "Mild asthma since 2019. No known drug allergies. Non-smoker.",
  pharmacyNotes: "Complete the full course even if symptoms improve.",
  medicationItems: [
    {
      medicineName: "Amoxicillin",
      dosage: "500 mg",
      frequency: "Twice daily",
      duration: "5 days",
      instructions: "Take after meals",
    },
  ],
  testName: "Complete Blood Count",
  clinicalNotes: "Fasting sample preferred. Rule out bacterial infection.",
} as const;

export interface DemoVisitSeedContext {
  patientId: string;
  doctorId: string;
}

export function buildDemoAppointment(
  context: DemoVisitSeedContext & { slotId: string; bookedBy: string },
): {
  slot_id: string;
  patient_id: string;
  doctor_id: string;
  status: "scheduled";
  reason_for_visit: string;
  medical_history: string;
  doctor_observations: null;
  booked_by: string;
} {
  return {
    slot_id: context.slotId,
    patient_id: context.patientId,
    doctor_id: context.doctorId,
    status: "scheduled",
    reason_for_visit: DEMO_VISIT.reasonForVisit,
    medical_history: DEMO_VISIT.medicalHistory,
    doctor_observations: null,
    booked_by: context.bookedBy,
  };
}

export function buildDemoPharmacyOrder(
  context: DemoVisitSeedContext & { appointmentId: string },
): {
  appointment_id: string;
  patient_id: string;
  doctor_id: string;
  status: "pending";
  items: Array<{
    medicineName: string;
    dosage: string;
    frequency: string;
    duration: string;
    instructions: string;
  }>;
  notes: string;
} {
  return {
    appointment_id: context.appointmentId,
    patient_id: context.patientId,
    doctor_id: context.doctorId,
    status: "pending",
    items: DEMO_VISIT.medicationItems.map((item) => ({ ...item })),
    notes: DEMO_VISIT.pharmacyNotes,
  };
}

export function buildDemoLabOrder(
  context: DemoVisitSeedContext & { appointmentId: string },
): {
  appointment_id: string;
  patient_id: string;
  doctor_id: string;
  test_name: string;
  status: "ordered";
  clinical_notes: string;
  result_notes: null;
  report_storage_path: null;
  report_file_name: null;
  report_mime_type: null;
} {
  return {
    appointment_id: context.appointmentId,
    patient_id: context.patientId,
    doctor_id: context.doctorId,
    test_name: DEMO_VISIT.testName,
    status: "ordered",
    clinical_notes: DEMO_VISIT.clinicalNotes,
    result_notes: null,
    report_storage_path: null,
    report_file_name: null,
    report_mime_type: null,
  };
}

/**
 * A future window used only when every seeded slot is already booked. It sits
 * at 11:00 UTC, an hour after the regular 09:00-10:30 grid, so it cannot
 * overlap the windows `buildSampleSlotWindows` creates.
 */
export function buildDemoVisitSlot(
  doctorId: string,
  createdBy: string,
  referenceDate = new Date(),
  attempt = 0,
): {
  doctor_id: string;
  starts_at: string;
  ends_at: string;
  status: "available";
  notes: string;
  created_by: string;
} {
  const base = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate() + 2,
    11,
    0,
    0,
    0,
  );
  const start = new Date(base + attempt * 90 * 60_000);

  return {
    doctor_id: doctorId,
    starts_at: start.toISOString(),
    ends_at: new Date(start.getTime() + 30 * 60_000).toISOString(),
    status: "available",
    notes: "Demo visit slot",
    created_by: createdBy,
  };
}

export interface SeedMode {
  check: boolean;
  demoVisit: boolean;
}

export function parseSeedArgs(argv: readonly string[]): SeedMode {
  const known = new Set(["--check", "--no-demo-visit"]);
  const unknown = argv.filter((arg) => !known.has(arg));
  if (unknown.length > 0) {
    throw new Error(
      `Unknown seed option(s): ${unknown.join(", ")}. Usage: npm run seed [-- --check] [-- --no-demo-visit]`,
    );
  }

  return {
    check: argv.includes("--check"),
    demoVisit: !argv.includes("--no-demo-visit"),
  };
}

export interface ReadinessCheck {
  label: string;
  ok: boolean;
  detail?: string;
}

export function summarizeReadiness(checks: readonly ReadinessCheck[]): {
  allPassed: boolean;
  lines: string[];
} {
  return {
    allPassed: checks.every((check) => check.ok),
    lines: checks.map(
      (check) =>
        `${check.ok ? "ok  " : "FAIL"} ${check.label}${
          check.detail ? ` — ${check.detail}` : ""
        }`,
    ),
  };
}

export function loadEnvLocalIfPresent(
  envPath = path.resolve(process.cwd(), ".env.local"),
): void {
  if (!existsSync(envPath)) {
    return;
  }

  const content = readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }

    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

async function listAllAuthUsers(
  supabase: ReturnType<typeof createAdminClient>,
): Promise<Map<string, User>> {
  const usersByEmail = new Map<string, User>();
  let page = 1;
  const perPage = 200;

  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage,
    });

    if (error) {
      throw new Error(`Failed to list auth users: ${error.message}`);
    }

    for (const user of data.users) {
      if (user.email) {
        usersByEmail.set(user.email.toLowerCase(), user);
      }
    }

    if (data.users.length < perPage) {
      break;
    }
    page += 1;
  }

  return usersByEmail;
}

export function buildSampleSlotWindows(
  doctorId: string,
  createdBy: string,
  referenceDate = new Date(),
): Array<{
  doctor_id: string;
  starts_at: string;
  ends_at: string;
  status: "available";
  notes: string;
  created_by: string;
}> {
  const baseUtcDay = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate() + 1,
    9,
    0,
    0,
    0,
  );

  const offsetsMinutes = [0, 30, 60];
  return offsetsMinutes.map((offsetMinutes) => {
    const start = new Date(baseUtcDay + offsetMinutes * 60_000);
    const end = new Date(start.getTime() + 30 * 60_000);

    return {
      doctor_id: doctorId,
      starts_at: start.toISOString(),
      ends_at: end.toISOString(),
      status: "available",
      notes: "Standard 30-minute consultation slot",
      created_by: createdBy,
    };
  });
}

async function findOrCreateDemoSlot(
  supabase: ReturnType<typeof createAdminClient>,
  doctorId: string,
  adminId: string,
  nowIso: string,
): Promise<string> {
  const { data: openSlot, error: findError } = await supabase
    .from("slots")
    .select("id")
    .eq("doctor_id", doctorId)
    .eq("status", "available")
    .gt("starts_at", nowIso)
    .order("starts_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (findError) {
    throw new Error(
      `Failed to find an open slot for the demo visit: ${findError.message}`,
    );
  }
  if (openSlot?.id) {
    return openSlot.id as string;
  }

  // Every seeded slot is booked or blocked; add a dedicated demo window
  // without ever touching a booked one.
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = buildDemoVisitSlot(
      doctorId,
      adminId,
      new Date(),
      attempt,
    );
    const { data: created, error: insertError } = await supabase
      .from("slots")
      .insert(candidate)
      .select("id")
      .maybeSingle();

    if (insertError) {
      // 23505: identical window already exists. 23P01: the window overlaps an
      // existing slot for this doctor (the overlap trigger's error code).
      if (insertError.code === "23505" || insertError.code === "23P01") {
        continue;
      }
      throw new Error(
        `Failed to create a demo visit slot: ${insertError.message}`,
      );
    }
    if (created?.id) {
      return created.id as string;
    }
  }

  throw new Error("Could not create a demo visit slot after 8 attempts.");
}

export async function ensureDemoOrders(
  supabase: ReturnType<typeof createAdminClient>,
  context: DemoVisitSeedContext & { appointmentId: string },
): Promise<{ insertedPharmacy: boolean; insertedLab: boolean }> {
  const { data: existingPharmacy, error: pharmacyReadError } = await supabase
    .from("pharmacy_orders")
    .select("id")
    .eq("appointment_id", context.appointmentId)
    .limit(1)
    .maybeSingle();

  if (pharmacyReadError) {
    throw new Error(
      `Failed to check the demo pharmacy order: ${pharmacyReadError.message}`,
    );
  }

  let insertedPharmacy = false;
  if (!existingPharmacy) {
    const { error } = await supabase
      .from("pharmacy_orders")
      .insert(buildDemoPharmacyOrder(context));
    if (error) {
      throw new Error(`Failed to seed the demo pharmacy order: ${error.message}`);
    }
    insertedPharmacy = true;
  }

  const { data: existingLab, error: labReadError } = await supabase
    .from("lab_orders")
    .select("id")
    .eq("appointment_id", context.appointmentId)
    .limit(1)
    .maybeSingle();

  if (labReadError) {
    throw new Error(
      `Failed to check the demo lab order: ${labReadError.message}`,
    );
  }

  let insertedLab = false;
  if (!existingLab) {
    const { error } = await supabase
      .from("lab_orders")
      .insert(buildDemoLabOrder(context));
    if (error) {
      throw new Error(`Failed to seed the demo lab order: ${error.message}`);
    }
    insertedLab = true;
  }

  return { insertedPharmacy, insertedLab };
}

export type DemoVisitSeedOutcome = "created" | "reused" | "completed";

export async function seedDemoVisit(
  supabase: ReturnType<typeof createAdminClient>,
  context: DemoVisitSeedContext & { adminId: string },
): Promise<DemoVisitSeedOutcome> {
  // Idempotency key: demo patient + fixed visit reason. No unique index backs
  // it, so two seeds running at the same moment can both miss and create two
  // visits. Run the seed once at a time (documented in README).
  const { data: existing, error: existingError } = await supabase
    .from("appointments")
    .select("id, doctor_id, status")
    .eq("patient_id", context.patientId)
    .eq("reason_for_visit", DEMO_VISIT.reasonForVisit)
    .limit(1)
    .maybeSingle();

  if (existingError) {
    throw new Error(
      `Failed to check for an existing demo visit: ${existingError.message}`,
    );
  }

  if (existing?.id) {
    const status = existing.status as string | null;
    if (status !== "scheduled" && status !== "in_progress") {
      // The visit has already been worked. Inserting orders now would trip
      // guard_order_active_appointment_insert, and writing into a progressed
      // visit is exactly what this seed must not do.
      console.warn(
        `[seed] Demo visit ${existing.id} is ${status}; leaving it untouched. Use a fresh project to seed another visit.`,
      );
      return "reused";
    }

    const orders = await ensureDemoOrders(supabase, {
      appointmentId: existing.id as string,
      patientId: context.patientId,
      doctorId: (existing.doctor_id as string | null) ?? context.doctorId,
    });
    return orders.insertedPharmacy || orders.insertedLab ? "completed" : "reused";
  }

  const slotId = await findOrCreateDemoSlot(
    supabase,
    context.doctorId,
    context.adminId,
    new Date().toISOString(),
  );

  // AD-3: booking goes through the transactional RPC even from the seed, so a
  // slot and its appointment can never disagree (and a concurrent patient
  // booking gets the RPC's refusal instead of a unique-index violation).
  const { data: booked, error: bookError } = await supabase.rpc(
    "book_appointment_slot",
    {
      p_slot_id: slotId,
      p_patient_id: context.patientId,
      p_reason_for_visit: DEMO_VISIT.reasonForVisit,
      p_medical_history: DEMO_VISIT.medicalHistory,
    },
  );

  const appointment = booked as {
    id: string;
    doctor_id: string | null;
  } | null;

  if (bookError || !appointment?.id) {
    throw new Error(
      `Failed to book the demo slot: ${
        bookError?.message ?? "no appointment returned"
      }`,
    );
  }

  await ensureDemoOrders(supabase, {
    appointmentId: appointment.id,
    patientId: context.patientId,
    doctorId: appointment.doctor_id ?? context.doctorId,
  });

  return "created";
}

export async function collectReadinessChecks(
  supabase: ReturnType<typeof createAdminClient>,
): Promise<ReadinessCheck[]> {
  const checks: ReadinessCheck[] = [];
  const profilesByEmail = new Map<
    string,
    { id: string; role: string; status: string }
  >();

  for (const account of DEMO_ACCOUNTS) {
    const { data, error } = await supabase
      .from("profiles")
      .select("id, role, status")
      .eq("email", account.email)
      .maybeSingle();

    if (error) {
      throw new Error(
        `Failed to check the ${account.role} account: ${error.message}`,
      );
    }

    const row = data as
      | { id: string; role: string; status: string }
      | null;
    if (row) {
      profilesByEmail.set(account.email, row);
    }

    checks.push({
      label: `${account.role} account ${account.email}`,
      ok: row?.role === account.role && row?.status === "active",
      detail: row ? `${row.role}/${row.status}` : "profile missing",
    });
  }

  const doctorAccounts = DEMO_ACCOUNTS.filter(
    (account) => account.role === "doctor",
  );
  const readyDoctors = doctorAccounts.filter(
    (account) => profilesByEmail.get(account.email)?.status === "active",
  );
  checks.push({
    label: "two active demo doctors",
    ok: readyDoctors.length === doctorAccounts.length,
    detail: `${readyDoctors.length}/${doctorAccounts.length}`,
  });

  const nowIso = new Date().toISOString();
  for (const account of readyDoctors) {
    const doctor = profilesByEmail.get(account.email)!;
    const { count, error } = await supabase
      .from("slots")
      .select("id", { count: "exact", head: true })
      .eq("doctor_id", doctor.id)
      .eq("status", "available")
      .gt("starts_at", nowIso);

    if (error) {
      throw new Error(
        `Failed to check future slots for ${account.email}: ${error.message}`,
      );
    }

    checks.push({
      label: `future available slot for ${account.email}`,
      ok: (count ?? 0) > 0,
      detail: `${count ?? 0} open`,
    });
  }

  const patientAccount = DEMO_ACCOUNTS.find(
    (account) => account.role === "patient",
  )!;
  const patient = profilesByEmail.get(patientAccount.email);

  if (!patient) {
    checks.push({
      label: "demo visit appointment",
      ok: false,
      detail: "patient profile missing",
    });
  } else {
    const { data: appointment, error } = await supabase
      .from("appointments")
      .select("id, status, slot_id")
      .eq("patient_id", patient.id)
      .eq("reason_for_visit", DEMO_VISIT.reasonForVisit)
      .limit(1)
      .maybeSingle();

    if (error) {
      throw new Error(
        `Failed to check the demo appointment: ${error.message}`,
      );
    }

    checks.push({
      label: "demo visit appointment",
      ok: Boolean(appointment?.id),
      detail: appointment ? `present (${appointment.status})` : "missing",
    });

    if (appointment?.id) {
      checks.push({
        label: "demo visit is not cancelled",
        ok: appointment.status !== "cancelled",
        detail:
          appointment.status === "cancelled"
            ? "appointment cancelled"
            : String(appointment.status),
      });

      if (appointment.slot_id) {
        const { data: slot, error: slotError } = await supabase
          .from("slots")
          .select("status, starts_at")
          .eq("id", appointment.slot_id)
          .maybeSingle();

        if (slotError) {
          throw new Error(
            `Failed to check the demo visit slot: ${slotError.message}`,
          );
        }

        checks.push({
          label: "demo visit slot is booked",
          ok: slot?.status === "booked",
          detail: slot ? `slot ${slot.status}` : "slot missing",
        });
        checks.push({
          label: "demo visit slot is in the future",
          ok:
            typeof slot?.starts_at === "string" &&
            new Date(slot.starts_at).getTime() > Date.now(),
          detail:
            typeof slot?.starts_at === "string"
              ? slot.starts_at
              : "slot missing",
        });
      }

      const { data: pharmacy, error: pharmacyError } = await supabase
        .from("pharmacy_orders")
        .select("id, status, items")
        .eq("appointment_id", appointment.id)
        .maybeSingle();

      if (pharmacyError) {
        throw new Error(
          `Failed to check the demo pharmacy order: ${pharmacyError.message}`,
        );
      }

      const pharmacyItems = Array.isArray(pharmacy?.items)
        ? pharmacy.items.length
        : 0;
      checks.push({
        label: "demo pharmacy order",
        ok: Boolean(pharmacy?.id) && pharmacyItems > 0,
        detail: pharmacy
          ? `${pharmacy.status} — ${pharmacyItems} item(s)`
          : "missing",
      });

      const { data: lab, error: labError } = await supabase
        .from("lab_orders")
        .select("id, status, test_name")
        .eq("appointment_id", appointment.id)
        .maybeSingle();

      if (labError) {
        throw new Error(
          `Failed to check the demo lab order: ${labError.message}`,
        );
      }

      const labTestName =
        typeof lab?.test_name === "string" ? lab.test_name.trim() : "";
      checks.push({
        label: "demo lab order",
        ok: Boolean(lab?.id) && labTestName.length > 0,
        detail: lab
          ? `${lab.status} — ${labTestName || "no test name"}`
          : "missing",
      });
    }
  }

  const { data: bucket, error: bucketError } = await supabase.storage.getBucket(
    "clinic-files",
  );
  checks.push({
    label: "clinic-files bucket exists and is private",
    ok: Boolean(bucketError) === false && bucket?.public === false,
    detail: bucketError
      ? bucketError.message
      : bucket?.public
        ? "public"
        : "private",
  });

  return checks;
}

async function main() {
  const mode = parseSeedArgs(process.argv.slice(2));

  loadEnvLocalIfPresent();

  let supabase: ReturnType<typeof createAdminClient>;
  try {
    supabase = createAdminClient();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[seed] Configuration error: ${message}`);
    console.error(
      "[seed] Ensure .env.local defines NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
    );
    process.exit(1);
  }

  if (mode.check) {
    const checks = await collectReadinessChecks(supabase);
    const summary = summarizeReadiness(checks);
    for (const line of summary.lines) {
      console.log(`[seed:check] ${line}`);
    }
    if (!summary.allPassed) {
      console.error(
        "[seed:check] Project is not ready. Run `npm run seed` against this project.",
      );
      process.exit(1);
    }
    console.log("[seed:check] Project is ready for the five-role demo.");
    return;
  }

  const explicitPassword = process.env.SEED_DEMO_PASSWORD?.trim();
  const demoPassword = explicitPassword || "ClinicPass123!";
  const existingUsers = await listAllAuthUsers(supabase);

  const accountIds = new Map<string, string>();
  const doctorIds: string[] = [];
  let adminId: string | null = null;

  for (const account of DEMO_ACCOUNTS) {
    const normalizedEmail = account.email.toLowerCase();
    let userId = existingUsers.get(normalizedEmail)?.id;

    if (!userId) {
      const { data, error } = await supabase.auth.admin.createUser({
        email: account.email,
        password: demoPassword,
        email_confirm: true,
        user_metadata: {
          full_name: account.fullName,
        },
      });

      if (error || !data.user) {
        throw new Error(
          `Failed to create user ${account.email}: ${error?.message ?? "unknown error"}`,
        );
      }

      userId = data.user.id;
      console.log(`[seed] Created auth user: ${account.email}`);
    } else {
      if (explicitPassword) {
        const { error: updateErr } = await supabase.auth.admin.updateUserById(
          userId,
          { password: explicitPassword },
        );
        if (updateErr) {
          throw new Error(
            `Failed to sync password for ${account.email}: ${updateErr.message}`,
          );
        }
      }
      console.log(`[seed] Reusing auth user: ${account.email}`);
    }

    const { error: profileError } = await supabase.from("profiles").upsert(
      {
        id: userId,
        email: account.email,
        full_name: account.fullName,
        role: account.role,
        status: "active",
        specialty: account.specialty,
      },
      { onConflict: "id" },
    );

    if (profileError) {
      throw new Error(
        `Failed to upsert profile for ${account.email}: ${profileError.message}`,
      );
    }

    accountIds.set(account.email, userId);
    if (account.role === "admin") {
      adminId = userId;
    }
    if (account.role === "doctor") {
      doctorIds.push(userId);
    }
  }

  if (!adminId) {
    throw new Error("Admin account ID was not resolved during seed.");
  }

  const nowIso = new Date().toISOString();
  const slotRows: ReturnType<typeof buildSampleSlotWindows> = [];

  for (const doctorId of doctorIds) {
    const { count, error: countError } = await supabase
      .from("slots")
      .select("id", { count: "exact", head: true })
      .eq("doctor_id", doctorId)
      .eq("status", "available")
      .gt("starts_at", nowIso);

    if (countError) {
      throw new Error(
        `Failed checking existing slots for doctor ${doctorId}: ${countError.message}`,
      );
    }

    if ((count ?? 0) < 3) {
      slotRows.push(...buildSampleSlotWindows(doctorId, adminId));
    }
  }

  if (slotRows.length > 0) {
    const { error: slotsError } = await supabase.from("slots").upsert(slotRows, {
      onConflict: "doctor_id,starts_at,ends_at",
      ignoreDuplicates: true,
    });

    if (slotsError) {
      throw new Error(`Failed to seed sample slots: ${slotsError.message}`);
    }
  }

  console.log(
    `[seed] Seeded ${accountIds.size} accounts across 5 roles (${doctorIds.length} doctors); inserted ${slotRows.length} sample slots.`,
  );

  if (!mode.demoVisit) {
    console.log("[seed] Demo visit skipped (--no-demo-visit).");
    return;
  }

  const demoPatientId = accountIds.get("patient@clinic.local");
  const demoDoctorId = accountIds.get("doctor1@clinic.local");
  if (!demoPatientId || !demoDoctorId) {
    throw new Error(
      "Demo patient or doctor account ID was not resolved; cannot seed the demo visit.",
    );
  }

  const outcome = await seedDemoVisit(supabase, {
    adminId,
    patientId: demoPatientId,
    doctorId: demoDoctorId,
  });

  if (outcome === "created") {
    console.log(
      "[seed] Demo visit created: 1 scheduled appointment, 1 pending pharmacy order, 1 ordered lab test.",
    );
  } else if (outcome === "completed") {
    console.log(
      "[seed] Demo visit already present; added its missing order rows.",
    );
  } else {
    console.log("[seed] Demo visit already present; left untouched.");
  }
}

const entryArg = typeof process !== "undefined" ? process.argv[1] : undefined;
const isEntryScript =
  typeof entryArg === "string" &&
  entryArg.length > 0 &&
  import.meta.url === pathToFileURL(path.resolve(entryArg)).href;

if (isEntryScript) {
  main().catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[seed] Failed: ${message}`);
    process.exit(1);
  });
}
