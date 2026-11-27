/**
 * Animated loading indicator: three ear-tag dots in a travelling bounce.
 * `fullscreen` centres it on the page and fades in after a short delay, so a fast
 * session check never flashes a loader at all.
 */
export function Loader({ fullscreen = false, label = 'Loading' }: { fullscreen?: boolean; label?: string }) {
  const dots = (
    <span role="status" aria-label={label} className={`loader ${fullscreen ? 'loader-lg' : ''}`}>
      <span />
      <span />
      <span />
    </span>
  );
  if (!fullscreen) return dots;
  return <div className="loader-screen">{dots}</div>;
}
