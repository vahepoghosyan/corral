import { useCallback, useEffect, useState } from 'react';
import { LIMITS, type UserDto } from '@corral/shared';
import { Icon } from '../../components/Icon';
import { useAction, useConfirm } from '../../components/Modal';
import { Avatar } from '../../components/Avatar';
import { Unread } from '../../components/Tag';
import { api } from '../../lib/http';
import { useAppData } from '../shell/AppData';

const rows = 'divide-y divide-line border-y border-line';
const rowItem = 'flex flex-wrap items-center gap-3 py-2';

/** (2.3) Friends, friend requests and banned users. */
export function ContactsPage() {
  const { contacts, requests, presence, chats, reloadContacts, reloadChats, openDirect } = useAppData();
  const confirm = useConfirm();
  const { error, run } = useAction();
  const [bans, setBans] = useState<UserDto[]>([]);
  const loadBans = useCallback(() => {
    api<UserDto[]>('/contacts/bans').then(setBans, () => undefined);
  }, []);
  useEffect(loadBans, [loadBans]);

  const refresh = () => {
    reloadContacts();
    reloadChats();
    loadBans();
  };
  const unread = (userId: string) => chats?.find((c) => c.peer?.id === userId)?.unreadCount ?? 0;

  return (
    <main className="h-full overflow-auto">
      <div className="max-w-4xl px-8 pt-7 pb-12 max-[900px]:px-4">
        <h1 className="mb-5">Contacts</h1>
        <AddFriendForm onSent={reloadContacts} />
        {error && <p role="alert" className="mt-3">{error}</p>}

        {requests && requests.incoming.length > 0 && (
          <section aria-label="Friend requests">
            <h2 className="mt-8 mb-2">Friend requests</h2>
            <ul className={rows}>
              {requests.incoming.map((r) => (
                <li key={r.id} className={rowItem}>
                  <span>
                    <b className="font-semibold">{r.from.username}</b>
                    {r.message && <>: “{r.message}”</>}
                  </span>
                  <span className="ml-auto flex gap-1.5">
                    <button type="button" className="btn-primary btn-sm" onClick={() => void run(() => api(`/contacts/requests/${r.id}/accept`, { method: 'POST' }).then(refresh))}>
                      Accept
                    </button>
                    <button type="button" className="btn-sm" onClick={() => void run(() => api(`/contacts/requests/${r.id}`, { method: 'DELETE' }).then(refresh))}>
                      Decline
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <h2 className="mt-8 mb-2">Friends</h2>
        {contacts?.length === 0 && <p className="text-muted">No friends yet.</p>}
        <ul aria-label="Friends" className={contacts?.length ? rows : ''}>
          {contacts?.map((c) => (
            <li key={c.user.id} className={rowItem}>
              <Avatar user={c.user} status={presence.get(c.user.id) ?? c.presence} />
              <span className="font-medium"> {c.user.username} </span>
              <Unread count={unread(c.user.id)} />
              <span className="ml-auto flex gap-1.5">
                <button type="button" className="btn-sm" onClick={() => void run(() => openDirect(c.user.id))}>
                  Message
                </button>
                <button
                  type="button"
                  className="btn-sm btn-quiet"
                  onClick={() =>
                    void (async () => {
                      if (await confirm('Remove friend', `Remove ${c.user.username} from your friends?`, 'Remove'))
                        await run(() => api(`/contacts/${c.user.id}`, { method: 'DELETE' }).then(refresh));
                    })()
                  }
                >
                  Remove
                </button>
                <button
                  type="button"
                  className="btn-sm btn-danger"
                  onClick={() =>
                    void (async () => {
                      if (await confirm('Ban user', `Ban ${c.user.username}? They will not be able to contact you and your chat becomes read-only.`, 'Ban'))
                        await run(() => api('/contacts/bans', { method: 'POST', body: JSON.stringify({ userId: c.user.id }) }).then(refresh));
                    })()
                  }
                >
                  Ban
                </button>
              </span>
            </li>
          ))}
        </ul>

        {requests && requests.outgoing.length > 0 && (
          <>
            <h2 className="mt-8 mb-2">Sent requests</h2>
            <ul className={rows}>
              {requests.outgoing.map((r) => (
                <li key={r.id} className={rowItem}>
                  {r.to.username}
                  <span className="text-sm text-muted">waiting for confirmation</span>
                  <button type="button" className="btn-sm ml-auto" onClick={() => void run(() => api(`/contacts/requests/${r.id}`, { method: 'DELETE' }).then(refresh))}>
                    Cancel
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {bans.length > 0 && (
          <>
            <h2 className="mt-8 mb-2">Banned users</h2>
            <ul aria-label="Banned users" className={rows}>
              {bans.map((u) => (
                <li key={u.id} className={rowItem}>
                  <Icon name="gate" className="text-danger" />
                  {u.username}
                  <button type="button" className="btn-sm ml-auto" onClick={() => void run(() => api(`/contacts/bans/${u.id}`, { method: 'DELETE' }).then(refresh))}>
                    Unban
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </main>
  );
}

/** (2.3.2) By username, with an optional message. */
function AddFriendForm({ onSent }: { onSent: () => void }) {
  const [username, setUsername] = useState('');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const { error, pending, run } = useAction();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setStatus(null);
    const name = username.trim();
    void run(async () => {
      const res = await api<{ status: 'sent' | 'accepted' }>('/contacts/requests', {
        method: 'POST',
        body: JSON.stringify({ username: name, ...(message.trim() ? { message: message.trim() } : {}) }),
      });
      setStatus(res.status === 'accepted' ? `${name} had already asked you: you are now friends.` : `Friend request sent to ${name}.`);
      setUsername('');
      setMessage('');
      onSent();
    });
  };

  return (
    <form onSubmit={submit} aria-label="Add friend" className="rounded-md border border-line bg-surface p-4">
      <h2 className="mb-3">Add friend</h2>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] items-end gap-3 max-[700px]:grid-cols-1">
        <label className="grid gap-1.5">
          <span className="font-semibold">Username</span>
          <input required value={username} onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label className="grid gap-1.5">
          <span className="font-semibold">Message (optional)</span>
          <input maxLength={LIMITS.FRIEND_REQUEST_MESSAGE_MAX} value={message} onChange={(e) => setMessage(e.target.value)} />
        </label>
        <button type="submit" disabled={pending} className="min-h-9">
          Send request
        </button>
      </div>
      {error && <p role="alert" className="mt-2">{error}</p>}
      {status && !error && (
        <p role="status" className="mt-2 text-ok">
          {status}
        </p>
      )}
    </form>
  );
}
