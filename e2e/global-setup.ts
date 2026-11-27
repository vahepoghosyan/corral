import { BASE_URL, MAILPIT_URL } from './support/env';
import { resetRateLimits } from './support/limits';

/** Fails fast with a useful message when the stack is not up, and resets auth rate limits. */
export default async function globalSetup() {
  const health = await fetch(`${BASE_URL}/api/health`).then((r) => r.json() as Promise<{ status: string }>, () => null);
  if (health?.status !== 'ok') {
    throw new Error(`Corral is not reachable at ${BASE_URL}. Start it first: docker compose up --build -d`);
  }
  if (!(await fetch(`${MAILPIT_URL}/api/v1/messages`).then((r) => r.ok, () => false))) {
    throw new Error(`Mailpit is not reachable at ${MAILPIT_URL} (password-reset tests read mail from it).`);
  }

  // Repeated runs register users and request resets from the same IP.
  resetRateLimits();
}
