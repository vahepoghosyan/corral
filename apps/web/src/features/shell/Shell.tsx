import { useEffect, useState, type ReactNode } from 'react';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { Unread } from '../../components/Tag';
import { linkProps, useLocation } from '../../lib/router';
import { useTheme } from '../../lib/theme';
import { useAppData } from './AppData';
import { Logo } from '../../components/Logo';
import { SIDE_PANEL_ID, SIDE_TOGGLE_ID, useSideToggle } from '../../lib/sidePanel';

const navLink =
  'inline-flex h-[49px] max-[700px]:h-11 max-[700px]:mb-0 max-[700px]:border-b-0 max-[700px]:border-l-3 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-3 border-transparent px-3 -mb-[3px] font-medium text-rail-muted no-underline hover:text-rail-text aria-[current=page]:border-tag aria-[current=page]:text-rail-text';

/** (4.1) Top menu over the page: the steel rail. */
export function Shell({ onSignOut, children }: { onSignOut: () => void; children: ReactNode }) {
  const { me, presence, requests, invitations, connected, notice, setNotice } = useAppData();
  const { pathname } = useLocation();
  const [theme, toggleTheme] = useTheme();
  const [menuOpen, setMenuOpen] = useState(false); // narrow screens only: the links fold behind "Menu"
  useEffect(() => setMenuOpen(false), [pathname]);
  const pendingCount = invitations.length + (requests?.incoming.length ?? 0);
  const side = useSideToggle();
  const item = (to: string, label: string, badge?: { count: number; label: string }) => (
    <a {...linkProps(to)} aria-current={pathname === to ? 'page' : undefined} className={navLink}>
      {label}
      {badge && <Unread count={badge.count} label={badge.label} />}
    </a>
  );

  // dvh, not vh: on phones 100vh is taller than the visible area while the browser bars show.
  return (
    <div className="grid h-dvh grid-rows-[var(--spacing-rail)_auto_1fr]">
      <nav aria-label="Main" className="relative z-30 flex items-center gap-1 border-b-3 border-rail-edge bg-rail pr-4 pl-5 text-rail-text max-[700px]:pr-2 max-[700px]:pl-3">
        {/* Rooms + contacts column toggle; that column exists on the chat page only. */}
        {pathname === '/' && (
          <button
            type="button"
            id={SIDE_TOGGLE_ID}
            className="btn-rail btn-sm mr-2 inline-grid size-8 shrink-0 place-items-center p-0"
            aria-expanded={side.expanded}
            aria-controls={SIDE_PANEL_ID}
            aria-label="Rooms & contacts"
            title={side.expanded ? 'Hide rooms and contacts' : 'Show rooms and contacts'}
            onClick={side.toggle}
          >
            <Icon name="panel" />
          </button>
        )}
        <Logo className="mr-5 h-7 max-[700px]:mr-2" />
        <button
          type="button"
          className="btn-rail btn-sm hidden items-center gap-1.5 max-[700px]:inline-flex"
          aria-expanded={menuOpen}
          aria-controls="main-links"
          onClick={() => setMenuOpen((o) => !o)}
        >
          Menu
          {pendingCount > 0 && <Unread count={pendingCount} label="pending" />}
        </button>
        <div
          id="main-links"
          className={`flex items-center gap-1 max-[700px]:absolute max-[700px]:inset-x-0 max-[700px]:top-full max-[700px]:flex-col max-[700px]:items-stretch max-[700px]:border-b-3 max-[700px]:border-rail-edge max-[700px]:bg-rail max-[700px]:px-3 max-[700px]:pb-2 ${menuOpen ? '' : 'max-[700px]:hidden'}`}
        >
          {item('/', 'Chat')}
          {item('/rooms', 'Public rooms')}
          {item('/rooms/private', 'Private rooms', { count: invitations.length, label: invitations.length === 1 ? 'invitation' : 'invitations' })}
          {item('/contacts', 'Contacts', { count: requests?.incoming.length ?? 0, label: requests?.incoming.length === 1 ? 'request' : 'requests' })}
          {item('/account', 'Sessions')}
        </div>
        <span className="ml-auto flex items-center gap-2.5 pl-4 font-medium whitespace-nowrap max-[700px]:gap-1.5 max-[700px]:pl-2">
          <a {...linkProps('/account')} aria-label={`Your profile: ${me.username}`} className="flex items-center gap-2.5 text-rail-text no-underline hover:underline">
            <Avatar user={me} status={presence.get(me.id) ?? 'online'} size="sm" className="[--ring:var(--rail)]" />
            <span className="max-[700px]:sr-only">{me.username}</span>
          </a>
          <button
            type="button"
            className="btn-rail btn-quiet inline-grid size-8 place-items-center p-0"
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
            onClick={toggleTheme}
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
          </button>
          <button type="button" className="btn-rail" onClick={onSignOut}>
            Sign out
          </button>
        </span>
      </nav>
      <div>
        {!connected && (
          <p role="status" className="bg-tag px-4 py-1.5 font-semibold text-tag-ink">
            Reconnecting…
          </p>
        )}
        {notice && (
          <p role="alert" className="flex items-center gap-2.5 border-b border-danger-line bg-danger-bg px-4 py-2 font-medium text-danger">
            <Icon name="gate" />
            {notice}
            <button type="button" className="btn-sm ml-auto" onClick={() => setNotice(null)}>
              Dismiss
            </button>
          </p>
        )}
      </div>
      <div className="min-h-0">{children}</div>
    </div>
  );
}
