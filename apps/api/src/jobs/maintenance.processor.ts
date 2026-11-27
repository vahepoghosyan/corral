import { Logger, OnModuleInit } from '@nestjs/common';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job, Queue } from 'bullmq';
import { and, isNotNull, isNull, lt, or } from 'drizzle-orm';
import { Db, InjectDb } from '../database/database.module';
import { attachments, passwordResetTokens, sessions } from '../database/schema';
import { FileStorage } from '../storage/file-storage';
import { DeleteFilesJob, MAINTENANCE_JOBS, QUEUES } from './jobs.constants';

const ORPHAN_UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;

@Processor(QUEUES.maintenance)
export class MaintenanceProcessor extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(MaintenanceProcessor.name);

  constructor(
    private readonly storage: FileStorage,
    @InjectDb() private readonly db: Db,
    @InjectQueue(QUEUES.maintenance) private readonly queue: Queue,
  ) {
    super();
  }

  /** Idempotent: every replica upserts the same scheduler, BullMQ keeps one. */
  async onModuleInit() {
    await this.queue.upsertJobScheduler(MAINTENANCE_JOBS.purgeExpired, { every: 60 * 60 * 1000 }, { name: MAINTENANCE_JOBS.purgeExpired });
  }

  async process(job: Job): Promise<void> {
    switch (job.name) {
      case MAINTENANCE_JOBS.deleteFiles: {
        const { storageKeys } = job.data as DeleteFilesJob;
        await Promise.all(storageKeys.map((key) => this.storage.delete(key)));
        this.logger.log(`deleted ${storageKeys.length} file(s)`);
        return;
      }
      case MAINTENANCE_JOBS.purgeExpired: {
        const now = new Date();
        const s = await this.db.delete(sessions).where(lt(sessions.expiresAt, now)).returning({ id: sessions.id });
        const t = await this.db
          .delete(passwordResetTokens)
          .where(or(lt(passwordResetTokens.expiresAt, now), isNotNull(passwordResetTokens.usedAt)))
          .returning({ id: passwordResetTokens.id });
        // Uploads never sent with a message (closed tab, cancelled) after a day.
        const orphans = await this.db
          .delete(attachments)
          .where(and(isNull(attachments.messageId), lt(attachments.createdAt, new Date(now.getTime() - ORPHAN_UPLOAD_TTL_MS))))
          .returning({ key: attachments.storageKey });
        await Promise.all(orphans.map((o) => this.storage.delete(o.key)));
        if (s.length || t.length || orphans.length) {
          this.logger.log(`purged ${s.length} session(s), ${t.length} reset token(s), ${orphans.length} unsent upload(s)`);
        }
        return;
      }
      default:
        this.logger.warn(`unknown job ${job.name}`);
    }
  }
}
