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
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="inline-flex items-center rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
          Verification Required
        </div>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">
          Check your email
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          We created your patient account for{" "}
          <span className="font-medium text-slate-900">{confirmationEmail}</span>
          . Please confirm your email address using the link we sent, then sign
          in to access your patient portal.
        </p>
        <div className="mt-6 flex flex-col gap-3">
          <Link
            href="/login"
            className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800"
          >
            Continue to Sign In
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            Back to Clinic Home
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <div className="inline-flex items-center rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800 ring-1 ring-teal-200">
        {isSignup ? "Patient Registration" : "Clinic Portal Access"}
      </div>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">
        {isSignup ? "Create your patient account" : "Sign in to Clinic Portal"}
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-slate-600">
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
            className="text-xs font-semibold text-slate-700 underline underline-offset-4 hover:text-slate-900"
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
              className="block text-sm font-medium text-slate-800"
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
              className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:bg-slate-100"
            />
          </div>
        ) : null}

        <div>
          <label
            htmlFor="email"
            className="block text-sm font-medium text-slate-800"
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
            className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:bg-slate-100"
          />
        </div>

        <div>
          <label
            htmlFor="password"
            className="block text-sm font-medium text-slate-800"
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
            className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:bg-slate-100"
          />
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="inline-flex w-full items-center justify-center rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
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

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-5 text-sm text-slate-600">
        {isSignup ? (
          <>
            <span>Already registered?</span>
            <Link
              href="/login"
              className="font-semibold text-teal-700 underline underline-offset-4 hover:text-teal-800"
            >
              Sign in
            </Link>
          </>
        ) : (
          <>
            <span>New patient?</span>
            <Link
              href="/signup"
              className="font-semibold text-teal-700 underline underline-offset-4 hover:text-teal-800"
            >
              Create patient account
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
