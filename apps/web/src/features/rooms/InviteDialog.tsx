import { useState } from 'react';
import type { RoomDetailsDto } from '@corral/shared';
import { Modal, useAction } from '../../components/Modal';
import { api } from '../../lib/http';

/** (2.4.9) Invite to a private room by username. Also used as the Invitations tab of Manage Room. */
export function InviteForm({ room }: { room: RoomDetailsDto }) {
  const [username, setUsername] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const { error, pending, run } = useAction();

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
        <span className="flex gap-2">
          <input required value={username} onChange={(e) => setUsername(e.target.value)} />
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

export function InviteDialog({ room, onClose }: { room: RoomDetailsDto; onClose: () => void }) {
  return (
    <Modal title={`Invite to #${room.name}`} onClose={onClose}>
      <InviteForm room={room} />
    </Modal>
  );
}
