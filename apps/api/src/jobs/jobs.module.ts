import { Global, Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { AppConfig } from '../config/app-config';
import { redisOptionsFromUrl } from '../redis/redis.module';
import { QUEUES } from './jobs.constants';
import { MailProcessor } from './mail.processor';
import { MaintenanceProcessor } from './maintenance.processor';

/**
 * Every replica runs workers, so job processing scales with `--scale app=N`.
 * Inject a queue with `@InjectQueue(QUEUES.maintenance) queue: Queue`.
 */
@Global()
@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        connection: { ...redisOptionsFromUrl(config.get('REDIS_URL')), maxRetriesPerRequest: null },
        defaultJobOptions: { attempts: 5, backoff: { type: 'exponential', delay: 1000 }, removeOnComplete: 1000, removeOnFail: 5000 },
      }),
    }),
    BullModule.registerQueue({ name: QUEUES.maintenance }, { name: QUEUES.mail }),
  ],
  providers: [MaintenanceProcessor, MailProcessor],
  exports: [BullModule],
})
export class JobsModule {}
