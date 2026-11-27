import { LIMITS } from '@corral/shared';
import { z } from 'zod';

/** (2.3.2) By username, or by id from a room's member list; optional text. */
export const friendRequestSchema = z
  .object({
    username: z.string().trim().min(1).max(LIMITS.USERNAME_MAX).optional(),
    userId: z.uuid().optional(),
    message: z.string().trim().max(LIMITS.FRIEND_REQUEST_MESSAGE_MAX).optional(),
  })
  .refine((v) => !!v.username !== !!v.userId, 'Give either username or userId');

export const userBanSchema = z.object({ userId: z.uuid() });
