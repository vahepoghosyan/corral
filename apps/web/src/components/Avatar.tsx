import { useState } from 'react';
import type { PresenceStatus, UserDto } from '@corral/shared';
import { useOptionalAppData } from '../features/shell/AppData';

/** Muted fills for initials; white text on each meets WCAG AA. Picked by a hash of the user id. */
const FILLS = ['#2f69b0', '#a2412c', '#2c6b3f', '#6b4fa0', '#8a5a12', '#1f6f78', '#9b3264', '#4f5b58'];
const fillFor = (id: string) => {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return FILLS[h % FILLS.length];
};

const SIZES = { sm: 24, md: 32, lg: 40, xl: 88 } as const;
const STATUS_TEXT = { online: 'online', afk: 'AFK', offline: 'offline' } as const;

export const avatarUrl = (id: string, version: string) => `/api/users/${id}/avatar?v=${encodeURIComponent(version)}`;

/**
 * A person: their profile picture, or a coloured circle with the first letter of the
 * username. Presence is a dot on the bottom-right: ● online, ◐ AFK, ○ offline (spec 2.2).
 *
 * The picture/initial is decorative (the name is always next to it); the dot is the
 * element with the accessible name (`aria-label` = status). The initial is drawn by CSS
 * so it never becomes part of the row's text.
 */
export function Avatar({
  user,
  status,
  size = 'md',
  className = '',
}: {
  user: Pick<UserDto, 'id' | 'username' | 'avatar'> | null;
  status?: PresenceStatus;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const app = useOptionalAppData();
  const [broken, setBroken] = useState<string | null>(null);
  const px = SIZES[size];
  const name = user?.username ?? 'deleted user';
  const live = user && app?.avatars.has(user.id) ? app.avatars.get(user.id) : user?.avatar;
  const version = live ?? null;
  const showImage = user && version && broken !== version;

  return (
    <span
      className={`avatar relative inline-block flex-none rounded-full ${className}`}
      style={{ width: px, height: px }}
      title={status ? `${name}: ${STATUS_TEXT[status]}` : name}
    >
      {showImage ? (
        <img
          src={avatarUrl(user.id, version)}
          alt=""
          width={px}
          height={px}
          loading="lazy"
          decoding="async"
          onError={() => setBroken(version)}
          className="size-full rounded-full bg-panel object-cover"
        />
      ) : (
        <span
          aria-hidden="true"
          data-initial={name.slice(0, 1).toUpperCase()}
          className="avatar-initial grid size-full place-items-center rounded-full text-white"
          style={{ background: user ? fillFor(user.id) : 'var(--line-strong)', fontSize: Math.round(px * 0.44) }}
        />
      )}
      {status && <span role="img" aria-label={status} className={`presence-dot presence-${status} presence-${size}`} />}
    </span>
  );
}
