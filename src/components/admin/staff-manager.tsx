"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { updateStaffProfileAction } from "@/lib/admin/actions";
import {
  PROFILE_STATUSES,
  type Profile,
  type ProfileStatus,
  USER_ROLES,
  type UserRole,
} from "@/lib/types/domain";

interface StaffManagerProps {
  initialProfiles: Profile[];
  currentAdminId: string;
  loadError?: string | null;
}

interface RowDraft {
  role: UserRole;
  status: ProfileStatus;
  specialty: string;
}

const ROLE_LABELS: Record<UserRole, string> = {
  patient: "Patient",
  admin: "Admin",
  doctor: "Doctor",
  pharmacy: "Pharmacy",
  lab: "Lab",
};

const ROLE_BADGE_CLASSES: Record<UserRole, string> = {
  patient: "bg-teal-50 text-teal-800 ring-teal-200",
  admin: "bg-slate-100 text-slate-800 ring-slate-300",
  doctor: "bg-indigo-50 text-indigo-800 ring-indigo-200",
  pharmacy: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  lab: "bg-amber-50 text-amber-800 ring-amber-200",
};

function makeDraft(profile: Profile): RowDraft {
  return {
    role: profile.role,
    status: profile.status,
    specialty: profile.specialty ?? "",
  };
}

function isDraftDirty(draft: RowDraft, profile: Profile): boolean {
  const normalizedOriginalSpecialty =
    profile.role === "doctor" ? (profile.specialty ?? "") : "";
  const normalizedDraftSpecialty =
    draft.role === "doctor" ? draft.specialty.trim() : "";
  return (
    draft.role !== profile.role ||
    draft.status !== profile.status ||
    normalizedDraftSpecialty !== normalizedOriginalSpecialty
  );
}

