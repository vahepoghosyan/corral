/** Test payloads: real image headers (the server sniffs content, not names). */
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

export const files = {
  png: () => PNG_1PX,
  /** A PNG header followed by padding to `bytes` (still sniffed as an image). */
  bigPng: (bytes: number) => Buffer.concat([PNG_1PX, Buffer.alloc(bytes - PNG_1PX.length, 1)]),
  text: (s = 'hello file') => Buffer.from(s, 'utf8'),
  svg: () => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
  bytes: (n: number) => Buffer.alloc(n, 7),
};
