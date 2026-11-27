import { useMemo, useState } from 'react';
import { LIMITS, type ChatSummaryDto, type CreateRoomRequest, type UserDto } from '@corral/shared';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { Modal, useAction } from '../../components/Modal';
import { api } from '../../lib/http';
import { navigate } from '../../lib/router';
import { useAppData } from '../shell/AppData';
import { UserCombobox } from './UserCombobox';

/**
 * (2.4.1) Any user may create a room; (2.4.9) people can be picked up front and are invited
 * right after the room exists, through the same invitation endpoint and policy as later invites.
 */
export function CreateRoomDialog({ onClose }: { onClose: () => void }) {
  const { me, reloadChats, setNotice } = useAppData();
  const [form, setForm] = useState<CreateRoomRequest>({ name: '', description: '', visibility: 'public' });
  const [invitees, setInvitees] = useState<UserDto[]>([]);
  const [query, setQuery] = useState('');
  const { error, pending, run } = useAction();
  // Not yourself, and nobody twice.
  const excluded = useMemo(() => new Set([me.id, ...invitees.map((u) => u.id)]), [me.id, invitees]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const room = await api<ChatSummaryDto>('/rooms', { method: 'POST', body: JSON.stringify(form) });
      // The room exists now; an invitation that fails (e.g. a ban) must not undo it, so report instead.
      const results = await Promise.allSettled(
        invitees.map((u) => api(`/rooms/${room.id}/invitations`, { method: 'POST', body: JSON.stringify({ username: u.username }) })),
      );
      const failed = invitees.filter((_, i) => results[i].status === 'rejected').map((u) => u.username);
      await reloadChats();
      onClose();
      navigate(`/?chat=${room.id}`);
      if (failed.length) setNotice(`Room #${room.title} created, but ${failed.join(', ')} could not be invited.`);
    });
  };

  return (
    <Modal title="Create room" onClose={onClose}>
      <form onSubmit={submit}>
        <label className="mb-3.5 grid gap-1.5">
          <span className="font-semibold">Room name</span>
          <input required minLength={LIMITS.ROOM_NAME_MIN} maxLength={LIMITS.ROOM_NAME_MAX} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <small className="text-muted">Letters, digits, ".", "_" and "-". Must be unique.</small>
        </label>
        <label className="mb-3.5 grid gap-1.5">
          <span className="font-semibold">Description</span>
          <input maxLength={LIMITS.ROOM_DESCRIPTION_MAX} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </label>
        <fieldset className="mb-3.5 grid gap-1.5">
          <legend className="px-1 font-semibold">Visibility</legend>
          <label>
            <input type="radio" name="visibility" checked={form.visibility === 'public'} onChange={() => setForm({ ...form, visibility: 'public' })} /> Public (listed in the catalog)
          </label>
          <label>
            <input type="radio" name="visibility" checked={form.visibility === 'private'} onChange={() => setForm({ ...form, visibility: 'private' })} /> Private (by invitation only)
          </label>
        </fieldset>
        <div className="mb-3.5 grid gap-1.5">
          <label className="grid gap-1.5">
            <span className="font-semibold">Invite people</span>
            <UserCombobox
              value={query}
              onChange={setQuery}
              onPick={(u) => {
                setInvitees((list) => [...list, u]);
                setQuery('');
              }}
              excludeIds={excluded}
              enterPicksFirst
              placeholder="Search by username (optional)"
            />
          </label>
          {invitees.length > 0 && (
            <ul aria-label="People to invite" className="flex flex-wrap gap-1.5">
              {invitees.map((u) => (
                <li key={u.id} className="inline-flex h-8 items-center gap-1.5 rounded border border-line-strong bg-surface pr-1 pl-1.5">
                  <Avatar user={u} size="sm" />
                  <span>{u.username}</span>
                  <button
                    type="button"
                    className="btn-sm btn-quiet inline-grid size-6 place-items-center p-0"
                    aria-label={`Remove ${u.username}`}
                    onClick={() => setInvitees((list) => list.filter((x) => x.id !== u.id))}
                  >
                    <Icon name="close" size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <small className="text-muted">They get an invitation as soon as the room is created.</small>
        </div>
        {error && <p role="alert" className="mb-2">{error}</p>}
        <button type="submit" disabled={pending}>
          {invitees.length ? `Create and invite ${invitees.length}` : 'Create'}
        </button>
      </form>
    </Modal>
  );
}
