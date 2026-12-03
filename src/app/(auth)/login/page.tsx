import Link from "next/link";
import { redirect } from "next/navigation";
import { Wordmark } from "@/components/brand";
import { AuthForm } from "@/components/auth-form";
import { getSessionAuthState } from "@/lib/auth/session";
import { ROLE_HOME_PATHS } from "@/lib/types/domain";

export const dynamic = "force-dynamic";

interface LoginPageProps {
  searchParams: Promise<{ error?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const authState = await getSessionAuthState();
  if (authState.status === "active") {
    redirect(ROLE_HOME_PATHS[authState.profile.role]);
  }

  const params = await searchParams;
  const isInactive =
    params.error === "inactive" || authState.status === "inactive_or_missing";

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
        mode="login"
        initialError={
          isInactive
            ? "Your account is inactive or missing a clinic profile. Please contact clinic administration or sign in with an active account."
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
