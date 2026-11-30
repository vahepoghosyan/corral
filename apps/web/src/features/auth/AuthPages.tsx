import { useState } from 'react';
import { LIMITS, type ForgotPasswordRequest, type LoginRequest, type MeDto, type RegisterRequest, type ResetPasswordRequest } from '@corral/shared';
import { api } from '../../lib/http';
import { linkProps, navigate, useLocation } from '../../lib/router';
import { Logo } from '../../components/Logo';

/** Sign-in pages: the steel rail and one centred card. */
const authNavLink =
  'inline-flex h-[49px] items-center border-b-3 border-transparent px-3 -mb-[3px] max-[700px]:px-2 font-medium text-rail-muted no-underline hover:text-rail-text aria-[current=page]:border-tag aria-[current=page]:text-rail-text';

/** Signed-out pages: logo plus [Sign in] [Register] on the rail (Appendix B wireframe). */
function AuthLayout({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  const item = (to: string, label: string) => (
    <a {...linkProps(to)} aria-current={pathname === to ? 'page' : undefined} className={authNavLink}>
      {label}
    </a>
  );
  return (
    <div className="grid min-h-dvh grid-rows-[var(--spacing-rail)_1fr]">
      <header className="flex items-center border-b-3 border-rail-edge bg-rail pr-4 pl-5 max-[700px]:pr-2 max-[700px]:pl-3">
        <Logo className="h-7" />
        <nav aria-label="Account" className="ml-auto flex items-end gap-1 self-stretch">
          {item('/login', 'Sign in')}
          {item('/register', 'Register')}
        </nav>
      </header>
      <main className="mt-[8vh] w-[min(420px,92vw)] self-start justify-self-center rounded-md border border-line bg-surface px-7 pt-6 pb-7 [&_button[type=submit]]:w-full [&_button[type=submit]]:min-h-10 [&_h1]:mb-5">
        {children}
      </main>
    </div>
  );
}

/** Runs an async submit, tracking pending state and the error message. */
function useSubmit() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setPending(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  };
  return { pending, error, run };
}

export function LoginPage({ onSignedIn }: { onSignedIn: (me: MeDto) => void }) {
  const [form, setForm] = useState<LoginRequest>({ email: '', password: '', remember: true });
  const { pending, error, run } = useSubmit();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => onSignedIn(await api<MeDto>('/auth/login', { method: 'POST', body: JSON.stringify(form) })));
  };

  return (
    <AuthLayout>
      <h1>Sign in to Corral</h1>
      <form onSubmit={submit}>
        <p className="mb-3.5">
          <label className="grid gap-1.5 font-semibold">
            Email <input type="email" required autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </label>
        </p>
        <p className="mb-3.5">
          <label className="grid gap-1.5 font-semibold">
            Password{' '}
            <input type="password" required autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </label>
        </p>
        <p className="mb-3.5">
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" checked={form.remember} onChange={(e) => setForm({ ...form, remember: e.target.checked })} /> Keep me signed in
          </label>
        </p>
        {error && <p role="alert" className="mb-3">{error}</p>}
        <button type="submit" disabled={pending}>
          Sign in
        </button>
      </form>
      <p className="mt-5 flex flex-wrap gap-4">
        <a {...linkProps('/forgot-password')}>Forgot password?</a>
        <a {...linkProps('/register')}>Create an account</a>
      </p>
    </AuthLayout>
  );
}

