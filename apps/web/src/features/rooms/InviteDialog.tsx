import { useEffect, useId, useState } from 'react';
import type { RoomDetailsDto, UserDto } from '@corral/shared';
import { Avatar } from '../../components/Avatar';
import { Modal, useAction } from '../../components/Modal';
import { api } from '../../lib/http';

/**
 * Username autocomplete: debounced `GET /users?q=`, minus the room's current members.
 * Returns [] for an empty query or when the typed name already matches exactly.
 */
function useUserSuggestions(query: string, excludeIds: ReadonlySet<string>) {
  const [suggestions, setSuggestions] = useState<UserDto[]>([]);
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      api<UserDto[]>(`/users?q=${encodeURIComponent(q)}`).then(
        (users) => {
          if (cancelled) return;
          const list = users.filter((u) => !excludeIds.has(u.id));
          const exact = list.length === 1 && list[0].username.toLowerCase() === q.toLowerCase();
          setSuggestions(exact ? [] : list);
        },
        () => undefined,
      );
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, excludeIds]);
  return suggestions;
}

/** (2.4.9) Invite to a private room by username. Also used as the Invitations tab of Manage Room. */
export function InviteForm({ room, memberIds = new Set<string>() }: { room: RoomDetailsDto; memberIds?: ReadonlySet<string> }) {
  const [username, setUsername] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [excluded] = useState(() => memberIds);
  const { error, pending, run } = useAction();
  const suggestions = useUserSuggestions(username, excluded);
  const listId = useId();
  const showList = open && suggestions.length > 0;

  const pick = (u: UserDto) => {
    setUsername(u.username);
    setOpen(false);
    setActive(-1);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = username.trim();
    void run(async () => {
      await api(`/rooms/${room.id}/invitations`, { method: 'POST', body: JSON.stringify({ username: name }) });
      setSentTo(name);
      setUsername('');
      setOpen(false);
    });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showList) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i + step + suggestions.length) % suggestions.length);
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      pick(suggestions[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation(); // close the list, not the dialog
      setOpen(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <label className="grid gap-1.5">
        <span className="font-semibold">Invite by username</span>
        <span className="flex items-start gap-2">
          <span className="w-full">
            <input
              required
              role="combobox"
              autoComplete="off"
              aria-autocomplete="list"
              aria-expanded={showList}
              aria-controls={listId}
              aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
              placeholder="Start typing a name"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setOpen(true);
                setActive(-1);
                setSentTo(null);
              }}
              onKeyDown={onKeyDown}
              onFocus={() => setOpen(true)}
              onBlur={() => setOpen(false)}
            />
            {showList && (
              <ul
                id={listId}
                role="listbox"
                aria-label="Matching users"
                // In flow, not absolutely positioned: the modal body clips overflow, so the list grows the dialog instead.
                className="mt-1 max-h-56 overflow-auto rounded border border-line-strong bg-field py-1"
              >
                {suggestions.map((u, i) => (
                  <li
                    key={u.id}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                    // mousedown, not click: runs before the input's blur closes the list
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pick(u);
                    }}
                    onMouseEnter={() => setActive(i)}
                    className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 aria-selected:bg-hover"
                  >
                    <Avatar user={u} size="sm" />
                    <span>{u.username}</span>
                  </li>
                ))}
              </ul>
            )}
          </span>
          <button type="submit" disabled={pending} className="whitespace-nowrap">
            Send invite
          </button>
        </span>
      </label>
      {error && <p role="alert" className="mt-2">{error}</p>}
      {sentTo && !error && (
        <p role="status" className="mt-2 text-ok">
          Invitation sent to {sentTo}.
        </p>
      )}
    </form>
  );
}

export function InviteDialog({ room, memberIds, onClose }: { room: RoomDetailsDto; memberIds?: ReadonlySet<string>; onClose: () => void }) {
  return (
    <Modal title={`Invite to #${room.name}`} onClose={onClose}>
      <InviteForm room={room} memberIds={memberIds} />
    </Modal>
  );
}
