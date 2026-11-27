import { useState } from 'react';
import { LIMITS, type ChatSummaryDto, type CreateRoomRequest } from '@corral/shared';
import { Modal, useAction } from '../../components/Modal';
import { api } from '../../lib/http';
import { navigate } from '../../lib/router';
import { useAppData } from '../shell/AppData';

/** (2.4.1) Any user may create a room. */
export function CreateRoomDialog({ onClose }: { onClose: () => void }) {
  const { reloadChats } = useAppData();
  const [form, setForm] = useState<CreateRoomRequest>({ name: '', description: '', visibility: 'public' });
  const { error, pending, run } = useAction();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const room = await api<ChatSummaryDto>('/rooms', { method: 'POST', body: JSON.stringify(form) });
      await reloadChats();
      onClose();
      navigate(`/?chat=${room.id}`);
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
        {error && <p role="alert" className="mb-2">{error}</p>}
        <button type="submit" disabled={pending}>
          Create
        </button>
      </form>
    </Modal>
  );
}
