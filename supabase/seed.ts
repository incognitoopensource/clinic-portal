import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "../src/lib/supabase/admin";
import type { UserRole } from "../src/lib/types/domain";

interface DemoAccount {
  email: string;
  fullName: string;
  role: UserRole;
  specialty: string | null;
}

const DEMO_ACCOUNTS: readonly DemoAccount[] = [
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

function loadEnvLocalIfPresent(): void {
  const envPath = path.resolve(process.cwd(), ".env.local");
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

    if (!(key in process.env)) {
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

function buildSampleSlotWindows(
  doctorId: string,
  createdBy: string,
): Array<{
  doctor_id: string;
  starts_at: string;
  ends_at: string;
  status: "available";
  notes: string;
  created_by: string;
}> {
  const now = new Date();
  const baseUtcDay = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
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

async function main() {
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

  const demoPassword = process.env.SEED_DEMO_PASSWORD || "ClinicPass123!";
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

  const slotRows = doctorIds.flatMap((doctorId) =>
    buildSampleSlotWindows(doctorId, adminId),
  );

  const { error: slotsError } = await supabase.from("slots").upsert(slotRows, {
    onConflict: "doctor_id,starts_at,ends_at",
    ignoreDuplicates: true,
  });

  if (slotsError) {
    throw new Error(`Failed to seed sample slots: ${slotsError.message}`);
  }

  console.log(
    `[seed] Seeded ${accountIds.size} accounts across 5 roles (${doctorIds.length} doctors) and ensured ${slotRows.length} sample slots.`,
  );
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[seed] Failed: ${message}`);
  process.exit(1);
});
