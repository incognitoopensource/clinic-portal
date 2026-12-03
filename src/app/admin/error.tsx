"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[admin] route error", {
      message: error.message,
      digest: error.digest,
    });
  }, [error]);

  return (
    <div className="rounded-2xl border border-rose-200 bg-white p-6 shadow-sm">
      <h1 className="text-lg font-semibold text-slate-900">
        This admin view could not be loaded
      </h1>
      <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
        Something failed while reading clinic data. You can retry, or go back to
        the admin overview.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={reset}
          className="inline-flex items-center justify-center rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-teal-800"
        >
          Try again
        </button>
        <Link
          href="/admin"
          className="inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
        >
          Back to Admin Overview
        </Link>
      </div>
    </div>
  );
}
