import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS } from '../redis/redis.module';

/**
 * Fixed-window counter in Redis, so limits hold across all replicas.
 * Throws 429 when `key` was hit more than `max` times in `windowSec`.
 */
@Injectable()
export class RateLimiter {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async hit(key: string, max: number, windowSec: number): Promise<void> {
    if ((await this.record(key, windowSec)) > max) throw tooMany();
  }

  /** For limits that count only failures: check before the attempt, `record()` after a failed one. */
  async check(key: string, max: number): Promise<void> {
    if (Number(await this.redis.get(`ratelimit:${key}`)) >= max) throw tooMany();
  }

  async record(key: string, windowSec: number): Promise<number> {
    const k = `ratelimit:${key}`;
    const [[, count]] = (await this.redis.multi().incr(k).expire(k, windowSec, 'NX').exec()) as [[null, number]];
    return count;
  }
}

function tooMany() {
  return new HttpException('Too many attempts, try again later', HttpStatus.TOO_MANY_REQUESTS);
}
