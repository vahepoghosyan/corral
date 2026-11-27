import { LIMITS, type TabActivity } from '@corral/shared';
import { socket } from './socket';

/**
 * Only real user input. Not `scroll` (the message list scrolls itself when messages arrive,
 * which would keep a user in a busy room "online" forever) and not element `focus`.
 */
const INPUT_EVENTS = ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart'] as const;

/**
 * (2.2) Reports this tab's activity to the server: `active` on any input,
 * `idle` after AFK_AFTER_MS without input. Sent only on change, and again on
 * every (re)connect because the server forgets a tab when its socket drops.
 */
export function startActivityTracking(): () => void {
  let state: TabActivity = 'active';
  let timer: ReturnType<typeof setTimeout>;

  const report = () => {
    if (socket.connected) socket.emit('presence:activity', state);
  };
  const set = (next: TabActivity) => {
    if (next === state) return;
    state = next;
    report();
  };
  const onInput = () => {
    set('active');
    clearTimeout(timer);
    timer = setTimeout(() => set('idle'), LIMITS.AFK_AFTER_MS);
  };

  /** Coming back to the tab (window focus, tab shown) counts as activity. */
  const onVisible = () => {
    if (document.visibilityState === 'visible') onInput();
  };

  onInput();
  INPUT_EVENTS.forEach((ev) => window.addEventListener(ev, onInput, { passive: true, capture: true }));
  window.addEventListener('focus', onInput);
  document.addEventListener('visibilitychange', onVisible);
  socket.on('connect', report);
  return () => {
    clearTimeout(timer);
    INPUT_EVENTS.forEach((ev) => window.removeEventListener(ev, onInput, { capture: true }));
    window.removeEventListener('focus', onInput);
    document.removeEventListener('visibilitychange', onVisible);
    socket.off('connect', report);
  };
}
