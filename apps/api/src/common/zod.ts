import { BadRequestException, PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

function format(error: z.ZodError): string[] {
  return error.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message));
}

/** HTTP edge validation: `@Body(new ZodPipe(schema)) body: T`. */
export class ZodPipe<S extends z.ZodType> implements PipeTransform<unknown, z.infer<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.infer<S> {
    const result = this.schema.safeParse(value);
    if (!result.success) throw new BadRequestException(format(result.error));
    return result.data;
  }
}

/** Socket edge validation. Returns the parsed payload or a message for the ack. */
export function parsePayload<S extends z.ZodType>(
  schema: S,
  value: unknown,
): { ok: true; data: z.infer<S> } | { ok: false; error: string } {
  const result = schema.safeParse(value);
  return result.success ? { ok: true, data: result.data } : { ok: false, error: format(result.error).join('; ') };
}
