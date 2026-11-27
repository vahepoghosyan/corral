import { randomUUID } from 'node:crypto';
import { Transform } from 'node:stream';
import { BadRequestException, Injectable, Logger, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import busboy from 'busboy';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Request } from 'express';
import type { Readable } from 'node:stream';
import { LIMITS, type AttachmentDto } from '@corral/shared';
import { Db, InjectDb } from '../../database/database.module';
import { attachments } from '../../database/schema';
import { FileStorage } from '../../storage/file-storage';
import { ChatPolicy } from '../chats/chat.policy';
import { cleanFileName, cleanMimeType, sniffImage, SNIFF_BYTES, type ImageKind } from './file-type';

export type AttachmentRow = typeof attachments.$inferSelect;
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const MB = 1024 * 1024;
const tooLarge = (image: boolean) =>
  new PayloadTooLargeException(image ? `Images are limited to ${LIMITS.IMAGE_MAX_BYTES / MB} MB` : `Files are limited to ${LIMITS.FILE_MAX_BYTES / MB} MB`);

export function toAttachmentDto(a: AttachmentRow): AttachmentDto {
  return {
    id: a.id,
    originalName: a.originalName,
    mimeType: a.mimeType,
    sizeBytes: a.sizeBytes,
    isImage: a.isImage,
    comment: a.comment,
    url: `/api/attachments/${a.id}`,
  };
}

/**
 * Attachments (2.6, 3.4). Uploads stream straight into FileStorage (no buffering, no temp
 * files), so limits are enforced while the bytes arrive. A file belongs to its chat, not to
 * its uploader: access follows current chat membership (2.6.4, 2.6.5).
 */
@Injectable()
export class AttachmentsService {
  private readonly logger = new Logger(AttachmentsService.name);

  constructor(
    @InjectDb() private readonly db: Db,
    private readonly storage: FileStorage,
    private readonly policy: ChatPolicy,
  ) {}

  /** Stores one uploaded file (multipart field `file`). It is linked to a message on send. */
  async upload(userId: string, chatId: string, req: Request): Promise<AttachmentDto> {
    if (!req.headers['content-type']?.startsWith('multipart/form-data')) throw new BadRequestException('Expected multipart/form-data');
    if (Number(req.headers['content-length'] ?? 0) > LIMITS.FILE_MAX_BYTES + 64 * 1024) throw tooLarge(false);

    const stored = await new Promise<{ key: string; name: string; mimeType: string; size: number; image: ImageKind | null }>((resolve, reject) => {
      const bb = busboy({ headers: req.headers, defParamCharset: 'utf8', limits: { files: 1, fields: 0, fileSize: LIMITS.FILE_MAX_BYTES } });
      let gotFile = false;
      const fail = (err: unknown) => {
        req.unpipe(bb);
        req.resume(); // drain the rest of the upload so the response can be sent
        reject(err);
      };
      bb.on('file', (_field, file, info) => {
        gotFile = true;
        this.store(chatId, file, info.filename, info.mimeType).then(resolve, fail);
      });
      bb.on('error', fail);
      bb.on('close', () => {
        if (!gotFile) reject(new BadRequestException('No file in the upload'));
      });
      req.pipe(bb);
    });

    const [row] = await this.db
      .insert(attachments)
      .values({
        chatId,
        uploaderId: userId,
        storageKey: stored.key,
        originalName: stored.name,
        mimeType: stored.image ? `image/${stored.image}` : stored.mimeType,
        sizeBytes: stored.size,
        isImage: !!stored.image,
      })
      .returning();
    return toAttachmentDto(row);
  }

  private async store(chatId: string, file: Readable, filename: string | undefined, mimeType: string) {
    const key = `${chatId}/${randomUUID()}`;
    let size = 0;
    let head = Buffer.alloc(0);
    let image: ImageKind | null | undefined;
    const meter = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        size += chunk.length;
        if (image === undefined) {
          head = Buffer.concat([head, chunk]).subarray(0, SNIFF_BYTES);
          if (head.length >= SNIFF_BYTES) image = sniffImage(head);
        }
        if (image && size > LIMITS.IMAGE_MAX_BYTES) return cb(tooLarge(true));
        cb(null, chunk);
      },
      flush(cb) {
        if (image === undefined) image = sniffImage(head);
        cb(image && size > LIMITS.IMAGE_MAX_BYTES ? tooLarge(true) : null);
      },
    });
    file.on('limit', () => meter.destroy(tooLarge(false)));
    file.on('error', (err) => meter.destroy(err));
    file.pipe(meter);

    try {
      await this.storage.put(key, meter);
    } catch (err) {
      await this.storage.delete(key).catch(() => undefined);
      file.resume();
      throw err;
    }
    if (size === 0) {
      await this.storage.delete(key);
      throw new BadRequestException('The file is empty');
    }
    return { key, name: cleanFileName(filename), mimeType: cleanMimeType(mimeType), size, image: image ?? null };
  }

  /**
   * (2.6.4) Download: only current members of the chat. A file not yet sent is visible to
   * its uploader only.
   */
  async open(userId: string, attachmentId: string): Promise<{ row: AttachmentRow; stream: Readable }> {
    const [row] = await this.db.select().from(attachments).where(eq(attachments.id, attachmentId));
    if (!row) throw new NotFoundException('File not found');
    await this.policy.assert(userId, row.chatId, 'read');
    if (row.messageId === null && row.uploaderId !== userId) throw new NotFoundException('File not found');
    const stream = await this.storage.get(row.storageKey).catch(() => {
      this.logger.error(`missing file for attachment ${row.id}`);
      throw new NotFoundException('File not found');
    });
    return { row, stream };
  }

  /**
   * Links the sender's own unsent uploads in this chat to the message (inside the send
   * transaction). Anything else (other chat, someone else's, already sent) is refused.
   */
  async linkToMessage(tx: Tx, userId: string, chatId: string, messageId: number, items: { id: string; comment?: string }[]) {
    if (items.length === 0) return;
    const ids = [...new Set(items.map((i) => i.id))];
    const rows = await tx
      .select({ id: attachments.id })
      .from(attachments)
      .where(and(inArray(attachments.id, ids), eq(attachments.chatId, chatId), eq(attachments.uploaderId, userId), isNull(attachments.messageId)));
    if (rows.length !== ids.length) throw new BadRequestException('Attachment not found or already sent');
    for (const item of items) {
      await tx
        .update(attachments)
        .set({ messageId, comment: item.comment?.trim() || null })
        .where(eq(attachments.id, item.id));
    }
  }
}
