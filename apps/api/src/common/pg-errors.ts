/** Name of the violated unique constraint/index if `err` is a Postgres unique violation, else null. */
export function uniqueViolation(err: unknown): string | null {
  const pg = (err as { cause?: { code?: string; constraint?: string } }).cause ?? (err as { code?: string; constraint?: string });
  return pg?.code === '23505' ? (pg.constraint ?? '') : null;
}
