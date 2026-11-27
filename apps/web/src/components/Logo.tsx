/**
 * Corral wordmark, read "C(o)rral": a large round "C" holding a lowercase "o" in its bowl,
 * then "rral". The "o" is drawn as a ring exactly the x-height of "rral" and sits on the same
 * baseline; the C rises to the ascender line and dips below the baseline, like an initial.
 * Inline SVG so "rral" uses the app's Barlow Condensed and the colour follows the theme
 * tokens. The app icon (public/favicon.svg) is the same C and o on the steel tile.
 */
export function Logo({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 54 25" role="img" aria-label="Corral" className={`h-8 w-auto shrink-0 ${className}`}>
      <g fill="none" stroke="var(--tag)">
        <path d="M19.08 6.59A9.5 9.5 0 1 0 19.08 18.81" strokeWidth="3.6" strokeLinecap="round" />
        <circle cx="11.8" cy="12.7" r="4.7" strokeWidth="3.3" />
      </g>
      <text x="21.2" y="19" fill="var(--tag)" fontFamily="var(--font-label)" fontWeight="700" fontSize="24" letterSpacing="0.3">
        rral
      </text>
    </svg>
  );
}
