import { useEffect, useState } from 'react';
import type { RoomCatalogItemDto, UserDto } from '@corral/shared';
import { Avatar } from '../../components/Avatar';
import { useAction } from '../../components/Modal';
import { api } from '../../lib/http';
import { navigate } from '../../lib/router';
import { useAppData } from '../shell/AppData';

const row = 'flex min-h-[var(--spacing-row)] items-center gap-2.5';

/**
 * Sidebar search beyond what the user already has: public rooms they have not joined
 * (click joins and opens) and people who are not contacts yet (friend request, since
 * personal messages need friendship, 2.3). Own rooms and contacts are filtered in place.
 */
export function SearchResults({ query }: { query: string }) {
  const { chats, contacts, requests, reloadChats, reloadContacts } = useAppData();
  const [rooms, setRooms] = useState<RoomCatalogItemDto[] | null>(null);
  const [people, setPeople] = useState<UserDto[] | null>(null);
  const [sentTo, setSentTo] = useState<Set<string>>(new Set());
  const { error, run } = useAction();
  const q = query.trim();

  useEffect(() => {
    setRooms(null);
    setPeople(null);
    if (!q) return;
    let cancelled = false;
    const t = setTimeout(() => {
      const enc = encodeURIComponent(q);
      api<RoomCatalogItemDto[]>(`/rooms?q=${enc}`).then((r) => !cancelled && setRooms(r), () => !cancelled && setRooms([]));
      api<UserDto[]>(`/users?q=${enc}`).then((u) => !cancelled && setPeople(u), () => !cancelled && setPeople([]));
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  if (!q) return null;

  const joined = new Set(chats?.map((c) => c.id));
  const friends = new Set(contacts?.map((c) => c.user.id));
  const requested = new Set([...(requests?.outgoing.map((r) => r.to.id) ?? []), ...sentTo]);
  const newRooms = rooms?.filter((r) => !joined.has(r.id)) ?? [];
  const newPeople = people?.filter((u) => !friends.has(u.id)) ?? [];
  const loading = rooms === null || people === null;

  const join = (id: string) =>
    void run(async () => {
      await api(`/rooms/${id}/join`, { method: 'POST' });
      await reloadChats();
      navigate(`/?chat=${id}`);
    });

  const addFriend = (u: UserDto) =>
    void run(async () => {
      await api('/contacts/requests', { method: 'POST', body: JSON.stringify({ userId: u.id }) });
      setSentTo((s) => new Set(s).add(u.id));
      reloadContacts();
    });

  return (
    <section aria-label="Search results" className="border-b border-line px-4 py-3">
      <h3 className="label mb-2">Search results</h3>
      {error && <p role="alert" className="mb-1 text-sm">{error}</p>}
      {loading ? (
        <p className="text-sm text-muted">Searching…</p>
      ) : newRooms.length === 0 && newPeople.length === 0 ? (
        <p className="text-sm text-muted">No other rooms or people match “{q}”.</p>
      ) : (
        <>
          {newRooms.length > 0 && (
            <>
              <h4 className="mb-1 text-sm font-semibold text-muted">Rooms</h4>
              <ul aria-label="Rooms found" className="mb-2">
                {newRooms.map((r) => (
                  <li key={r.id} className={row}>
                    <a
                      href={`/?chat=${r.id}`}
                      title="Join and open room"
                      className="min-w-0 truncate font-medium no-underline hover:underline"
                      onClick={(e) => {
                        e.preventDefault();
                        join(r.id);
                      }}
                    >
                      #{r.name}
                    </a>
                    <span className="ml-auto text-sm whitespace-nowrap text-muted tabular-nums">
                      {r.memberCount} {r.memberCount === 1 ? 'member' : 'members'}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {newPeople.length > 0 && (
            <>
              <h4 className="mb-1 text-sm font-semibold text-muted">People</h4>
              <ul aria-label="People found">
                {newPeople.map((u) => (
                  <li key={u.id} className={row}>
                    <Avatar user={u} size="sm" />
                    <span className="min-w-0 truncate">{u.username}</span>
                    {requested.has(u.id) ? (
                      <span className="ml-auto text-sm text-muted">Requested</span>
                    ) : (
                      <button type="button" className="btn-sm ml-auto whitespace-nowrap" onClick={() => addFriend(u)}>
                        Add friend
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
