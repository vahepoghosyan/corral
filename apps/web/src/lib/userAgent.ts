/**
 * A readable "Browser 123 on OS" from a User-Agent header (sessions screen, 2.2.4).
 * Every browser's UA starts with "Mozilla/5.0", so the raw string is useless at a glance.
 * Order matters: Edge and Opera also say "Chrome", Chrome also says "Safari".
 */
const BROWSERS: [name: string, re: RegExp][] = [
  ['Edge', /Edg(?:e|A|iOS)?\/(\d+)/],
  ['Opera', /(?:OPR|Opera)\/(\d+)/],
  ['Samsung Internet', /SamsungBrowser\/(\d+)/],
  ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/],
  ['Chrome', /(?:Chrome|CriOS)\/(\d+)/],
  ['Safari', /Version\/(\d+)(?:\.\d+)*.*Safari\//],
];

const SYSTEMS: [name: string, re: RegExp][] = [
  ['Android', /Android/],
  ['iOS', /iPhone|iPad|iPod/],
  ['Windows', /Windows/],
  ['ChromeOS', /CrOS/],
  ['macOS', /Mac OS X|Macintosh/],
  ['Linux', /Linux/],
];

export function describeUserAgent(ua: string | null): string {
  if (!ua) return 'Unknown browser';
  const browser = BROWSERS.find(([, re]) => re.test(ua));
  const os = SYSTEMS.find(([, re]) => re.test(ua))?.[0];
  if (!browser) return os ? `Unknown browser on ${os}` : ua.slice(0, 40);
  const version = ua.match(browser[1])?.[1];
  return `${browser[0]}${version ? ` ${version}` : ''}${os ? ` on ${os}` : ''}`;
}
