/**
 * The Soul Care mark: a navy tile with the pulse line that runs through the
 * clinic's signage. Kept as SVG so it stays crisp in the nav, the auth cards,
 * and the installable-app icons.
 */
export function LogoMark({
  className = "h-9 w-9",
  tone = "navy",
}: {
  className?: string;
  tone?: "navy" | "light";
}) {
  const isLight = tone === "light";

  return (
    <svg
      viewBox="0 0 40 40"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <rect
        width="40"
        height="40"
        rx="11"
        fill={isLight ? "#ffffff" : "#12456e"}
      />
      <path
        d="M7 21.4h5.1l2.6-5.3 4.7 11.2 3.4-8.2 2.5 2.3H33"
        fill="none"
        stroke={isLight ? "#12456e" : "#9ad4d1"}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Wordmark({
  className = "",
  tone = "navy",
}: {
  className?: string;
  tone?: "navy" | "light";
}) {
  const isLight = tone === "light";

  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <LogoMark className="h-9 w-9 shrink-0" tone={isLight ? "light" : "navy"} />
      <span
        className={`font-display text-[1.05rem] font-semibold leading-none tracking-tight ${
          isLight ? "text-white" : "text-navy"
        }`}
      >
        Soul Care{" "}
        <span className={isLight ? "text-teal-soft" : "text-teal"}>Clinic</span>
      </span>
    </span>
  );
}

/**
 * The swoosh from the clinic's sign, flattened into a section divider. Used
 * once on the landing page so it reads as a brand device rather than trim.
 */
export function WaveDivider({ className = "" }: { className?: string }) {
  return (
    <div className={`pointer-events-none overflow-hidden ${className}`}>
      <svg
        viewBox="0 0 1440 96"
        preserveAspectRatio="none"
        className="block h-16 w-full sm:h-20"
        aria-hidden="true"
        focusable="false"
      >
        <path
          d="M0 70C188 22 372 14 556 30c184 16 340 44 524 34 120-6.6 228-26 360-48v80H0Z"
          fill="#dceeee"
        />
        <path
          d="M0 82c196-34 372-40 566-22 194 18 330 40 514 30 126-6.8 236-22 360-42v48H0Z"
          fill="#a8d3d1"
          fillOpacity="0.55"
        />
      </svg>
    </div>
  );
}
