import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

/**
 * Clears the Redis rate-limit counters (registration, login, reset) through docker compose,
 * so a run that creates many users does not trip the (correct) 429s. Best effort.
 */
export function resetRateLimits() {
  if (process.env.E2E_RESET_RATE_LIMITS === 'false') return;
  try {
    execFileSync(
      'docker',
      ['compose', 'exec', '-T', 'redis', 'redis-cli', 'EVAL', "for _, k in ipairs(redis.call('KEYS', 'ratelimit:*')) do redis.call('DEL', k) end return 1", '0'],
      { cwd: resolve(__dirname, '../..'), stdio: 'ignore' },
    );
  } catch {
    console.warn('[e2e] could not reset rate limits through docker compose; continuing');
  }
}
