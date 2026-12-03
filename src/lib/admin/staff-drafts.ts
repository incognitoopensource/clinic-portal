import type { Profile, ProfileStatus, UserRole } from "@/lib/types/domain";

export interface RowDraft {
  role: UserRole;
  status: ProfileStatus;
  specialty: string;
}

export function makeDraft(profile: Profile): RowDraft {
  return {
    role: profile.role,
    status: profile.status,
    specialty: profile.specialty ?? "",
  };
}

export function isDraftDirty(draft: RowDraft, profile: Profile): boolean {
  // Both sides are normalized identically so a stored value with padding
  // never reports the row as dirty against its own unchanged draft.
  const normalizedOriginalSpecialty =
    profile.role === "doctor" ? (profile.specialty ?? "").trim() : "";
  const normalizedDraftSpecialty =
    draft.role === "doctor" ? draft.specialty.trim() : "";
  return (
    draft.role !== profile.role ||
    draft.status !== profile.status ||
    normalizedDraftSpecialty !== normalizedOriginalSpecialty
  );
}

/**
 * Keeps an unsaved draft for a row the admin is still editing, and rebuilds
 * the draft from the refreshed profile for every clean or new row.
 */
export function mergeStaffDrafts(
  prevProfiles: readonly Profile[],
  prevDrafts: Readonly<Record<string, RowDraft>>,
  nextProfiles: readonly Profile[],
): Record<string, RowDraft> {
  const prevProfileById = new Map(prevProfiles.map((p) => [p.id, p]));
  const nextDrafts: Record<string, RowDraft> = {};

  for (const nextProfile of nextProfiles) {
    const prevProfile = prevProfileById.get(nextProfile.id);
    const prevDraft = prevDrafts[nextProfile.id];
    nextDrafts[nextProfile.id] =
      prevProfile && prevDraft && isDraftDirty(prevDraft, prevProfile)
        ? prevDraft
        : makeDraft(nextProfile);
  }

  return nextDrafts;
}
