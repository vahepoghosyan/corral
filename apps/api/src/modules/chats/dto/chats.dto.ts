import { LIMITS, ROOM_NAME_PATTERN } from '@corral/shared';
import { z } from 'zod';

export const uuidParam = z.uuid();

export const catalogQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
});

export const chatIdPayload = z.object({ chatId: z.uuid() });

const roomName = z
  .string()
  .trim()
  .min(LIMITS.ROOM_NAME_MIN, `Room name must be at least ${LIMITS.ROOM_NAME_MIN} characters`)
  .max(LIMITS.ROOM_NAME_MAX)
  .regex(ROOM_NAME_PATTERN, 'Room name may contain letters, digits, ".", "_" and "-"');
const description = z.string().trim().max(LIMITS.ROOM_DESCRIPTION_MAX);
const visibility = z.enum(['public', 'private']);

/** (2.4.1, 2.4.2) */
export const createRoomSchema = z.object({
  name: roomName,
  description: description.default(''),
  visibility,
});

export const updateRoomSchema = z
  .object({ name: roomName, description, visibility })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

/** (2.4.9) */
export const inviteSchema = z.object({ username: z.string().trim().min(1).max(LIMITS.USERNAME_MAX) });

export const banSchema = z.object({ userId: z.uuid() });