export function RegisterPage({ onSignedIn }: { onSignedIn: (me: MeDto) => void }) {
  const [form, setForm] = useState<RegisterRequest & { confirm: string }>({ email: '', username: '', password: '', confirm: '' });
  const { pending, error, run } = useSubmit();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (form.password !== form.confirm) throw new Error('Passwords do not match');
      const { confirm: _, ...body } = form;
      onSignedIn(await api<MeDto>('/auth/register', { method: 'POST', body: JSON.stringify(body) }));
    });
  };

  return (
    <AuthLayout>
      <h1>Create an account</h1>
      <form onSubmit={submit}>
        <p className="mb-3.5">
          <label className="grid gap-1.5 font-semibold">
            Email <input type="email" required autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </label>
        </p>
        <p className="mb-3.5">
          <label className="grid gap-1.5 font-semibold">
            Username{' '}
            <input
              required
              autoComplete="username"
              minLength={LIMITS.USERNAME_MIN}
              maxLength={LIMITS.USERNAME_MAX}
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
            />
          </label>{' '}
          <small className="font-normal text-muted">Cannot be changed later.</small>
        </p>
        <p className="mb-3.5">
          <label className="grid gap-1.5 font-semibold">
            Password{' '}
            <input type="password" required autoComplete="new-password" minLength={LIMITS.PASSWORD_MIN} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </label>
        </p>
        <p className="mb-3.5">
          <label className="grid gap-1.5 font-semibold">
            Repeat password{' '}
            <input type="password" required autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
          </label>
        </p>
        {error && <p role="alert" className="mb-3">{error}</p>}
        <button type="submit" disabled={pending}>
          Register
        </button>
      </form>
      <p className="mt-5">
        Already registered? <a {...linkProps('/login')}>Sign in</a>
      </p>
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const [form, setForm] = useState<ForgotPasswordRequest>({ email: '' });
  const [sent, setSent] = useState(false);
  const { pending, error, run } = useSubmit();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api('/auth/password/forgot', { method: 'POST', body: JSON.stringify(form) });
      setSent(true);
    });
  };

  return (
    <AuthLayout>
      <h1>Reset your password</h1>
      {sent ? (
        <p>If an account exists for {form.email}, we sent a link to reset the password. It is valid for one hour.</p>
      ) : (
        <form onSubmit={submit}>
          <p className="mb-3.5">
            <label className="grid gap-1.5 font-semibold">
              Email <input type="email" required value={form.email} onChange={(e) => setForm({ email: e.target.value })} />
            </label>
          </p>
          {error && <p role="alert" className="mb-3">{error}</p>}
          <button type="submit" disabled={pending}>
            Send reset link
          </button>
        </form>
      )}
      <p className="mt-5">
        <a {...linkProps('/login')}>Back to sign in</a>
      </p>
    </AuthLayout>
  );
}

export function ResetPasswordPage({ token }: { token: string | null }) {
  const [form, setForm] = useState({ password: '', confirm: '' });
  const [done, setDone] = useState(false);
  const { pending, error, run } = useSubmit();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (form.password !== form.confirm) throw new Error('Passwords do not match');
      const body: ResetPasswordRequest = { token: token ?? '', password: form.password };
      await api('/auth/password/reset', { method: 'POST', body: JSON.stringify(body) });
      setDone(true);
    });
  };

  if (!token) {
    return (
      <AuthLayout>
        <p>This reset link is incomplete.</p>
        <a {...linkProps('/forgot-password')}>Request a new one</a>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout>
      <h1>Choose a new password</h1>
      {done ? (
        <p>
          Your password was changed and every session was signed out.{' '}
          <button type="button" onClick={() => navigate('/login', { replace: true })}>
            Sign in
          </button>
        </p>
      ) : (
        <form onSubmit={submit}>
          <p className="mb-3.5">
            <label className="grid gap-1.5 font-semibold">
              New password{' '}
              <input type="password" required autoComplete="new-password" minLength={LIMITS.PASSWORD_MIN} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </label>
          </p>
          <p className="mb-3.5">
            <label className="grid gap-1.5 font-semibold">
              Repeat password{' '}
              <input type="password" required autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
            </label>
          </p>
          {error && <p role="alert" className="mb-3">{error}</p>}
          <button type="submit" disabled={pending}>
            Set password
          </button>
        </form>
      )}
    </AuthLayout>
  );
}
