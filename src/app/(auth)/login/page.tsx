import Link from "next/link";
import { redirect } from "next/navigation";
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
    <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col items-center justify-center px-4 py-12 sm:px-6">
      <div className="mb-6 flex w-full max-w-md items-center justify-between text-sm">
        <Link
          href="/"
          className="font-medium text-slate-600 transition hover:text-slate-900"
        >
          &larr; Small Clinic Portal
        </Link>
      </div>
      <AuthForm
        mode="login"
        initialError={
          isInactive
            ? "Your account is inactive or missing a clinic profile. Please contact clinic administration or sign in with an active account."
            : undefined
        }
        hasStaleSession={authState.status === "inactive_or_missing"}
      />
    </main>
  );
}
