import Link from "next/link";
import { redirect } from "next/navigation";
import { Wordmark } from "@/components/brand";
import { AuthForm } from "@/components/auth-form";
import { getSessionAuthState } from "@/lib/auth/session";
import { ROLE_HOME_PATHS } from "@/lib/types/domain";

export const dynamic = "force-dynamic";

export default async function SignupPage() {
  const authState = await getSessionAuthState();
  if (authState.status === "active") {
    redirect(ROLE_HOME_PATHS[authState.profile.role]);
  }

  return (
    <main className="flex min-h-screen w-full flex-col items-center justify-center bg-mint px-4 py-12 sm:px-6">
      <Link
        href="/"
        aria-label="Soul Care Clinic home"
        className="mb-7 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-4 focus-visible:ring-offset-mint"
      >
        <Wordmark />
      </Link>
      <AuthForm
        mode="signup"
        initialError={
          authState.status === "inactive_or_missing"
            ? "Your current session belongs to an inactive or incomplete account. Clear the session or register a new patient account."
            : undefined
        }
        hasStaleSession={authState.status === "inactive_or_missing"}
      />
      <Link
        href="/"
        className="mt-6 text-sm font-medium text-ink-soft transition hover:text-navy"
      >
        &larr; Back to Soul Care Clinic
      </Link>
    </main>
  );
}
