import { z } from 'zod';

export const activitySchema = z.enum(['active', 'idle']);
