import { useCallback, useEffect, useState } from 'react';
import { LIMITS, type ChangePasswordRequest, type MeDto, type SessionDto } from '@corral/shared';
import { Modal, useAction } from '../../components/Modal';
import { api } from '../../lib/http';
import { formatTime } from '../../lib/text';
import { describeUserAgent } from '../../lib/userAgent';
import { ProfilePicture } from './ProfilePicture';
import { Loader } from '../../components/Loader';

/** Active sessions (2.2.4) and password change (2.1.4). */
export function AccountPage({ me, onDeleted }: { me: MeDto; onDeleted: () => void }) {
  const [sessions, setSessions] = useState<SessionDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<SessionDto[]>('/sessions').then(setSessions, (e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  const revoke = async (id: string) => {
    await api(`/sessions/${id}`, { method: 'DELETE' }).catch((e: Error) => setError(e.message));
    load();
  };
  const revokeOthers = async () => {
    await api('/sessions', { method: 'DELETE' }).catch((e: Error) => setError(e.message));
    load();
  };

  return (
    <main className="h-full overflow-auto">
      <div className="max-w-4xl px-8 pt-7 pb-12 max-[900px]:px-4">
        <h1 className="mb-5">Account</h1>
        <ProfilePicture me={me} />

        <h2 className="mb-1">Active sessions</h2>
        <p className="mb-3 text-sm text-muted">Every browser signed in to your account. Signing one out ends only that session.</p>
        {error && <p role="alert" className="mb-2">{error}</p>}
        {!sessions ? (
          <Loader />
        ) : (
          <>
            <table>
              <thead>
                <tr>
                  <th>Browser</th>
                  <th>IP</th>
                  <th>Signed in</th>
                  <th>Last active</th>
                  <th>
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td className="max-w-[28ch] truncate" title={s.userAgent ?? undefined}>
                      {describeUserAgent(s.userAgent)}
                    </td>
                    <td className="tabular-nums">{s.ip ?? '—'}</td>
                    <td className="tabular-nums">{formatTime(s.createdAt)}</td>
                    <td className="tabular-nums">{formatTime(s.lastSeenAt)}</td>
                    <td className="text-right">
                      {s.current ? (
                        <span className="unread px-2">this browser</span>
                      ) : (
                        <button type="button" className="btn-sm" onClick={() => void revoke(s.id)}>
                          Sign out
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {sessions.length > 1 && (
              <button type="button" className="mt-3" onClick={() => void revokeOthers()}>
                Sign out all other sessions
              </button>
            )}
          </>
        )}

        <h2 className="mt-10 mb-3">Change password</h2>
        <ChangePasswordForm onChanged={load} />

        <h2 className="mt-10 mb-2 text-danger">Delete account</h2>
        <DeleteAccount onDeleted={onDeleted} />
      </div>
    </main>
  );
}

function ChangePasswordForm({ onChanged }: { onChanged: () => void }) {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.newPassword !== form.confirm) return setStatus({ ok: false, text: 'Passwords do not match' });
    setPending(true);
    try {
      const body: ChangePasswordRequest = { currentPassword: form.currentPassword, newPassword: form.newPassword };
      await api('/auth/password/change', { method: 'POST', body: JSON.stringify(body) });
      setForm({ currentPassword: '', newPassword: '', confirm: '' });
      setStatus({ ok: true, text: 'Password changed. Other sessions were signed out.' });
      onChanged();
    } catch (err) {
      setStatus({ ok: false, text: (err as Error).message });
    } finally {
      setPending(false);
    }
  };

  const field = 'mb-3.5 grid gap-1.5';
  return (
    <form onSubmit={(e) => void submit(e)} className="max-w-sm">
      <label className={field}>
        <span className="font-semibold">Current password</span>
        <input type="password" required autoComplete="current-password" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} />
      </label>
      <div className={field}>
        <label className="grid gap-1.5">
          <span className="font-semibold">New password</span>
          <input
            type="password"
            required
            autoComplete="new-password"
            minLength={LIMITS.PASSWORD_MIN}
            aria-describedby="new-password-hint"
            value={form.newPassword}
            onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
          />
        </label>
        <small id="new-password-hint" className="text-muted">
          At least {LIMITS.PASSWORD_MIN} characters. Your other sessions will be signed out.
        </small>
      </div>
      <label className={field}>
        <span className="font-semibold">Repeat new password</span>
        <input type="password" required autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
      </label>
      {status && (
        <p role={status.ok ? 'status' : 'alert'} className={`mb-2 ${status.ok ? 'text-ok' : ''}`}>
          {status.text}
        </p>
      )}
      <button type="submit" disabled={pending}>
        Change password
      </button>
    </form>
  );
}

/** (2.1.5) Removes the account, the rooms it owns (with their messages and files) and its memberships. */
function DeleteAccount({ onDeleted }: { onDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const { error, pending, run } = useAction();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api('/auth/account', { method: 'DELETE', body: JSON.stringify({ password }) });
      onDeleted();
    });
  };

  return (
    <>
      <p className="mb-3 max-w-[65ch] text-muted">
        Rooms you own are deleted with all their messages and files. Your messages in other rooms stay, shown as from a deleted user.
      </p>
      <button type="button" className="btn-danger" onClick={() => setOpen(true)}>
        Delete account…
      </button>
      {open && (
        <Modal title="Delete account" onClose={() => setOpen(false)}>
          <form onSubmit={submit}>
            <p className="mb-3.5">This cannot be undone. Enter your password to confirm.</p>
            <label className="mb-3.5 grid max-w-sm gap-1.5">
              <span className="font-semibold">Password</span>
              <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            {error && <p role="alert" className="mb-2">{error}</p>}
            <p className="flex gap-2">
              <button type="submit" disabled={pending} className="btn-danger">
                Delete my account
              </button>
              <button type="button" onClick={() => setOpen(false)}>
                Cancel
              </button>
            </p>
          </form>
        </Modal>
      )}
    </>
  );
}
