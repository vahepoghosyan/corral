import { z } from 'zod';

export const userSearchQuerySchema = z.object({
  q: z.string().trim().max(100).default(''),
});
