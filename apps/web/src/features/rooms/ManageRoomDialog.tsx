import { useCallback, useEffect, useState } from 'react';
import { LIMITS, type ChatMemberDto, type RoomBanDto, type RoomDetailsDto, type UpdateRoomRequest } from '@corral/shared';
import { Modal, useAction, useConfirm } from '../../components/Modal';
import { api } from '../../lib/http';
import { formatTime } from '../../lib/text';
import { Avatar } from '../../components/Avatar';
import { useAppData } from '../shell/AppData';
import { InviteForm } from './InviteDialog';
import { Loader } from '../../components/Loader';

type Tab = 'members' | 'admins' | 'banned' | 'invitations' | 'settings';
const TABS: { id: Tab; label: string }[] = [
  { id: 'members', label: 'Members' },
  { id: 'admins', label: 'Admins' },
  { id: 'banned', label: 'Banned users' },
  { id: 'invitations', label: 'Invitations' },
  { id: 'settings', label: 'Settings' },
];

/**
 * (4.5, Appendix B) Manage Room for admins. Buttons follow the role rules (2.4.7); the
 * server enforces them again. Settings and deletion are for the owner only.
 */
export function ManageRoomDialog({
  room,
  members,
  onClose,
  onChanged,
}: {
  room: RoomDetailsDto;
  members: ChatMemberDto[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [tab, setTab] = useState<Tab>('members');
  const tabs = TABS.filter((t) => (t.id === 'invitations' ? room.visibility === 'private' : true));

  return (
    <Modal title={`Manage room: #${room.name}`} onClose={onClose}>
      <div role="tablist" aria-label="Manage room" className="mb-3.5 flex gap-0.5 border-b border-line-strong">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className="-mb-px rounded-none border-0 border-b-3 border-transparent bg-transparent px-3 py-2.5 text-muted hover:enabled:border-transparent hover:enabled:bg-hover aria-selected:border-ink aria-selected:text-ink dark:aria-selected:border-tag"
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="min-h-[220px]">
        {tab === 'members' && <MembersTab room={room} members={members} onChanged={onChanged} />}
        {tab === 'admins' && <AdminsTab room={room} members={members} onChanged={onChanged} />}
        {tab === 'banned' && <BannedTab room={room} />}
        {tab === 'invitations' && <InviteForm room={room} memberIds={new Set(members.map((m) => m.user.id))} />}
        {tab === 'settings' && <SettingsTab room={room} onClose={onClose} />}
      </div>
    </Modal>
  );
}

/** What the current user may do to `m` (mirrors ChatPolicy.assertMemberAction). */
function allowed(room: RoomDetailsDto, meId: string, m: ChatMemberDto) {
  const self = m.user.id === meId;
  const isOwner = room.myRole === 'owner';
  if (self || m.role === 'owner') return { makeAdmin: false, removeAdmin: false, ban: false };
  return {
    makeAdmin: m.role === 'member',
    removeAdmin: m.role === 'admin',
    ban: m.role === 'member' || isOwner,
  };
}

function MembersTab({ room, members, onChanged }: { room: RoomDetailsDto; members: ChatMemberDto[]; onChanged: () => void }) {
  const { me, presence } = useAppData();
  const confirm = useConfirm();
  const { error, run } = useAction();
  const [q, setQ] = useState('');
  const shown = members.filter((m) => m.user.username.toLowerCase().includes(q.trim().toLowerCase()));

  const act = (fn: () => Promise<unknown>) => void run(fn).then((ok) => ok && onChanged());
  const ban = async (m: ChatMemberDto, verb: 'Ban' | 'Remove') => {
    const ok = await confirm(
      `${verb} ${m.user.username}`,
      `${m.user.username} will be removed from #${room.name} and put on the ban list. They lose access to its messages and files and cannot rejoin until unbanned.`,
      verb,
    );
    if (ok) act(() => api(`/rooms/${room.id}/members/${m.user.id}`, { method: 'DELETE' }));
  };

  return (
    <>
      <input type="search" placeholder="Search member" aria-label="Search member" value={q} onChange={(e) => setQ(e.target.value)} className="mb-3 max-w-xs" />
      {error && <p role="alert" className="mb-2">{error}</p>}
      <table>
        <thead>
          <tr>
            <th>Username</th>
            <th>Status</th>
            <th>Role</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((m) => {
            const can = allowed(room, me.id, m);
            return (
              <tr key={m.user.id}>
                <td>
                  <span className="flex items-center gap-2">
                    <Avatar user={m.user} status={presence.get(m.user.id) ?? m.presence} size="sm" className="[--ring:var(--surface)]" />
                    {m.user.username}
                  </span>
                </td>
                <td>{(presence.get(m.user.id) ?? m.presence) === 'afk' ? 'AFK' : (presence.get(m.user.id) ?? m.presence)}</td>
                <td>{m.role[0].toUpperCase() + m.role.slice(1)}</td>
                <td className="whitespace-nowrap">
                  {can.makeAdmin && (
                    <button type="button" className="btn-sm" onClick={() => act(() => api(`/rooms/${room.id}/admins/${m.user.id}`, { method: 'PUT' }))}>
                      Make admin
                    </button>
                  )}{' '}
                  {can.removeAdmin && (
                    <button type="button" className="btn-sm" onClick={() => act(() => api(`/rooms/${room.id}/admins/${m.user.id}`, { method: 'DELETE' }))}>
                      Remove admin
                    </button>
                  )}{' '}
                  {can.ban && (
                    <>
                      <button type="button" className="btn-sm btn-danger" onClick={() => void ban(m, 'Ban')}>
                        Ban
                      </button>{' '}
                      <button type="button" className="btn-sm btn-danger" onClick={() => void ban(m, 'Remove')}>
                        Remove from room
                      </button>
                    </>
                  )}
                  {!can.makeAdmin && !can.removeAdmin && !can.ban && <span className="text-muted">—</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

function AdminsTab({ room, members, onChanged }: { room: RoomDetailsDto; members: ChatMemberDto[]; onChanged: () => void }) {
  const { me } = useAppData();
  const { error, run } = useAction();
  const admins = members.filter((m) => m.role !== 'member');
  return (
    <>
      <p className="mb-3">Current admins: {admins.map((a) => a.user.username).join(', ')}</p>
      {error && <p role="alert" className="mb-2">{error}</p>}
      <ul className="divide-y divide-line">
        {admins.map((a) => (
          <li key={a.user.id} className="flex min-h-11 items-center gap-2.5">
            <Avatar user={a.user} status={a.presence} size="sm" className="[--ring:var(--surface)]" />
            {a.user.username}
            {a.role === 'owner' ? (
              <span className="text-muted">= owner (cannot lose admin rights)</span>
            ) : (
              a.user.id !== me.id && (
                <>
                  {' '}
                  <button
                    type="button"
                    className="btn-sm ml-auto"
                    onClick={() => void run(() => api(`/rooms/${room.id}/admins/${a.user.id}`, { method: 'DELETE' })).then((ok) => ok && onChanged())}
                  >
                    Remove admin
                  </button>
                </>
              )
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function BannedTab({ room }: { room: RoomDetailsDto }) {
  const [bans, setBans] = useState<RoomBanDto[] | null>(null);
  const { error, run } = useAction();
  const load = useCallback(() => {
    void run(() => api<RoomBanDto[]>(`/rooms/${room.id}/bans`).then(setBans));
  }, [room.id, run]);
  useEffect(load, [load]);

  if (!bans) return error ? <p>{error}</p> : <Loader />;
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {bans.length === 0 ? (
        <p className="text-muted">Nobody is banned.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Username</th>
              <th>Banned by</th>
              <th>Date/time</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {bans.map((b) => (
              <tr key={b.user.id}>
                <td>{b.user.username}</td>
                <td>{b.bannedBy?.username ?? '—'}</td>
                <td className="tabular-nums">{formatTime(b.createdAt)}</td>
                <td>
                  <button type="button" className="btn-sm" onClick={() => void run(() => api(`/rooms/${room.id}/bans/${b.user.id}`, { method: 'DELETE' })).then(load)}>
                    Unban
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function SettingsTab({ room, onClose }: { room: RoomDetailsDto; onClose: () => void }) {
  const { reloadChats } = useAppData();
  const confirm = useConfirm();
  const [form, setForm] = useState<Required<UpdateRoomRequest>>({ name: room.name, description: room.description, visibility: room.visibility });
  const [saved, setSaved] = useState(false);
  const { error, pending, run } = useAction();
  const isOwner = room.myRole === 'owner';

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(false);
    void run(async () => {
      await api(`/rooms/${room.id}`, { method: 'PATCH', body: JSON.stringify(form) });
      reloadChats();
      setSaved(true);
    });
  };
  const remove = async () => {
    const ok = await confirm('Delete room', `Delete #${room.name}? All its messages and files are deleted permanently.`, 'Delete room');
    if (ok) await run(() => api(`/rooms/${room.id}`, { method: 'DELETE' })).then((done) => done && onClose());
  };

  return (
    <form onSubmit={save}>
      {!isOwner && <p className="mb-3 text-muted">Only the owner can change these settings.</p>}
      <fieldset disabled={!isOwner} className="border-0 p-0">
        <label className="mb-3.5 grid gap-1.5">
          <span className="font-semibold">Room name</span>
          <input required minLength={LIMITS.ROOM_NAME_MIN} maxLength={LIMITS.ROOM_NAME_MAX} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label className="mb-3.5 grid gap-1.5">
          <span className="font-semibold">Description</span>
          <input maxLength={LIMITS.ROOM_DESCRIPTION_MAX} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </label>
        <p className="mb-3.5 flex flex-wrap items-center gap-4">
          <span className="font-semibold">Visibility</span>
          <label>
            <input type="radio" name="settings-visibility" checked={form.visibility === 'public'} onChange={() => setForm({ ...form, visibility: 'public' })} /> Public
          </label>{' '}
          <label>
            <input type="radio" name="settings-visibility" checked={form.visibility === 'private'} onChange={() => setForm({ ...form, visibility: 'private' })} /> Private
          </label>
        </p>
        {error && <p role="alert" className="mb-2">{error}</p>}
        {saved && !error && (
          <p role="status" className="mb-2 text-ok">
            Saved.
          </p>
        )}
        <p className="flex justify-between border-t border-line pt-3.5">
          <button type="submit" disabled={pending}>
            Save changes
          </button>
          <button type="button" className="btn-danger" onClick={() => void remove()}>
            Delete room
          </button>
        </p>
      </fieldset>
    </form>
  );
}
