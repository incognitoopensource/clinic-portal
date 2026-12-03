"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import {
  signInAction,
  signOutAction,
  signUpAction,
} from "@/lib/auth/actions";

interface AuthFormProps {
  mode: "login" | "signup";
  initialError?: string;
  hasStaleSession?: boolean;
}

function isNextRedirectError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const digest = (error as { digest?: unknown }).digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

export function AuthForm({
  mode,
  initialError,
  hasStaleSession = false,
}: AuthFormProps) {
  const [errorMessage, setErrorMessage] = useState<string | null>(
    initialError ?? null,
  );
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(
    null,
  );
  const [isPending, startTransition] = useTransition();

  const isSignup = mode === "signup";

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setErrorMessage(null);

    startTransition(async () => {
      try {
        if (isSignup) {
          const result = await signUpAction(formData);
          if (!result.ok) {
            setErrorMessage(result.error);
            return;
          }
          if (result.data.requiresEmailConfirmation) {
            setConfirmationEmail(result.data.email);
          }
          return;
        }

        const result = await signInAction(formData);
        if (result && !result.ok) {
          setErrorMessage(result.error);
        }
      } catch (error) {
        if (isNextRedirectError(error)) {
          throw error;
        }
        setErrorMessage(
          "Unable to complete your request right now. Please try again.",
        );
      }
    });
  }

  if (confirmationEmail) {
    return (
      <div className="w-full max-w-md rounded-[1.75rem] border border-navy/10 bg-white p-6 shadow-[0_26px_60px_-42px_rgba(18,69,110,0.55)] sm:p-8">
        <div className="inline-flex items-center rounded-full bg-mint px-3 py-1 text-xs font-semibold text-teal-deep ring-1 ring-teal/20">
          Verification Required
        </div>
        <h1 className="mt-4 font-display text-2xl font-semibold tracking-tight text-navy">
          Check your email
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          We created your patient account for{" "}
          <span className="font-medium text-navy">{confirmationEmail}</span>
          . Please confirm your email address using the link we sent, then sign
          in to access your patient portal.
        </p>
        <div className="mt-6 flex flex-col gap-3">
          <Link
            href="/login"
            className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-teal-deep px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-navy"
          >
            Continue to Sign In
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-11 w-full items-center justify-center rounded-full border border-navy/15 bg-white px-4 py-2.5 text-sm font-medium text-navy transition hover:bg-mint"
          >
            Back to Soul Care Clinic
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-md rounded-[1.75rem] border border-navy/10 bg-white p-6 shadow-[0_26px_60px_-42px_rgba(18,69,110,0.55)] sm:p-8">
      <div className="inline-flex items-center rounded-full bg-mint px-3 py-1 text-xs font-semibold text-teal-deep ring-1 ring-teal/20">
        {isSignup ? "Patient registration" : "Soul Care portal access"}
      </div>
      <h1 className="mt-4 font-display text-2xl font-semibold tracking-tight text-navy">
        {isSignup ? "Create your patient account" : "Sign in to your portal"}
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-soft">
        {isSignup
          ? "Register with your name, email, and password. New accounts are automatically registered as patient profiles."
          : "Sign in with your clinic credentials to open your Patient, Admin, Doctor, Pharmacy, or Lab portal."}
      </p>

      {errorMessage ? (
        <div
          role="alert"
          aria-live="polite"
          className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {errorMessage}
        </div>
      ) : null}

      {hasStaleSession ? (
        <form action={signOutAction} className="mt-3">
          <button
            type="submit"
            className="text-xs font-semibold text-ink-soft underline underline-offset-4 hover:text-navy"
          >
            Clear current inactive session
          </button>
        </form>
      ) : null}

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        {isSignup ? (
          <div>
            <label
              htmlFor="fullName"
              className="block text-sm font-medium text-navy"
            >
              Full name
            </label>
            <input
              id="fullName"
              name="fullName"
              type="text"
              required
              minLength={2}
              maxLength={120}
              autoComplete="name"
              placeholder="Rohan Sharma"
              disabled={isPending}
              className="mt-1.5 block w-full rounded-xl border border-navy/15 bg-white px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-soft/50 focus:border-teal focus:outline-none focus:ring-2 focus:ring-teal/20 disabled:bg-mint"
            />
          </div>
        ) : null}

        <div>
          <label
            htmlFor="email"
            className="block text-sm font-medium text-navy"
          >
            Email address
          </label>
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="email"
            placeholder="you@example.com"
            disabled={isPending}
            className="mt-1.5 block w-full rounded-xl border border-navy/15 bg-white px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-soft/50 focus:border-teal focus:outline-none focus:ring-2 focus:ring-teal/20 disabled:bg-mint"
          />
        </div>

        <div>
          <label
            htmlFor="password"
            className="block text-sm font-medium text-navy"
          >
            Password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            required
            minLength={isSignup ? 8 : 1}
            maxLength={128}
            autoComplete={isSignup ? "new-password" : "current-password"}
            placeholder={
              isSignup ? "At least 8 characters" : "Enter your password"
            }
            disabled={isPending}
            className="mt-1.5 block w-full rounded-xl border border-navy/15 bg-white px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-soft/50 focus:border-teal focus:outline-none focus:ring-2 focus:ring-teal/20 disabled:bg-mint"
          />
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="inline-flex w-full items-center justify-center rounded-full bg-teal-deep px-4 py-3 text-sm font-semibold text-white transition hover:bg-navy focus:outline-none focus:ring-2 focus:ring-teal focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending
            ? isSignup
              ? "Creating patient account..."
              : "Signing in..."
            : isSignup
              ? "Create patient account"
              : "Sign in"}
        </button>
      </form>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-navy/10 pt-5 text-sm text-ink-soft">
        {isSignup ? (
          <>
            <span>Already registered?</span>
            <Link
              href="/login"
              className="font-semibold text-teal-deep underline underline-offset-4 hover:text-navy"
            >
              Sign in
            </Link>
          </>
        ) : (
          <>
            <span>New patient?</span>
            <Link
              href="/signup"
              className="font-semibold text-teal-deep underline underline-offset-4 hover:text-navy"
            >
              Create patient account
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
