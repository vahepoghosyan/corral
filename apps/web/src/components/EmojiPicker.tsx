import { useEffect, useMemo, useRef, useState } from 'react';

/** A small, dependency-free emoji set (2.5.2: messages may contain emoji). [emoji, name] */
const GROUPS: { label: string; items: [string, string][] }[] = [
  {
    label: 'Smileys',
    items: [
      ['😀', 'grinning'], ['😄', 'smile'], ['😂', 'joy'], ['🤣', 'rolling on the floor'], ['😊', 'blush'], ['😉', 'wink'],
      ['😍', 'heart eyes'], ['😘', 'kiss'], ['😎', 'sunglasses cool'], ['🤔', 'thinking'], ['🙃', 'upside down'], ['😅', 'sweat smile'],
      ['😬', 'grimace'], ['😴', 'sleeping'], ['😮', 'surprised wow'], ['😢', 'cry sad'], ['😭', 'sob'], ['😡', 'angry'],
      ['🥳', 'party'], ['🤯', 'mind blown'], ['🙈', 'see no evil'], ['🤝', 'handshake'], ['🫡', 'salute'], ['🥲', 'smile tear'],
    ],
  },
  {
    label: 'Gestures',
    items: [
      ['👍', 'thumbs up yes'], ['👎', 'thumbs down no'], ['👏', 'clap'], ['🙌', 'raised hands'], ['🙏', 'pray thanks please'], ['👋', 'wave hello bye'],
      ['💪', 'strong muscle'], ['✌️', 'victory peace'], ['🤞', 'fingers crossed'], ['👀', 'eyes look'], ['🫶', 'heart hands'], ['👌', 'ok'],
    ],
  },
  {
    label: 'Work',
    items: [
      ['🚀', 'rocket ship launch'], ['✅', 'check done'], ['❌', 'cross no'], ['⚠️', 'warning'], ['🔥', 'fire'], ['🐛', 'bug'],
      ['💡', 'idea bulb'], ['📌', 'pin'], ['📎', 'paperclip'], ['📅', 'calendar date'], ['⏰', 'alarm clock time'], ['☕', 'coffee'],
      ['🎉', 'tada celebrate'], ['🏁', 'finish flag'], ['🔧', 'wrench fix'], ['🧪', 'test lab'], ['📈', 'chart up'], ['🔒', 'lock security'],
    ],
  },
  {
    label: 'Symbols',
    items: [
      ['❤️', 'heart love'], ['💛', 'yellow heart'], ['💯', 'hundred'], ['⭐', 'star'], ['✨', 'sparkles'], ['❓', 'question'],
      ['❗', 'exclamation'], ['➕', 'plus'], ['🐄', 'cow herd'], ['🐎', 'horse'], ['🤠', 'cowboy'], ['🌵', 'cactus'],
    ],
  },
];
const ALL = GROUPS.flatMap((g) => g.items);
const NAME = new Map(ALL);
const COLS = 8;
const RECENT_KEY = 'corral-recent-emoji';

function loadRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((e): e is string => typeof e === 'string' && NAME.has(e)).slice(0, COLS) : [];
  } catch {
    return [];
  }
}

/**
 * Emoji panel for the composer. The parent positions it and owns the trigger button;
 * Escape and clicks outside close it (focus goes back to the trigger via `onClose`).
 * Arrow keys move through the grid.
 */
export function EmojiPicker({ onPick, onClose }: { onPick: (emoji: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const recent = useMemo(loadRecent, []);
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    search.current?.focus();
    const outside = (e: PointerEvent) => {
      const t = e.target as Element;
      if (!root.current?.contains(t) && !t.closest('[data-emoji-trigger]')) onClose();
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [onClose]);

  const needle = q.trim().toLowerCase();
  const groups = needle
    ? [{ label: 'Results', items: ALL.filter(([, n]) => n.includes(needle)) }]
    : [...(recent.length ? [{ label: 'Recent', items: recent.map((e) => [e, NAME.get(e)!] as [string, string]) }] : []), ...GROUPS];

  const pick = (e: string) => {
    localStorage.setItem(RECENT_KEY, JSON.stringify([e, ...recent.filter((r) => r !== e)].slice(0, COLS)));
    onPick(e);
  };

  /** Arrow-key movement across every emoji button in reading order. */
  const move = (e: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLS, ArrowUp: -COLS }[e.key];
    if (!step) return;
    const buttons = [...(root.current?.querySelectorAll<HTMLButtonElement>('[data-emoji]') ?? [])];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    buttons[Math.max(0, Math.min(buttons.length - 1, i + step))]?.focus();
  };

  return (
    <div
      ref={root}
      role="dialog"
      aria-label="Emoji"
      className="absolute bottom-full left-0 z-20 mb-2 w-[min(332px,calc(100vw-2rem))] rounded-md border border-line-strong bg-surface p-2 shadow-modal"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
        move(e);
      }}
    >
      <input
        ref={search}
        type="search"
        aria-label="Search emoji"
        placeholder="Search emoji"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            root.current?.querySelector<HTMLButtonElement>('[data-emoji]')?.focus();
          }
          if (e.key === 'Enter') {
            e.preventDefault();
            const first = groups[0]?.items[0];
            if (first) pick(first[0]);
          }
        }}
        className="mb-2 min-h-8 py-1"
      />
      <div className="max-h-64 overflow-y-auto pr-0.5">
        {groups.map((g) =>
          g.items.length === 0 ? null : (
            <section key={g.label} aria-label={g.label} className="mb-1.5">
              <h3 className="label mb-1 px-0.5 text-[11px]">{g.label}</h3>
              <div className="grid grid-cols-8 gap-0.5">
                {g.items.map(([e, n]) => (
                  <button
                    key={g.label + e}
                    type="button"
                    data-emoji
                    aria-label={n.split(' ')[0]}
                    title={n.split(' ')[0]}
                    onClick={() => pick(e)}
                    className="btn-quiet grid size-9 min-h-0 place-items-center p-0 text-[20px] leading-none"
                  >
                    {e}
                  </button>
                ))}
              </div>
            </section>
          ),
        )}
        {needle && groups[0].items.length === 0 && <p className="px-1 py-3 text-sm text-muted">No emoji match “{q}”.</p>}
      </div>
    </div>
  );
}
