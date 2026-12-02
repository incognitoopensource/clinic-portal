import { StaffManager } from "@/components/admin/staff-manager";
import { requireRole } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { type Profile, profileSchema } from "@/lib/types/domain";

export const dynamic = "force-dynamic";

const PROFILE_SELECT_COLUMNS =
  "id, email, full_name, role, status, specialty, phone, created_at, updated_at";

export default async function AdminStaffPage() {
  const adminProfile = await requireRole(["admin"]);

  const profiles: Profile[] = [];
  let loadError: string | null = null;

  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("profiles")
      .select(PROFILE_SELECT_COLUMNS)
      .order("full_name", { ascending: true });

    if (error) {
      loadError = "Unable to load clinic staff profiles right now.";
    } else {
      for (const row of data ?? []) {
        const parsed = profileSchema.safeParse(row);
        if (parsed.success) {
          profiles.push(parsed.data);
        }
      }
    }
  } catch {
    loadError = "Unable to load clinic staff profiles right now.";
  }

  return (
    <StaffManager
      initialProfiles={profiles}
      currentAdminId={adminProfile.id}
      loadError={loadError}
    />
  );
}
