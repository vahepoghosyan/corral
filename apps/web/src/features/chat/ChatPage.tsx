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
const layout = 'grid h-full min-h-0 grid-cols-[minmax(0,1fr)_var(--spacing-side)] max-[900px]:grid-cols-1';
/** Right column (4.1.1): rooms + contacts, then room info and members. A drawer on narrow screens. */
const rightColumn =
  'flex min-h-0 flex-col overflow-auto bg-panel max-[900px]:fixed max-[900px]:inset-y-0 max-[900px]:top-[var(--spacing-rail)] max-[900px]:right-0 max-[900px]:z-20 max-[900px]:w-[min(var(--spacing-side),92vw)] max-[900px]:shadow-modal max-[900px]:transition-[translate,visibility] max-[900px]:duration-200';

/** Main screen: messages on the left; rooms, contacts and members on the right (spec 4.1.1). */
export function ChatPage() {
  const { params } = useLocation();
  const { chats, epoch, setActiveChat } = useAppData();
  const [panelOpen, setPanelOpen] = useState(false);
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

  const side = (extra?: React.ReactNode) => (
    <>
      {panelOpen && <div aria-hidden className="fixed inset-0 top-[var(--spacing-rail)] z-10 hidden bg-[rgb(13_18_18/45%)] max-[900px]:block" onClick={closePanel} />}
      {/* Closed drawer: off-screen, invisible (so it takes no keyboard focus) and without its shadow. */}
      <div className={`${rightColumn} ${panelOpen ? '' : 'max-[900px]:invisible max-[900px]:translate-x-full max-[900px]:shadow-none'}`}>
        <div className="hidden items-center justify-between border-b border-line px-4 py-2 max-[900px]:flex">
          <span className="label">Rooms &amp; people</span>
          <button type="button" className="btn-sm btn-quiet inline-grid size-8 place-items-center p-0" aria-label="Close rooms and people" onClick={closePanel}>
            <Icon name="close" />
          </button>
        </div>
        <Sidebar activeId={active?.id ?? null} />
        {extra}
      </div>
    </>
  );

  if (!active) {
    return (
      <div className={layout}>
        <main className="p-8 text-muted">
          {chats?.length === 0 ? 'You are not in any room yet. Join one from Public rooms or create your own.' : 'Select a chat.'}
        </main>
        {side()}
      </div>
    );
  }
  return (
    <div className={layout}>
      <OpenChat key={`${active.id}:${epoch}`} chat={active} panelOpen={panelOpen} onTogglePanel={() => setPanelOpen((o) => !o)} side={side} />
    </div>
  );
}

function OpenChat({
  chat,
  panelOpen,
  onTogglePanel,
  side,
}: {
  chat: ChatSummaryDto;
  panelOpen: boolean;
  onTogglePanel: () => void;
  side: (extra: React.ReactNode) => React.ReactNode;
}) {
  const info = useChatInfo(chat);
  return (
    <>
      <ChatView chat={chat} info={info} panelOpen={panelOpen} onTogglePanel={onTogglePanel} />
      {side(<ContextPanel chat={chat} info={info} />)}
    </>
  );
}
