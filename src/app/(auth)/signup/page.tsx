import Link from "next/link";
import { redirect } from "next/navigation";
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
        mode="signup"
        initialError={
          authState.status === "inactive_or_missing"
            ? "Your current session belongs to an inactive or incomplete account. Clear the session or register a new patient account."
            : undefined
        }
        hasStaleSession={authState.status === "inactive_or_missing"}
      />
    </main>
  );
}
