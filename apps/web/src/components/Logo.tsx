/**
 * Corral wordmark, read "C(o)rral": a round "C" drawn as a half-circle wraps the left half of
 * a round "o", like a bun, then "rral". The "o" is a ring exactly the height of "rral" (incl.
 * overshoot) with the same stroke weight as its stems, on the same baseline; the C is centred
 * on it and rises above / dips below the lowercase letters like an initial. The C–o gap
 * equals the font's own o–r gap, so the spacing reads even.
 * "rral" is Barlow Condensed 700 at 24px (baseline y=19, letter-spacing 0.3) converted to
 * outlines, so the whole mark is vector and doesn't depend on the web font loading.
 * Colour follows the theme tokens. public/logo.svg is this mark on the steel tile.
 */
const C = 'M12.49 2.74A10.09 10.09 0 0 0 12.49 22.92';
const O = 'M7.82 12.83a4.67 4.67 0 1 0 9.34 0a4.67 4.67 0 1 0 -9.34 0';
const RRAL =
  'M27.31 6.76Q27.5 6.88 27.46 7.12L27 9.93Q26.98 10.19 26.66 10.12Q26.4 10.02 26.02 10.02Q25.66 10.02 25.39 10.12Q24.84 10.22 24.5 10.78Q24.17 11.34 24.17 12.09V18.69Q24.17 18.81 24.08 18.89Q24 18.98 23.88 18.98H21.07Q20.95 18.98 20.87 18.89Q20.78 18.81 20.78 18.69V6.95Q20.78 6.83 20.87 6.75Q20.95 6.66 21.07 6.66H23.88Q24 6.66 24.08 6.75Q24.17 6.83 24.17 6.95V7.89Q24.17 7.98 24.2 8Q24.24 8.01 24.29 7.94Q24.94 6.52 26.3 6.52Q26.95 6.52 27.31 6.76ZM35.39 6.76Q35.58 6.88 35.53 7.12L35.08 9.93Q35.05 10.19 34.74 10.12Q34.48 10.02 34.09 10.02Q33.73 10.02 33.47 10.12Q32.92 10.22 32.58 10.78Q32.24 11.34 32.24 12.09V18.69Q32.24 18.81 32.16 18.89Q32.08 18.98 31.96 18.98H29.15Q29.03 18.98 28.94 18.89Q28.86 18.81 28.86 18.69V6.95Q28.86 6.83 28.94 6.75Q29.03 6.66 29.15 6.66H31.96Q32.08 6.66 32.16 6.75Q32.24 6.83 32.24 6.95V7.89Q32.24 7.98 32.28 8Q32.32 8.01 32.36 7.94Q33.01 6.52 34.38 6.52Q35.03 6.52 35.39 6.76ZM45.86 10.48V18.71Q45.86 18.83 45.78 18.92Q45.7 19 45.58 19H42.77Q42.65 19 42.56 18.92Q42.48 18.83 42.48 18.71V18.18Q42.48 18.11 42.43 18.09Q42.38 18.06 42.34 18.14Q41.54 19.14 39.89 19.19Q38.5 19.19 37.48 18.42Q36.46 17.66 36.46 15.5Q36.46 13.26 37.69 12.42Q38.93 11.58 41.26 11.58H42.36Q42.48 11.58 42.48 11.46V10.86Q42.48 10.22 42.13 9.8Q41.78 9.38 41.26 9.38Q40.85 9.38 40.57 9.63Q40.3 9.88 40.22 10.34Q40.2 10.62 39.91 10.62L37.03 10.6Q36.74 10.6 36.74 10.31Q36.86 8.56 38.11 7.52Q39.36 6.47 41.28 6.47Q43.32 6.47 44.59 7.58Q45.86 8.68 45.86 10.48ZM42.48 15.21V14.08Q42.48 13.96 42.36 13.96H41.38Q40.73 13.96 40.33 14.33Q39.94 14.7 39.94 15.35Q39.94 15.95 40.24 16.26Q40.54 16.58 41.04 16.58Q41.59 16.58 42.04 16.2Q42.48 15.83 42.48 15.21ZM47.72 18.71V2.49Q47.72 2.37 47.81 2.28Q47.89 2.2 48.01 2.2H50.82Q50.94 2.2 51.02 2.28Q51.11 2.37 51.11 2.49V18.71Q51.11 18.83 51.02 18.92Q50.94 19 50.82 19H48.01Q47.89 19 47.81 18.92Q47.72 18.83 47.72 18.71Z';

export function Logo({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 51.9 25" role="img" aria-label="Corral" className={`h-8 w-auto shrink-0 ${className}`}>
      <g fill="none" stroke="var(--tag)">
        <path d={C} strokeWidth="3.6" strokeLinecap="round" />
        <path d={O} strokeWidth="3.38" />
      </g>
      <path d={RRAL} fill="var(--tag)" />
    </svg>
  );
}
