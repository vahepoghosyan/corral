import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { RoomDetailsDto, UserDto } from '@corral/shared';
import { Avatar } from '../../components/Avatar';
import { Modal, useAction } from '../../components/Modal';
import { api } from '../../lib/http';

/**
 * Username autocomplete: debounced `GET /users?q=`, minus the room's current members.
 * Returns [] for an empty query; a fully typed name stays listed (it confirms the user exists).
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
          setSuggestions(users.filter((u) => !excludeIds.has(u.id)));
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

/**
 * Places a floating list under `anchor` with fixed positioning, so it overlays the dialog
 * instead of being clipped by (or resizing) the dialog's scrolling body. Follows scroll/resize.
 */
function useFloatingBelow(anchor: React.RefObject<HTMLElement | null>, open: boolean) {
  const [style, setStyle] = useState<React.CSSProperties>({ position: 'fixed', visibility: 'hidden' });
  useLayoutEffect(() => {
    if (!open) {
      setStyle({ position: 'fixed', visibility: 'hidden' });
      return;
    }
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      if (!r) return;
      const below = window.innerHeight - r.bottom - 12;
      setStyle({ position: 'fixed', top: r.bottom + 4, left: r.left, width: r.width, maxHeight: Math.max(120, Math.min(224, below)) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true); // capture: also the dialog body scrolling
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor, open]);
  return style;
}

/** (2.4.9) Invite to a room by username. Also used as the Invitations tab of Manage Room. */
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
  const inputRef = useRef<HTMLInputElement>(null);
  const floating = useFloatingBelow(inputRef, showList);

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
              ref={inputRef}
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
                // Floats over the dialog (fixed, placed by useFloatingBelow): the dialog keeps its height.
                style={floating}
                className="fixed z-50 overflow-auto rounded border border-line-strong bg-field py-1 shadow-modal"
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
