import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../components/Icon';
import type { ChatSummaryDto } from '@corral/shared';
import { navigate, useLocation } from '../../lib/router';
import { useAppData } from '../shell/AppData';
import { ChatView } from './ChatView';
import { ContextPanel } from './ContextPanel';
import { Sidebar } from './Sidebar';
import { useChatInfo } from './useChatInfo';

export const PANEL_TOGGLE_ID = 'panel-toggle';
const NARROW = '(max-width: 900px)';
const COLLAPSED_KEY = 'corral-side-collapsed';

/** Tracks a media query (the same 900px breakpoint the layout classes use). */
function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const mq = matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

/** Desktop collapse of the left column, remembered per browser (a view preference only). */
function useCollapsed() {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggle = useCallback(() => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSED_KEY, c ? '0' : '1');
      } catch {
        /* storage unavailable: the choice lasts for this page only */
      }
      return !c;
    });
  }, []);
  return [collapsed, toggle] as const;
}

/**
 * Wireframe (spec 4.1): rooms + contacts on the left (collapsible), the chat in the centre,
 * room info and members on the right. Narrow screens: the chat alone, with one drawer from
 * the left that holds rooms, contacts and the chat details.
 */
const grid = {
  three: 'grid h-full min-h-0 grid-cols-[var(--spacing-left)_minmax(0,1fr)_var(--spacing-context)]',
  noLeft: 'grid h-full min-h-0 grid-cols-[minmax(0,1fr)_var(--spacing-context)]',
  noChat: 'grid h-full min-h-0 grid-cols-[var(--spacing-left)_minmax(0,1fr)]',
  narrow: 'grid h-full min-h-0 grid-cols-1',
};
const leftColumn = 'flex min-h-0 flex-col overflow-auto border-r border-line bg-panel';
const drawer =
  'fixed inset-y-0 top-[var(--spacing-rail)] left-0 z-20 w-[min(var(--spacing-side),92vw)] shadow-modal transition-[translate,visibility] duration-200';
const rightColumn = 'min-h-0 overflow-auto border-l border-line bg-panel';

/** Main screen (spec 4.1): rooms and contacts, the chat, then room info and members. */
export function ChatPage() {
  const { params } = useLocation();
  const { chats, epoch, setActiveChat } = useAppData();
  const [panelOpen, setPanelOpen] = useState(false);
  const narrow = useMediaQuery(NARROW);
  const [collapsed, toggleCollapsed] = useCollapsed();
  const activeId = params.get('chat');
  const active = chats?.find((c) => c.id === activeId) ?? null;

  // Default to the first chat once the list is known; leave a chat that is gone.
  useEffect(() => {
    if (chats && (!activeId || !active)) {
      if (chats.length) navigate(`/?chat=${chats[0].id}`, { replace: true });
      else if (activeId) navigate('/', { replace: true });
    }
  }, [chats, activeId, active]);

  useEffect(() => {
    setActiveChat(active?.id ?? null);
    setPanelOpen(false);
    return () => setActiveChat(null);
  }, [active?.id, setActiveChat]);

  // Narrow screens: the drawer closes on Escape, on the scrim and with its own button; focus returns to the toggle.
  const closePanel = useCallback(() => {
    setPanelOpen(false);
    document.getElementById(PANEL_TOGGLE_ID)?.focus();
  }, []);
  useEffect(() => {
    if (!panelOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closePanel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [panelOpen, closePanel]);

  // One button in the chat header: the drawer on narrow screens, the left column on desktop.
  // The left column only collapses with a chat open, so the toggle is always there to bring it back.
  const leftHidden = !!active && !narrow && collapsed;
  const onTogglePanel = narrow ? () => setPanelOpen((o) => !o) : toggleCollapsed;
  const expanded = narrow ? panelOpen : !collapsed;

  /** Rooms + contacts: the left column, or (narrow) a drawer that also carries the chat details. */
  const left = (details?: React.ReactNode) =>
    narrow ? (
      <>
        {panelOpen && <div aria-hidden className="fixed inset-0 top-[var(--spacing-rail)] z-10 bg-[rgb(13_18_18/45%)]" onClick={closePanel} />}
        {/* Closed drawer: off-screen, invisible (so it takes no keyboard focus) and without its shadow. */}
        <div id="side-panel" className={`${leftColumn} ${drawer} ${panelOpen ? '' : 'invisible -translate-x-full shadow-none'}`}>
          <div className="flex items-center justify-between border-b border-line px-4 py-2">
            <span className="label">Rooms &amp; contacts</span>
            <button type="button" className="btn-sm btn-quiet inline-grid size-8 place-items-center p-0" aria-label="Close rooms and contacts" onClick={closePanel}>
              <Icon name="close" />
            </button>
          </div>
          <Sidebar activeId={active?.id ?? null} />
          {details}
        </div>
      </>
    ) : (
      <div id="side-panel" className={`${leftColumn} ${leftHidden ? 'hidden' : ''}`}>
        <Sidebar activeId={active?.id ?? null} />
      </div>
    );

  if (!active) {
    return (
      <div className={narrow ? grid.narrow : grid.noChat}>
        {left()}
        <main className="p-8 text-muted">
          {chats?.length === 0 ? 'You are not in any room yet. Join one from Public rooms or create your own.' : 'Select a chat.'}
        </main>
      </div>
    );
  }
  return (
    <div className={narrow ? grid.narrow : leftHidden ? grid.noLeft : grid.three}>
      <OpenChat key={`${active.id}:${epoch}`} chat={active} narrow={narrow} panelOpen={expanded} onTogglePanel={onTogglePanel} left={left} />
    </div>
  );
}

function OpenChat({
  chat,
  narrow,
  panelOpen,
  onTogglePanel,
  left,
}: {
  chat: ChatSummaryDto;
  narrow: boolean;
  panelOpen: boolean;
  onTogglePanel: () => void;
  left: (details?: React.ReactNode) => React.ReactNode;
}) {
  const info = useChatInfo(chat);
  // Rendered once: in the right column on desktop, inside the drawer on narrow screens.
  const details = <ContextPanel chat={chat} info={info} />;
  return (
    <>
      {left(narrow ? details : undefined)}
      <ChatView chat={chat} info={info} panelOpen={panelOpen} onTogglePanel={onTogglePanel} />
      {!narrow && <div className={rightColumn}>{details}</div>}
    </>
  );
}
