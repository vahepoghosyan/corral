import { useState } from 'react';
import type { RoomDetailsDto } from '@corral/shared';
import { Modal, useAction } from '../../components/Modal';
import { api } from '../../lib/http';
import { UserCombobox } from './UserCombobox';

/** (2.4.9) Invite to a room by username. Also used as the Invitations tab of Manage Room. */
export function InviteForm({ room, memberIds = new Set<string>() }: { room: RoomDetailsDto; memberIds?: ReadonlySet<string> }) {
  const [username, setUsername] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [excluded] = useState(() => memberIds);
  const { error, pending, run, setError } = useAction();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = username.trim();
    void run(async () => {
      await api(`/rooms/${room.id}/invitations`, { method: 'POST', body: JSON.stringify({ username: name }) });
      setSentTo(name);
      setUsername('');
    });
  };

  return (
    <form onSubmit={submit}>
      <label className="grid gap-1.5">
        <span className="font-semibold">Invite by username</span>
        <span className="flex items-start gap-2">
          <span className="w-full">
            <UserCombobox
              required
              value={username}
              onChange={(text) => {
                // A new name starts fresh: drop the last result, error or success.
                setUsername(text);
                setSentTo(null);
                setError(null);
              }}
              onPick={(u) => setUsername(u.username)}
              excludeIds={excluded}
            />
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
