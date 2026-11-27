export const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:8080';
export const MAILPIT_URL = process.env.E2E_MAILPIT_URL ?? 'http://localhost:8025';

/** Seeded by the migrate container (SEED_DEMO=true). */
export const DEMO_PASSWORD = 'password123';
export const demo = (name: 'alice' | 'bob' | 'carol' | 'dave') => ({ email: `${name}@example.com`, username: name, password: DEMO_PASSWORD });

/** Unique suffix for users created by a test run. */
export const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
