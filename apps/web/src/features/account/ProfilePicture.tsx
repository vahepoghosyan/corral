import { useRef, useState } from 'react';
import { LIMITS, type MeDto, type UserDto } from '@corral/shared';
import { Avatar } from '../../components/Avatar';
import { api } from '../../lib/http';
import { useAppData } from '../shell/AppData';

const SIDE = 256;

/** Centre-crops to a square and scales to 256 px, so uploads stay small whatever the camera made. */
async function squareImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('That file is not an image we can read.');
  });
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIDE;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIDE, SIDE);
  bitmap.close();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', 0.9));
  // Browsers without a WebP encoder hand back PNG (or nothing): fall back explicitly.
  return blob ?? (await new Promise<Blob>((r, j) => canvas.toBlob((b) => (b ? r(b) : j(new Error('Could not process the image.'))), 'image/png')));
}

/** Profile picture: upload (cropped to a square) or remove; others see the change live. */
export function ProfilePicture({ me }: { me: MeDto }) {
  const { presence, avatars, setAvatar } = useAppData();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const current = avatars.has(me.id) ? avatars.get(me.id) : me.avatar;

  const run = async (fn: () => Promise<UserDto>, done: string) => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const user = await fn();
      setAvatar(user.id, user.avatar ?? null);
      setStatus(done);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const upload = (file: File) =>
    run(async () => {
      const blob = await squareImage(file);
      if (blob.size > LIMITS.AVATAR_MAX_BYTES) throw new Error('That image is too large.');
      const form = new FormData();
      form.append('file', blob, blob.type === 'image/png' ? 'avatar.png' : 'avatar.webp');
      return api<UserDto>('/users/me/avatar', { method: 'PUT', body: form });
    }, 'Profile picture updated.');

  return (
    <section aria-label="Profile picture" className="mb-8 flex flex-wrap items-center gap-5">
      <Avatar user={{ ...me, avatar: current }} status={presence.get(me.id) ?? 'online'} size="xl" />
      <div className="grid gap-2">
        <p>
          <b className="text-lg font-semibold">{me.username}</b>
          <span className="block text-sm text-muted">{me.email}</span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-sm" disabled={busy} onClick={() => input.current?.click()}>
            {current ? 'Change picture' : 'Upload picture'}
          </button>
          {current && (
            <button type="button" className="btn-sm btn-quiet" disabled={busy} onClick={() => void run(() => api<UserDto>('/users/me/avatar', { method: 'DELETE' }), 'Profile picture removed.')}>
              Remove
            </button>
          )}
          <input
            ref={input}
            type="file"
            hidden
            accept="image/png,image/jpeg,image/webp,image/gif"
            aria-label="Profile picture file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void upload(f);
            }}
          />
        </div>
        <small className="text-muted">Square crop, shown to everyone. Without a picture, people see your initial.</small>
        {busy && <small className="text-muted">Uploading…</small>}
        {error && <small role="alert">{error}</small>}
        {status && !error && (
          <small role="status" className="text-ok">
            {status}
          </small>
        )}
      </div>
    </section>
  );
}
