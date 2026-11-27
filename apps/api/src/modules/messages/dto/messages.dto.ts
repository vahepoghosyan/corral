import { LIMITS } from '@corral/shared';
import { z } from 'zod';

const messageId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

/** (2.5.2) Text up to 3 KB of UTF-8. */
const text = z
  .string()
  .refine((s) => Buffer.byteLength(s, 'utf8') <= LIMITS.MESSAGE_MAX_BYTES, `Message is longer than ${LIMITS.MESSAGE_MAX_BYTES / 1024} KB`);
const body = text.refine((s) => s.trim().length > 0, 'Message is empty');

/** A message needs text, attachments, or both. */
export const sendMessageSchema = z
  .object({
    chatId: z.uuid(),
    clientId: z.string().min(1).max(64),
    body: text.default(''),
    replyToId: messageId.optional(),
    attachments: z
      .array(z.object({ id: z.uuid(), comment: z.string().max(LIMITS.ATTACHMENT_COMMENT_MAX).optional() }))
      .max(LIMITS.ATTACHMENTS_PER_MESSAGE, `At most ${LIMITS.ATTACHMENTS_PER_MESSAGE} attachments per message`)
      .default([]),
  })
  .refine((m) => m.body.trim().length > 0 || m.attachments.length > 0, 'Message is empty');

export const readSchema = z.object({
  chatId: z.uuid(),
  lastReadMessageId: messageId,
});

export const historyQuerySchema = z.object({
  before: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(LIMITS.HISTORY_PAGE_SIZE),
});

/** (2.5.4) */
export const editMessageSchema = z.object({ messageId: messageId, body: text });

/** (2.5.5) */
export const deleteMessageSchema = z.object({ messageId: messageId });
