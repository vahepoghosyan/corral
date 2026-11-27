import { useState } from 'react';
import type { ChatSummaryDto } from '@corral/shared';
import { Icon } from '../../components/Icon';
import { useAction } from '../../components/Modal';
import { Avatar } from '../../components/Avatar';
import { Unread } from '../../components/Tag';
import { api } from '../../lib/http';
import { linkProps, navigate } from '../../lib/router';
import { CreateRoomDialog } from '../rooms/CreateRoomDialog';
import { useAppData } from '../shell/AppData';
import { SearchResults } from './SearchResults';

const section = 'border-b border-line px-4 py-3';
const summary = 'label mb-2 flex items-center gap-2 before:size-0 before:border-y-[5px] before:border-l-[6px] before:border-y-transparent before:border-l-current before:transition-transform group-open:before:rotate-90';
const chip =
  'inline-flex h-7 items-center gap-1.5 rounded border border-line-strong bg-surface pr-1 pl-2.5 [&:not(:has(.unread))]:pr-2.5 has-[a[aria-current=page]]:border-rail has-[a[aria-current=page]]:bg-rail dark:has-[a[aria-current=page]]:border-tag dark:has-[a[aria-current=page]]:bg-tag';
const chipLink = 'font-medium no-underline aria-[current=page]:font-semibold aria-[current=page]:text-rail-text dark:aria-[current=page]:text-tag-ink';
const row = 'flex min-h-[var(--spacing-row)] items-center gap-2.5';

/**
 * (4.1.1) Rooms and contacts in the left column (as in the spec wireframe), with unread counters (2.7.1). Rooms sit in an
 * accordion; while a room is open they compact to chips so members get the space.
 */
export function Sidebar({ activeId }: { activeId: string | null }) {
  const { chats, contacts, invitations, presence, reloadChats, reloadInvitations, openDirect } = useAppData();
  const [filter, setFilter] = useState('');
  const [creating, setCreating] = useState(false);
  const { error, run } = useAction();
  const compact = !!activeId;

  const q = filter.trim().toLowerCase();
  const match = (s: string) => !q || s.toLowerCase().includes(q);
  const rooms = (chats ?? []).filter((c) => c.type === 'room' && match(c.title));
  const publicRooms = rooms.filter((c) => c.visibility === 'public');
  const privateRooms = rooms.filter((c) => c.visibility === 'private');
  const dialogs = new Map((chats ?? []).filter((c) => c.type === 'direct').map((c) => [c.peer?.id, c]));
  const friendIds = new Set(contacts?.map((c) => c.user.id));
  // Dialogs with people who are no longer friends stay reachable (read-only history).
  const pastDialogs = [...dialogs.values()].filter((c) => !c.peer || !friendIds.has(c.peer.id)).filter((c) => match(c.title));

  const roomList = (list: ChatSummaryDto[]) =>
    compact ? (
      <ul className="flex flex-wrap gap-1.5">
        {list.map((c) => (
          <li key={c.id} className={chip}>
            <a {...linkProps(`/?chat=${c.id}`)} aria-current={c.id === activeId ? 'page' : undefined} className={chipLink}>
              #{c.title}
            </a>
            <Unread count={c.unreadCount} />
          </li>
        ))}
      </ul>
    ) : (
      <ul>
        {list.map((c) => (
          <li key={c.id} className={row}>
            <a {...linkProps(`/?chat=${c.id}`)} aria-current={c.id === activeId ? 'page' : undefined} className="font-medium no-underline hover:underline">
              #{c.title}
            </a>
            <Unread count={c.unreadCount} className="ml-auto" />
          </li>
        ))}
      </ul>
    );

  return (
    <aside aria-label="Rooms and contacts">
      <div className={section}>
        <label className="relative block">
          <span className="sr-only">Search rooms and contacts</span>
          <Icon name="search" className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
          <input type="search" placeholder="Search rooms and people" aria-label="Search rooms and contacts" value={filter} onChange={(e) => setFilter(e.target.value)} className="pl-8" />
        </label>
      </div>
      <SearchResults query={filter} />

      {invitations.length > 0 && (
        <section aria-label="Invitations" className={section}>
          <h3 className="label mb-2">Invitations</h3>
          <ul>
            {invitations.map((inv) => (
              <li key={inv.id} className="grid gap-1.5 py-1.5">
                <span>
                  <b className="font-semibold">#{inv.room.name}</b> from {inv.inviter?.username ?? 'someone'}
                </span>
                <span className="flex gap-1.5">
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
        </section>
      )}

      <div className={section}>
        <details open className="group">
          <summary className={summary}>Public rooms</summary>
          {roomList(publicRooms)}
          {publicRooms.length === 0 && (
            <p className="text-sm text-muted">
              None yet. Browse the <a {...linkProps('/rooms')}>catalog</a>.
            </p>
          )}
        </details>
        <details open className="group mt-2">
          <summary className={summary}>Private rooms</summary>
          {roomList(privateRooms)}
          {privateRooms.length === 0 && <p className="text-sm text-muted">By invitation only.</p>}
        </details>
        <button type="button" className="btn-sm mt-2.5 inline-flex items-center gap-1.5" onClick={() => setCreating(true)}>
          <Icon name="plus" size={14} />
          Create room
        </button>
      </div>

      <div className={section}>
        <details open className="group">
          <summary className={summary}>Contacts</summary>
          {error && <p role="alert" className="mb-1 text-sm">{error}</p>}
          <ul aria-label="Contacts">
            {contacts
              ?.filter((c) => match(c.user.username))
              .map((c) => {
                const dialog = dialogs.get(c.user.id);
                const active = !!dialog && dialog.id === activeId;
                return (
                  <li key={c.user.id} className={row}>
                    <Avatar user={c.user} status={presence.get(c.user.id) ?? c.presence} size="sm" className="[--ring:var(--panel)]" />
                    <a
                      href={dialog ? `/?chat=${dialog.id}` : '#'}
                      aria-current={active ? 'page' : undefined}
                      className="font-medium no-underline hover:underline aria-[current=page]:font-bold"
                      onClick={(e) => {
                        e.preventDefault();
                        void run(() => (dialog ? Promise.resolve(navigate(`/?chat=${dialog.id}`)) : openDirect(c.user.id)));
                      }}
                    >
                      {c.user.username}
                    </a>
                    <Unread count={dialog?.unreadCount ?? 0} className="ml-auto" />
                  </li>
                );
              })}
          </ul>
          {contacts?.length === 0 && (
            <p className="text-sm text-muted">
              No contacts yet. <a {...linkProps('/contacts')}>Add a friend</a>
            </p>
          )}
        </details>
        {pastDialogs.length > 0 && (
          <details className="group mt-2">
            <summary className={summary}>Past dialogs</summary>
            <ul>
              {pastDialogs.map((c) => (
                <li key={c.id} className={row}>
                  <Icon name="gate" className="text-danger" />
                  <a {...linkProps(`/?chat=${c.id}`)} aria-current={c.id === activeId ? 'page' : undefined} className="no-underline hover:underline">
                    {c.title}
                  </a>
                  <Unread count={c.unreadCount} className="ml-auto" />
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      {creating && <CreateRoomDialog onClose={() => setCreating(false)} />}
    </aside>
  );
}
