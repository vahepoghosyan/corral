import { LIMITS, USERNAME_PATTERN } from '@corral/shared';
import { z } from 'zod';

const email = z.string().trim().toLowerCase().pipe(z.email('Invalid email').max(254));
const password = z.string().min(LIMITS.PASSWORD_MIN, `Password must be at least ${LIMITS.PASSWORD_MIN} characters`).max(LIMITS.PASSWORD_MAX);

/** (2.1.1, 2.1.2) Email and username are unique; username cannot be changed later. */
export const registerSchema = z.object({
  email,
  username: z
    .string()
    .trim()
    .min(LIMITS.USERNAME_MIN, `Username must be at least ${LIMITS.USERNAME_MIN} characters`)
    .max(LIMITS.USERNAME_MAX)
    .regex(USERNAME_PATTERN, 'Username may contain letters, digits, ".", "_" and "-"'),
  password,
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(LIMITS.PASSWORD_MAX),
  remember: z.boolean().default(false),
});

export const forgotPasswordSchema = z.object({ email });

export const resetPasswordSchema = z.object({
  token: z.string().min(10).max(200),
  password,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(LIMITS.PASSWORD_MAX),
  newPassword: password,
});

/** (2.1.5) Deleting the account asks for the password again. */
export const deleteAccountSchema = z.object({ password: z.string().min(1).max(LIMITS.PASSWORD_MAX) });