export function StaffManager({
  initialProfiles,
  currentAdminId,
  loadError = null,
}: StaffManagerProps) {
  const router = useRouter();
  const [prevInitialProfiles, setPrevInitialProfiles] =
    useState<Profile[]>(initialProfiles);
  const [profiles, setProfiles] = useState<Profile[]>(initialProfiles);
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>(() => {
    const initial: Record<string, RowDraft> = {};
    for (const profile of initialProfiles) {
      initial[profile.id] = makeDraft(profile);
    }
    return initial;
  });

  if (initialProfiles !== prevInitialProfiles) {
    const prevProfileById = new Map(profiles.map((p) => [p.id, p]));
    setPrevInitialProfiles(initialProfiles);
    setProfiles(initialProfiles);
    setDrafts((prevDrafts) => {
      const nextDrafts: Record<string, RowDraft> = {};
      for (const nextProfile of initialProfiles) {
        const prevProfile = prevProfileById.get(nextProfile.id);
        const prevDraft = prevDrafts[nextProfile.id];
        if (
          prevProfile &&
          prevDraft &&
          isDraftDirty(prevDraft, prevProfile)
        ) {
          nextDrafts[nextProfile.id] = prevDraft;
        } else {
          nextDrafts[nextProfile.id] = makeDraft(nextProfile);
        }
      }
      return nextDrafts;
    });
  }

  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | UserRole>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | ProfileStatus>("all");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [savingIds, setSavingIds] = useState<Set<string>>(() => new Set());

  const roleCounts = useMemo(() => {
    const counts: Record<UserRole, number> = {
      patient: 0,
      admin: 0,
      doctor: 0,
      pharmacy: 0,
      lab: 0,
    };
    for (const profile of profiles) {
      counts[profile.role] += 1;
    }
    return counts;
  }, [profiles]);

  const filteredProfiles = useMemo(() => {
    const normalizedSearch = searchQuery.trim().toLowerCase();
    return profiles.filter((profile) => {
      if (roleFilter !== "all" && profile.role !== roleFilter) {
        return false;
      }
      if (statusFilter !== "all" && profile.status !== statusFilter) {
        return false;
      }
      if (!normalizedSearch) {
        return true;
      }
      return (
        profile.full_name.toLowerCase().includes(normalizedSearch) ||
        profile.email.toLowerCase().includes(normalizedSearch) ||
        (profile.specialty ?? "").toLowerCase().includes(normalizedSearch)
      );
    });
  }, [profiles, roleFilter, statusFilter, searchQuery]);

  function updateDraft(profile: Profile, patch: Partial<RowDraft>) {
    setDrafts((prev) => {
      const current = prev[profile.id] ?? makeDraft(profile);
      const next: RowDraft = { ...current, ...patch };
      if (patch.role && patch.role !== "doctor") {
        next.specialty = "";
      }
      return { ...prev, [profile.id]: next };
    });
  }

  async function handleSave(profile: Profile) {
    const draft = drafts[profile.id] ?? makeDraft(profile);
    setFeedback(null);
    setSavingIds((prev) => {
      const next = new Set(prev);
      next.add(profile.id);
      return next;
    });

    try {
      const result = await updateStaffProfileAction({
        profileId: profile.id,
        role: draft.role,
        status: draft.status,
        specialty: draft.role === "doctor" ? draft.specialty : null,
      });

      if (!result.ok) {
        setFeedback({ type: "error", message: result.error });
        return;
      }

      const updated = result.data;
      setProfiles((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      setDrafts((prev) => ({
        ...prev,
        [updated.id]: makeDraft(updated),
      }));
      setFeedback({
        type: "success",
        message: `Updated ${updated.full_name} to ${ROLE_LABELS[updated.role]} (${updated.status}).`,
      });
      router.refresh();
    } catch {
      setFeedback({
        type: "error",
        message: "Unable to save role changes right now. Please try again.",
      });
    } finally {
      setSavingIds((prev) => {
        const next = new Set(prev);
        next.delete(profile.id);
        return next;
      });
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
              AD-1 Staff Provisioning
            </p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
              Staff Role Management
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
              Promote registered users to Doctor, Pharmacy, Lab, or Admin roles
              and manage doctor specialties or account status. Changes take
              effect on the user&apos;s next portal navigation.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {USER_ROLES.map((role) => (
              <span
                key={role}
                className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${ROLE_BADGE_CLASSES[role]}`}
              >
                {ROLE_LABELS[role]}: {roleCounts[role]}
              </span>
            ))}
          </div>
        </div>

        <div className="mt-5 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3">
          <div>
            <label
              htmlFor="staff-search"
              className="block text-xs font-medium text-slate-700"
            >
              Search name, email, or specialty
            </label>
            <input
              id="staff-search"
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search clinic accounts..."
              className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            />
          </div>

          <div>
            <label
              htmlFor="staff-role-filter"
              className="block text-xs font-medium text-slate-700"
            >
              Filter by role
            </label>
            <select
              id="staff-role-filter"
              value={roleFilter}
              onChange={(event) =>
                setRoleFilter(event.target.value as "all" | UserRole)
              }
              className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            >
              <option value="all">All roles ({profiles.length})</option>
              {USER_ROLES.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]} ({roleCounts[role]})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="staff-status-filter"
              className="block text-xs font-medium text-slate-700"
            >
              Filter by status
            </label>
            <select
              id="staff-status-filter"
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as "all" | ProfileStatus)
              }
              className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            >
              <option value="all">All statuses</option>
              {PROFILE_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status === "active" ? "Active" : "Inactive"}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {loadError ? (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          {loadError}
        </div>
      ) : null}

      {feedback ? (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {feedback.message}
        </div>
      ) : null}

      <section aria-label="Clinic directory" className="space-y-3">
        {filteredProfiles.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
            <p className="text-sm font-medium text-slate-900">
              No matching clinic accounts found
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Adjust your search query or role/status filters to view accounts.
            </p>
          </div>
        ) : (
          filteredProfiles.map((profile) => {
            const draft = drafts[profile.id] ?? makeDraft(profile);
            const isSelf = profile.id === currentAdminId;
            const isRowSaving = savingIds.has(profile.id);
            const isDirty = isDraftDirty(draft, profile);

            return (
              <article
                key={profile.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
              >
                <div className="grid gap-4 lg:grid-cols-12 lg:items-end">
                  <div className="min-w-0 lg:col-span-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-base font-semibold text-slate-900">
                        {profile.full_name}
                      </h2>
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${ROLE_BADGE_CLASSES[profile.role]}`}
                      >
                        {ROLE_LABELS[profile.role]}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${
                          profile.status === "active"
                            ? "bg-emerald-50 text-emerald-800 ring-emerald-200"
                            : "bg-rose-50 text-rose-800 ring-rose-200"
                        }`}
                      >
                        {profile.status === "active" ? "Active" : "Inactive"}
                      </span>
                      {isSelf ? (
                        <span className="inline-flex items-center rounded-full bg-slate-900 px-2 py-0.5 text-xs font-semibold text-white">
                          You
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 break-all text-xs text-slate-600">
                      {profile.email}
                    </p>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3 lg:col-span-6">
                    <div>
                      <label
                        htmlFor={`role-${profile.id}`}
                        className="block text-xs font-medium text-slate-700"
                      >
                        Role
                      </label>
                      <select
                        id={`role-${profile.id}`}
                        value={draft.role}
                        disabled={isSelf || isRowSaving}
                        onChange={(event) =>
                          updateDraft(profile, {
                            role: event.target.value as UserRole,
                          })
                        }
                        className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:cursor-not-allowed disabled:bg-slate-100"
                      >
                        {USER_ROLES.map((role) => (
                          <option key={role} value={role}>
                            {ROLE_LABELS[role]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor={`specialty-${profile.id}`}
                        className="block text-xs font-medium text-slate-700"
                      >
                        Specialty
                      </label>
                      <input
                        id={`specialty-${profile.id}`}
                        type="text"
                        maxLength={120}
                        disabled={
                          isSelf || draft.role !== "doctor" || isRowSaving
                        }
                        value={draft.role === "doctor" ? draft.specialty : ""}
                        placeholder={
                          draft.role === "doctor"
                            ? "e.g. General Medicine"
                            : "Doctors only"
                        }
                        onChange={(event) =>
                          updateDraft(profile, {
                            specialty: event.target.value,
                          })
                        }
                        className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:cursor-not-allowed disabled:bg-slate-100"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`status-${profile.id}`}
                        className="block text-xs font-medium text-slate-700"
                      >
                        Account Status
                      </label>
                      <select
                        id={`status-${profile.id}`}
                        value={draft.status}
                        disabled={isSelf || isRowSaving}
                        onChange={(event) =>
                          updateDraft(profile, {
                            status: event.target.value as ProfileStatus,
                          })
                        }
                        className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:cursor-not-allowed disabled:bg-slate-100"
                      >
                        {PROFILE_STATUSES.map((status) => (
                          <option key={status} value={status}>
                            {status === "active" ? "Active" : "Inactive"}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-col items-stretch gap-1 lg:col-span-2 lg:items-end">
                    <button
                      type="button"
                      disabled={isSelf || !isDirty || isRowSaving}
                      onClick={() => handleSave(profile)}
                      className="inline-flex w-full items-center justify-center rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-teal-800 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:ring-offset-1 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 lg:w-auto"
                    >
                      {isRowSaving ? "Saving..." : "Save changes"}
                    </button>
                    {isSelf ? (
                      <span className="text-[11px] text-slate-500">
                        Self-lockout protected
                      </span>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}
