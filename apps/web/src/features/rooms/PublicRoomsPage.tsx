import { useEffect, useState } from 'react';
import type { RoomCatalogItemDto } from '@corral/shared';
import { Icon } from '../../components/Icon';
import { useAction } from '../../components/Modal';
import { api } from '../../lib/http';
import { linkProps, navigate } from '../../lib/router';
import { useAppData } from '../shell/AppData';
import { CreateRoomDialog } from './CreateRoomDialog';

/** (2.4.3) Public room catalog with search; join freely unless banned. */
export function PublicRoomsPage() {
  const { chats, reloadChats } = useAppData();
  const [q, setQ] = useState('');
  const [rooms, setRooms] = useState<RoomCatalogItemDto[] | null>(null);
  const [creating, setCreating] = useState(false);
  const { error, run } = useAction();
  const joined = new Set(chats?.map((c) => c.id));

  useEffect(() => {
    const t = setTimeout(() => {
      api<RoomCatalogItemDto[]>(`/rooms${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`).then(setRooms, () => undefined);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const join = (id: string) =>
    void run(async () => {
      await api(`/rooms/${id}/join`, { method: 'POST' });
      await reloadChats();
      navigate(`/?chat=${id}`);
    });

  return (
    <main className="h-full overflow-auto">
      <div className="max-w-4xl px-8 pt-7 pb-12 max-[900px]:px-4">
        <h1 className="mb-1">Public rooms</h1>
        <p className="mb-5 text-muted">Join any public room unless you are banned from it.</p>
        <div className="mb-4 flex items-center gap-2">
          <label className="relative block w-full max-w-sm">
            <Icon name="search" className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
            <input type="search" placeholder="Search rooms" aria-label="Search rooms" value={q} onChange={(e) => setQ(e.target.value)} className="pl-8" />
          </label>
          <button type="button" className="inline-flex items-center gap-1.5 whitespace-nowrap" onClick={() => setCreating(true)}>
            <Icon name="plus" size={14} />
            Create room
          </button>
        </div>
        {error && <p role="alert" className="mb-2">{error}</p>}
        {rooms && rooms.length === 0 && <p className="text-muted">No rooms found.</p>}
        {rooms && rooms.length > 0 && (
          <table>
            <thead>
              <tr>
                <th>Room</th>
                <th className="w-32">Members</th>
                <th className="w-28">
                  <span className="sr-only">Action</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rooms.map((r) => (
                <tr key={r.id}>
                  <td>
                    <a
                      {...linkProps(`/?chat=${r.id}`)}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                        e.preventDefault();
                        if (joined.has(r.id)) navigate(`/?chat=${r.id}`);
                        else join(r.id);
                      }}
                      title={joined.has(r.id) ? 'Open room' : 'Join and open room'}
                      className="font-semibold hover:underline"
                    >
                      #{r.name}
                    </a>
                    {r.description && <div className="text-sm text-muted">{r.description}</div>}
                  </td>
                  <td className="tabular-nums">{r.memberCount}</td>
                  <td className="text-right">
                    {joined.has(r.id) ? (
                      <a {...linkProps(`/?chat=${r.id}`)} className="font-semibold">
                        Open
                      </a>
                    ) : (
                      <button type="button" className="btn-primary btn-sm" onClick={() => join(r.id)}>
                        Join
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {creating && <CreateRoomDialog onClose={() => setCreating(false)} />}
      </div>
    </main>
  );
}
