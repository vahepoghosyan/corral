const encoder = new TextEncoder();

/** UTF-8 size, matching the server's message limit check. */
export const utf8Bytes = (s: string) => encoder.encode(s).length;

export function formatTime(iso: string) {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString();
}
