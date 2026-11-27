import { randomBytes, randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { InjectQueue } from '@nestjs/bullmq';
import { BadRequestException, Injectable, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import busboy from 'busboy';
import type { Queue } from 'bullmq';
import { eq, or } from 'drizzle-orm';
import type { Request } from 'express';
import { LIMITS, type UserDto } from '@corral/shared';
import { Db, InjectDb } from '../../database/database.module';
import { chatMembers, friendships, users } from '../../database/schema';
import { MAINTENANCE_JOBS, QUEUES, type DeleteFilesJob } from '../../jobs/jobs.constants';
import { rooms } from '../../realtime/realtime.types';
import { RealtimeService } from '../../realtime/realtime.service';
import { FileStorage } from '../../storage/file-storage';
import { sniffImage, type ImageKind } from '../attachments/file-type';
import { toUserDto } from './users.service';

const tooLarge = () => new PayloadTooLargeException(`Profile picture is larger than ${LIMITS.AVATAR_MAX_BYTES / 1024 / 1024} MB`);

/**
 * Profile pictures: stored through FileStorage under a server-generated key, served only
 * to signed-in users through `GET /users/:id/avatar`. Only real raster images are accepted
 * (sniffed from the bytes). Old files are deleted by the maintenance queue.
 */
@Injectable()
export class AvatarsService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly storage: FileStorage,
    private readonly realtime: RealtimeService,
    @InjectQueue(QUEUES.maintenance) private readonly maintenance: Queue<DeleteFilesJob>,
  ) {}

  async set(userId: string, req: Request): Promise<UserDto> {
    const { data, kind } = await readImage(req);
    const key = `avatars/${userId}/${randomUUID()}.${kind}`;
    await this.storage.put(key, data);
    return this.replace(userId, key, randomBytes(6).toString('base64url'));
  }

  remove(userId: string): Promise<UserDto> {
    return this.replace(userId, null, null);
  }

  async open(userId: string): Promise<{ stream: Readable; contentType: string }> {
    const [u] = await this.db.select({ key: users.avatarKey }).from(users).where(eq(users.id, userId));
    if (!u?.key) throw new NotFoundException('No profile picture');
    const stream = await this.storage.get(u.key).catch(() => {
      throw new NotFoundException('No profile picture');
    });
    return { stream, contentType: `image/${u.key.split('.').pop()}` };
  }

  /** Swaps the stored picture, queues the old file for deletion, then tells everyone who can see the user. */
  private async replace(userId: string, key: string | null, version: string | null): Promise<UserDto> {
    const old = await this.db.transaction(async (tx) => {
      const [prev] = await tx.select({ key: users.avatarKey }).from(users).where(eq(users.id, userId)).for('update');
      await tx.update(users).set({ avatarKey: key, avatarVersion: version }).where(eq(users.id, userId));
      return prev?.key ?? null;
    });
    if (old && old !== key) await this.maintenance.add(MAINTENANCE_JOBS.deleteFiles, { storageKeys: [old] });

    const [row] = await this.db.select().from(users).where(eq(users.id, userId));
    const dto = toUserDto(row);
    await this.announce(dto);
    return dto;
  }

  /** One emit to a list of rooms (own tabs, every chat the user is in, friends): never a loop over members. */
  private async announce(user: UserDto) {
    const [memberships, friends] = await Promise.all([
      this.db.select({ chatId: chatMembers.chatId }).from(chatMembers).where(eq(chatMembers.userId, user.id)),
      this.db
        .select({ a: friendships.userAId, b: friendships.userBId })
        .from(friendships)
        .where(or(eq(friendships.userAId, user.id), eq(friendships.userBId, user.id))),
    ]);
    const targets = [
      rooms.user(user.id),
      ...memberships.map((m) => rooms.chat(m.chatId)),
      ...friends.map((f) => rooms.user(f.a === user.id ? f.b : f.a)),
    ];
    this.realtime.server.to(targets).emit('user:updated', user);
  }
}

/** Reads the single `file` field (bounded by AVATAR_MAX_BYTES) and checks it is a raster image. */
function readImage(req: Request): Promise<{ data: Buffer; kind: ImageKind }> {
  if (!req.headers['content-type']?.startsWith('multipart/form-data')) throw new BadRequestException('Expected multipart/form-data');
  if (Number(req.headers['content-length'] ?? 0) > LIMITS.AVATAR_MAX_BYTES + 64 * 1024) throw tooLarge();
  return new Promise((resolve, reject) => {
    const bb = busboy({ headers: req.headers, limits: { files: 1, fields: 0, fileSize: LIMITS.AVATAR_MAX_BYTES } });
    let gotFile = false;
    const fail = (err: unknown) => {
      req.unpipe(bb);
      req.resume();
      reject(err);
    };
    bb.on('file', (_field, file) => {
      gotFile = true;
      const chunks: Buffer[] = [];
      file.on('data', (c: Buffer) => chunks.push(c));
      file.on('limit', () => fail(tooLarge()));
      file.on('end', () => {
        const data = Buffer.concat(chunks);
        const kind = sniffImage(data.subarray(0, 12));
        if (!kind) return fail(new BadRequestException('Profile picture must be a PNG, JPEG, GIF or WebP image'));
        resolve({ data, kind });
      });
    });
    bb.on('error', fail);
    bb.on('close', () => {
      if (!gotFile) reject(new BadRequestException('No file in the upload'));
    });
    req.pipe(bb);
  });
}
