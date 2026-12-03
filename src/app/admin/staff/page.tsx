import { StaffManager } from "@/components/admin/staff-manager";
import { requireRole } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { type Profile, profileSchema } from "@/lib/types/domain";

export const dynamic = "force-dynamic";

const PROFILE_SELECT_COLUMNS =
  "id, email, full_name, role, status, specialty, phone, created_at, updated_at";

// Bounded so the whole clinic directory is never serialized into the page.
// Every role is included on purpose: a patient row is the promotion target.
const PROFILE_FETCH_LIMIT = 500;
const PROFILES_LOAD_ERROR =
  "Unable to load clinic staff profiles right now.";
const ROWS_SKIPPED_ERROR =
  "Some clinic accounts could not be read and are not shown. Please refresh or contact support.";
const PROFILES_TRUNCATED_ERROR = `Showing the first ${PROFILE_FETCH_LIMIT} accounts. Search is limited to the loaded directory.`;

export default async function AdminStaffPage() {
  const adminProfile = await requireRole(["admin"]);

  const profiles: Profile[] = [];
  let loadError: string | null = null;
  let skippedRows = 0;

  try {
    const supabase = await createClient();
    const { data, error, count } = await supabase
      .from("profiles")
      .select(PROFILE_SELECT_COLUMNS, { count: "exact" })
      .order("full_name", { ascending: true })
      .limit(PROFILE_FETCH_LIMIT);

    if (error) {
      loadError = PROFILES_LOAD_ERROR;
    } else {
      for (const row of data ?? []) {
        const parsed = profileSchema.safeParse(row);
        if (parsed.success) {
          profiles.push(parsed.data);
        } else {
          skippedRows += 1;
        }
      }

      if (loadError === null && skippedRows > 0) {
        loadError = ROWS_SKIPPED_ERROR;
      } else if (loadError === null && (count ?? 0) > profiles.length) {
        loadError = PROFILES_TRUNCATED_ERROR;
      }
    }
  } catch {
    loadError = PROFILES_LOAD_ERROR;
  }

  return (
    <StaffManager
      initialProfiles={profiles}
      currentAdminId={adminProfile.id}
      loadError={loadError}
    />
  );
}
