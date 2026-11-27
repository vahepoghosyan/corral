import { Controller, Get, Inject } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import Redis from 'ioredis';
import type { HealthDto } from '@corral/shared';
import { Public } from '../common/auth-context';
import { AppConfig } from '../config/app-config';
import { Db, InjectDb } from '../database/database.module';
import { REDIS } from '../redis/redis.module';

@Public()
@Controller('health')
export class HealthController {
  constructor(
    @InjectDb() private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly config: AppConfig,
  ) {}

  @Get()
  async check(): Promise<HealthDto> {
    const [database, redis] = await Promise.all([
      this.db.execute(sql`select 1`).then(
        () => true,
        () => false,
      ),
      this.redis.ping().then(
        (r) => r === 'PONG',
        () => false,
      ),
    ]);
    return {
      status: database && redis ? 'ok' : 'degraded',
      instanceId: this.config.get('INSTANCE_ID'),
      checks: { database, redis },
      time: new Date().toISOString(),
    };
  }
}
