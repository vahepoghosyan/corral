/**
 * Corral logo: the "C" ear-tag mark (same drawing as public/favicon.svg) plus the wordmark.
 * Inline SVG so the wordmark uses the app's Barlow Condensed and follows the theme tokens.
 */
export function Logo({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 150 32" role="img" aria-label="Corral" className={`h-8 w-auto shrink-0 ${className}`}>
      <rect width="32" height="32" rx="7" fill="var(--rail-edge)" />
      <path
        d="M22.7 10.3A8.6 8.6 0 1 0 22.7 21.7"
        fill="none"
        stroke="var(--tag)"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <text
        x="42"
        y="24.5"
        fill="var(--tag)"
        fontFamily="var(--font-label)"
        fontWeight="700"
        fontSize="24"
        letterSpacing="1.5"
      >
        CORRAL
      </text>
    </svg>
  );
}
