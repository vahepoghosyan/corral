/**
 * Corral wordmark, read "C(o)rral": a large round "C" holding a lowercase "o" in its bowl,
 * then "rral". The "o" is drawn as a ring exactly the x-height of "rral" and sits on the same
 * baseline; the C rises to the ascender line and dips below the baseline, like an initial.
 * Pure vector: "rral" is Barlow Condensed 700 at 24px (baseline y=19, letter-spacing 0.3)
 * converted to outlines, so the mark renders identically before or without the web font.
 * Colour follows the theme tokens. The app icon (public/favicon.svg) is the same C and o on
 * the steel tile; public/logo.svg is this mark on the tile.
 */
const RRAL =
  'M28.64 6.76Q28.83 6.88 28.78 7.12L28.33 9.93Q28.3 10.19 27.99 10.12Q27.73 10.02 27.34 10.02Q26.98 10.02 26.72 10.12Q26.17 10.22 25.83 10.78Q25.5 11.34 25.5 12.09V18.69Q25.5 18.81 25.41 18.89Q25.33 18.98 25.21 18.98H22.4Q22.28 18.98 22.2 18.89Q22.11 18.81 22.11 18.69V6.95Q22.11 6.83 22.2 6.75Q22.28 6.66 22.4 6.66H25.21Q25.33 6.66 25.41 6.75Q25.5 6.83 25.5 6.95V7.89Q25.5 7.98 25.53 8Q25.57 8.01 25.62 7.94Q26.26 6.52 27.63 6.52Q28.28 6.52 28.64 6.76ZM36.72 6.76Q36.91 6.88 36.86 7.12L36.4 9.93Q36.38 10.19 36.07 10.12Q35.8 10.02 35.42 10.02Q35.06 10.02 34.8 10.12Q34.24 10.22 33.91 10.78Q33.57 11.34 33.57 12.09V18.69Q33.57 18.81 33.49 18.89Q33.4 18.98 33.28 18.98H30.48Q30.36 18.98 30.27 18.89Q30.19 18.81 30.19 18.69V6.95Q30.19 6.83 30.27 6.75Q30.36 6.66 30.48 6.66H33.28Q33.4 6.66 33.49 6.75Q33.57 6.83 33.57 6.95V7.89Q33.57 7.98 33.61 8Q33.64 8.01 33.69 7.94Q34.34 6.52 35.71 6.52Q36.36 6.52 36.72 6.76ZM47.19 10.48V18.71Q47.19 18.83 47.11 18.92Q47.02 19 46.9 19H44.1Q43.98 19 43.89 18.92Q43.81 18.83 43.81 18.71V18.18Q43.81 18.11 43.76 18.09Q43.71 18.06 43.66 18.14Q42.87 19.14 41.22 19.19Q39.82 19.19 38.8 18.42Q37.78 17.66 37.78 15.5Q37.78 13.26 39.02 12.42Q40.26 11.58 42.58 11.58H43.69Q43.81 11.58 43.81 11.46V10.86Q43.81 10.22 43.46 9.8Q43.11 9.38 42.58 9.38Q42.18 9.38 41.9 9.63Q41.62 9.88 41.55 10.34Q41.53 10.62 41.24 10.62L38.36 10.6Q38.07 10.6 38.07 10.31Q38.19 8.56 39.44 7.52Q40.69 6.47 42.61 6.47Q44.65 6.47 45.92 7.58Q47.19 8.68 47.19 10.48ZM43.81 15.21V14.08Q43.81 13.96 43.69 13.96H42.7Q42.06 13.96 41.66 14.33Q41.26 14.7 41.26 15.35Q41.26 15.95 41.56 16.26Q41.86 16.58 42.37 16.58Q42.92 16.58 43.36 16.2Q43.81 15.83 43.81 15.21ZM49.05 18.71V2.49Q49.05 2.37 49.14 2.28Q49.22 2.2 49.34 2.2H52.15Q52.27 2.2 52.35 2.28Q52.44 2.37 52.44 2.49V18.71Q52.44 18.83 52.35 18.92Q52.27 19 52.15 19H49.34Q49.22 19 49.14 18.92Q49.05 18.83 49.05 18.71Z';

export function Logo({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 54 25" role="img" aria-label="Corral" className={`h-8 w-auto shrink-0 ${className}`}>
      <g fill="none" stroke="var(--tag)">
        <path d="M19.08 6.59A9.5 9.5 0 1 0 19.08 18.81" strokeWidth="3.6" strokeLinecap="round" />
        <circle cx="11.8" cy="12.7" r="4.7" strokeWidth="3.3" />
      </g>
      <path d={RRAL} fill="var(--tag)" />
    </svg>
  );
}
