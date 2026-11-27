import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

/**
 * The rooms + contacts column (spec 4.1 wireframe: left, collapsible). Its toggle lives in the
 * top rail, the column in the chat page, so the state is a tiny shared store:
 * - desktop: `collapsed`, remembered per browser (a view preference, never server state)
 * - narrow screens (≤ 900px): `drawerOpen`, the slide-in drawer; never remembered
 */
export const NARROW_QUERY = '(max-width: 900px)';
export const SIDE_PANEL_ID = 'side-panel';
export const SIDE_TOGGLE_ID = 'side-toggle';
const KEY = 'corral-side-collapsed';

type State = { collapsed: boolean; drawerOpen: boolean };

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

let state: State = { collapsed: readCollapsed(), drawerOpen: false };
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export const sidePanel = {
  toggleCollapsed() {
    const collapsed = !state.collapsed;
    try {
      localStorage.setItem(KEY, collapsed ? '1' : '0');
    } catch {
      /* storage unavailable: the choice lasts for this page only */
    }
    set({ collapsed });
  },
  setDrawerOpen(drawerOpen: boolean) {
    if (drawerOpen !== state.drawerOpen) set({ drawerOpen });
  },
};

export function useSidePanel(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

/** Tracks a media query, e.g. NARROW_QUERY (the same breakpoint the layout classes use). */
export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const mq = matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

/** The rail button's behaviour: the drawer on narrow screens, the column on desktop. */
export function useSideToggle() {
  const { collapsed, drawerOpen } = useSidePanel();
  const narrow = useMediaQuery(NARROW_QUERY);
  const toggle = useCallback(() => (narrow ? sidePanel.setDrawerOpen(!drawerOpen) : sidePanel.toggleCollapsed()), [narrow, drawerOpen]);
  return { expanded: narrow ? drawerOpen : !collapsed, toggle };
}
