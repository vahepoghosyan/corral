import { useAction } from '../../components/Modal';
import { Unread } from '../../components/Tag';
import { api } from '../../lib/http';
import { linkProps, navigate } from '../../lib/router';
import { useAppData } from '../shell/AppData';

/** (2.4.4) Private rooms are reachable only by invitation: pending invitations and my private rooms. */
export function PrivateRoomsPage() {
  const { chats, invitations, reloadChats, reloadInvitations } = useAppData();
  const { error, run } = useAction();
  const mine = chats?.filter((c) => c.type === 'room' && c.visibility === 'private') ?? [];

  return (
    <main className="h-full overflow-auto">
      <div className="max-w-4xl px-8 pt-7 pb-12 max-[900px]:px-4">
        <h1 className="mb-1">Private rooms</h1>
        <p className="mb-5 text-muted">Private rooms are not listed anywhere; you join them by invitation.</p>
        <h2 className="mt-6 mb-2">Invitations</h2>
        {error && <p role="alert" className="mb-2">{error}</p>}
        {invitations.length === 0 ? (
          <p className="text-muted">No pending invitations.</p>
        ) : (
          <ul aria-label="Invitations" className="divide-y divide-line border-y border-line">
            {invitations.map((inv) => (
              <li key={inv.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <span>
                  <b className="font-semibold">#{inv.room.name}</b>
                  {inv.room.description && <span className="text-muted"> · {inv.room.description}</span>}
                  <span className="block text-sm text-muted">invited by {inv.inviter?.username ?? 'someone'}</span>
                </span>
                <span className="ml-auto flex gap-1.5">
                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    onClick={() =>
                      void run(async () => {
                        const { chatId } = await api<{ chatId: string }>(`/invitations/${inv.id}/accept`, { method: 'POST' });
                        reloadInvitations();
                        await reloadChats();
                        navigate(`/?chat=${chatId}`);
                      })
                    }
                  >
                    Accept
                  </button>
                  <button type="button" className="btn-sm" onClick={() => void run(() => api(`/invitations/${inv.id}`, { method: 'DELETE' }).then(reloadInvitations))}>
                    Decline
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <h2 className="mt-8 mb-2">My private rooms</h2>
        {mine.length === 0 ? (
          <p className="text-muted">None.</p>
        ) : (
          <ul className="divide-y divide-line border-y border-line">
            {mine.map((c) => (
              <li key={c.id} className="flex min-h-[var(--spacing-row)] items-center gap-2 py-1.5">
                <a {...linkProps(`/?chat=${c.id}`)} title="Open room" className="font-semibold hover:underline">
                  #{c.title}
                </a>
                <Unread count={c.unreadCount} className="ml-auto" />
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
