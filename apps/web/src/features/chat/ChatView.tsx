import { useCallback, useEffect, useRef, useState } from 'react';
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso';
import { LIMITS, type ChatSummaryDto, type HistoryPage, type MessageDto } from '@corral/shared';
import { useConfirm } from '../../components/Modal';
import { api } from '../../lib/http';
import { socket } from '../../lib/socket';
import { formatTime, utf8Bytes } from '../../lib/text';
import { formatSize } from '../../lib/upload';
import type { AttachmentDto } from '@corral/shared';
import { Icon } from '../../components/Icon';
import { Avatar } from '../../components/Avatar';
import { useAppData } from '../shell/AppData';
import { Composer, type OutgoingAttachment } from './Composer';
import type { ChatInfo } from './useChatInfo';
import { Loader } from '../../components/Loader';

/** Virtuoso needs a stable, decreasing index when older pages are prepended. */
const START_INDEX = 1_000_000_000;

export interface Item {
  key: string;
  message: MessageDto;
  state: 'sent' | 'pending' | 'failed';
  error?: string;
}

const sentItem = (m: MessageDto): Item => ({ key: `m${m.id}`, message: m, state: 'sent' });

const GROUP_WINDOW_MS = 5 * 60 * 1000;
/** Consecutive messages by the same author within 5 minutes share one header (replies start a new one). */
function continuesPrevious(prev: Item | undefined, cur: Item): boolean {
  if (!prev || !prev.message.author || prev.message.author.id !== cur.message.author?.id || cur.message.replyTo) return false;
  return new Date(cur.message.createdAt).getTime() - new Date(prev.message.createdAt).getTime() < GROUP_WINDOW_MS;
}

type Ack<T> = { ok: true; data: T } | { ok: false; error: string };

const FROZEN_TEXT = {
  banned: 'This conversation is frozen. You can read the history but not send messages.',
  not_friends: 'You are no longer friends. You can read the history but not send messages.',
} as const;

export function ChatView({
  chat,
  info,
}: {
  chat: ChatSummaryDto;
  info: ChatInfo;
}) {
  const { me, presence } = useAppData();
  const confirm = useConfirm();
  const [items, setItems] = useState<Item[] | null>(null);
  /**
   * The first history page has arrived. Until then `items` may already hold this tab's own
   * sends and live messages; the page is merged in front of them (never replaces them), and
   * the list mounts only once it is complete.
   */
  const [loaded, setLoaded] = useState(false);
  const [firstItemIndex, setFirstItemIndex] = useState(START_INDEX);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [replyTo, setReplyTo] = useState<MessageDto | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastReadSent = useRef(0);
  /** Set when this tab sends: the list then follows to the bottom even if the user had scrolled up. */
  const justSent = useRef(false);
  const virtuoso = useRef<VirtuosoHandle>(null);
  const atBottom = useRef(true);
  /** Whether the list was at the bottom when the tab was hidden (background tabs do not lay out). */
  const stickOnShow = useRef(true);
  /** The list is mounted only once the tab is visible: a list mounted in a hidden tab never measures itself. */
  const [canMountList, setCanMountList] = useState(document.visibilityState === 'visible');

  const frozen = chat.frozen;
  const isAdmin = info.room?.myRole === 'owner' || info.room?.myRole === 'admin';
  const canEdit = (m: MessageDto) => !frozen && m.author?.id === me.id;
  // (2.5.5) Authors, and room admins in rooms; frozen dialogs are read-only.
  const canDelete = (m: MessageDto) => !frozen && (m.author?.id === me.id || (chat.type === 'room' && isAdmin));

  /** Moves the read cursor when this tab is visible. */
  const markRead = useCallback(
    (id: number | undefined) => {
      if (!id || id <= lastReadSent.current || document.visibilityState !== 'visible') return;
      lastReadSent.current = id;
      socket.emit('chat:read', { chatId: chat.id, lastReadMessageId: id });
    },
    [chat.id],
  );
  const latestId = (list: Item[] | null) => [...(list ?? [])].reverse().find((i) => i.state === 'sent')?.message.id;
  /** Newest stored message, for marking read when the tab becomes visible again. */
  const latestIdRef = useRef<number | undefined>(undefined);
  latestIdRef.current = latestId(items);

  // First page and the presence subscription for this chat.
  useEffect(() => {
    let cancelled = false;
    api<HistoryPage>(`/chats/${chat.id}/messages?limit=${LIMITS.HISTORY_PAGE_SIZE}`).then(
      (page) => {
        if (cancelled) return;
        const fetched = page.items.map(sentItem);
        const ids = new Set(page.items.map((m) => m.id));
        // Sent or received while the page was loading: keep it after the page (unless the page has it).
        setItems((prev) => [...fetched, ...(prev ?? []).filter((i) => i.state !== 'sent' || !ids.has(i.message.id))]);
        setLoaded(true);
        setNextBefore(page.nextBefore);
        markRead(latestId(fetched));
      },
      (e: Error) => setError(e.message),
    );
    const open = () => socket.emit('chat:open', { chatId: chat.id }, () => undefined);
    open();
    socket.on('connect', open);
    return () => {
      cancelled = true;
      socket.off('connect', open);
      socket.emit('chat:close', { chatId: chat.id });
    };
  }, [chat.id, markRead]);

  // Live messages, edits and deletions in this chat.
  useEffect(() => {
    const onMessage = (m: MessageDto) => {
      if (m.chatId !== chat.id) return;
      setItems((list) => {
        if (list?.some((i) => i.state === 'sent' && i.message.id === m.id)) return list;
        // Our own message can arrive here before the send's ack: it takes over the oldest
        // "sending…" row with the same text (keeping its key) instead of showing twice.
        const own = m.author?.id === me.id ? list?.find((i) => i.state === 'pending' && i.message.body === m.body) : undefined;
        if (own) return list!.map((i) => (i === own ? { ...sentItem(m), key: own.key } : i));
        return [...(list ?? []), sentItem(m)];
      });
      markRead(m.id);
    };
    const onUpdated = (m: MessageDto) => {
      if (m.chatId !== chat.id) return;
      setItems((list) => list?.map((i) => (i.state === 'sent' && i.message.id === m.id ? { ...i, message: m } : i)) ?? list);
    };
    const onDeleted = (p: { chatId: string; messageId: number }) => {
      if (p.chatId !== chat.id) return;
      // Replies keep their text but lose the quote, as on the server.
      setItems(
        (list) =>
          list
            ?.filter((i) => !(i.state === 'sent' && i.message.id === p.messageId))
            .map((i) => (i.message.replyTo?.id === p.messageId ? { ...i, message: { ...i.message, replyTo: null } } : i)) ?? list,
      );
      setReplyTo((r) => (r?.id === p.messageId ? null : r));
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        stickOnShow.current = atBottom.current;
        return;
      }
      setCanMountList(true);
      markRead(latestIdRef.current);
      // Messages that arrived while hidden were not followed; catch up if the user was at the bottom.
      if (stickOnShow.current) requestAnimationFrame(() => virtuoso.current?.scrollToIndex({ index: 'LAST', align: 'end' }));
    };
    socket.on('message:new', onMessage);
    socket.on('message:updated', onUpdated);
    socket.on('message:deleted', onDeleted);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      socket.off('message:new', onMessage);
      socket.off('message:updated', onUpdated);
      socket.off('message:deleted', onDeleted);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [chat.id, markRead, me.id]);

  const loadOlder = useCallback(async () => {
    if (!nextBefore || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await api<HistoryPage>(`/chats/${chat.id}/messages?before=${nextBefore}&limit=${LIMITS.HISTORY_PAGE_SIZE}`);
      setFirstItemIndex((i) => i - page.items.length);
      setItems((list) => [...page.items.map(sentItem), ...(list ?? [])]);
      setNextBefore(page.nextBefore);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingOlder(false);
    }
  }, [chat.id, nextBefore, loadingOlder]);

  /** Optimistic send: shown immediately, replaced by the stored message from the ack. */
  const send = (body: string, files: OutgoingAttachment[] = []) => {
    const clientId = crypto.randomUUID();
    const optimistic: Item = {
      key: `c${clientId}`,
      state: 'pending',
      message: {
        id: -1,
        chatId: chat.id,
        author: { id: me.id, username: me.username },
        body,
        replyTo: replyTo ? { id: replyTo.id, author: replyTo.author, body: replyTo.body } : null,
        attachments: files.map((f) => ({ ...f.dto, comment: f.comment || null })),
        createdAt: new Date().toISOString(),
        editedAt: null,
      },
    };
    justSent.current = true;
    setItems((list) => [...(list ?? []), optimistic]);
    setReplyTo(null);

    const attachments = files.map((f) => ({ id: f.dto.id, ...(f.comment ? { comment: f.comment } : {}) }));
    socket.timeout(10_000).emit('message:send', { chatId: chat.id, clientId, body, replyToId: optimistic.message.replyTo?.id, attachments }, (err, res) => {
      setItems((list) => {
        if (!list) return list;
        if (err || !res.ok) {
          const error = err ? 'Not delivered (timeout)' : res.ok ? '' : res.error;
          return list.map((i) => (i.key === optimistic.key ? { ...i, state: 'failed', error } : i));
        }
        // Keep the optimistic row's key: a new key would remount the row and the list would lose its bottom position.
        // The live message may have got here first: it took over a "sending…" row with the same
        // text (usually this one) or, failing that, was added as its own row.
        const isOurPendingRow = (i: Item) => i.key === optimistic.key && i.state === 'pending';
        if (list.some((i) => i.state === 'sent' && i.message.id === res.data.id)) return list.filter((i) => !isOurPendingRow(i));
        if (!list.some(isOurPendingRow)) return [...list, sentItem(res.data)]; // a twin took our row
        return list.map((i) => (isOurPendingRow(i) ? { ...sentItem(res.data), key: optimistic.key } : i));
      });
    });
  };

  const saveEdit = (m: MessageDto, body: string) =>
    new Promise<string | null>((resolve) =>
      socket.emit('message:edit', { messageId: m.id, body }, (res: Ack<MessageDto>) => {
        if (!res.ok) return resolve(res.error);
        setEditingId(null);
        resolve(null);
      }),
    );

  const remove = async (m: MessageDto) => {
    const someoneElses = m.author?.id !== me.id;
    const ok = await confirm(
      'Delete message',
      someoneElses ? `Delete this message by ${m.author?.username ?? 'a deleted user'}? It cannot be recovered.` : 'Delete your message? It cannot be recovered.',
      'Delete',
    );
    if (!ok) return;
    socket.emit('message:delete', { messageId: m.id }, (res: Ack<unknown>) => {
      if (!res.ok) setError(res.error);
    });
  };

  const discard = (key: string) => setItems((list) => list?.filter((i) => i.key !== key) ?? list);

  return (
    <main className="flex min-h-0 min-w-0 flex-col">
      <header className="flex items-start gap-3 border-b border-line bg-surface px-6 pt-3.5 pb-3 max-[900px]:px-3.5">
        <div className="min-w-0">
          <h2 className="text-2xl">{chat.type === 'room' ? `#${chat.title}` : `@${chat.title}`}</h2>
          {info.room?.description && <p className="mt-0.5 text-muted">{info.room.description}</p>}
        </div>
      </header>
      {error && (
        <p role="alert" className="flex items-center gap-2.5 border-b border-danger-line bg-danger-bg px-6 py-2">
          {error}
          <button type="button" className="btn-sm ml-auto" onClick={() => setError(null)}>
            Dismiss
          </button>
        </p>
      )}
      <div className="min-h-0 flex-1">
        {items && loaded && canMountList && (
          <Virtuoso
            ref={virtuoso}
            style={{ height: '100%' }}
            data={items}
            firstItemIndex={firstItemIndex}
            initialTopMostItemIndex={Math.max(0, items.length - 1)}
            startReached={() => void loadOlder()}
            followOutput={(bottom) => {
              const follow = bottom || justSent.current;
              justSent.current = false;
              return follow ? 'smooth' : false;
            }}
            atBottomThreshold={40}
            atBottomStateChange={(bottom) => {
              atBottom.current = bottom;
            }}
            computeItemKey={(_, item) => item.key}
            // Virtuoso measures with getBoundingClientRect, which ignores margins: header and rows must not have any.
            components={{
              Header: () => (
                <div className="px-6 pt-3 pb-2 text-[13px] text-muted">
                  {nextBefore ? (loadingOlder ? 'Loading older messages…' : ' ') : 'Beginning of the conversation'}
                </div>
              ),
            }}
            itemContent={(index, item) => (
              <MessageRow
                item={item}
                grouped={continuesPrevious(items[index - firstItemIndex - 1], item)}
                status={item.message.author ? (presence.get(item.message.author.id) ?? 'offline') : 'offline'}
                role={info.members.find((x) => x.user.id === item.message.author?.id)?.role}
                editing={item.state === 'sent' && editingId === item.message.id}
                canEdit={item.state === 'sent' && canEdit(item.message)}
                canDelete={item.state === 'sent' && canDelete(item.message)}
                canReply={item.state === 'sent' && !frozen}
                onReply={setReplyTo}
                onEdit={(m) => setEditingId(m.id)}
                onCancelEdit={() => setEditingId(null)}
                onSaveEdit={saveEdit}
                onDelete={(m) => void remove(m)}
                onDiscard={discard}
              />
            )}
          />
        )}
        {!loaded && !error && <div className="px-6 py-4"><Loader /></div>}
      </div>
      {frozen ? (
        <div className="border-t border-line bg-surface px-6 pt-3 pb-3.5">
          {/* Latched gate: the dialog stays, read-only (2.3.5, 2.3.6). */}
          <p role="status" className="gate">
            <Icon name="gate" size={18} />
            {FROZEN_TEXT[frozen]}
          </p>
        </div>
      ) : (
        <Composer chatId={chat.id} replyTo={replyTo} onCancelReply={() => setReplyTo(null)} onSend={send} />
      )}
    </main>
  );
}

function MessageRow({
  item,
  grouped,
  status,
  role,
  editing,
  canEdit,
  canDelete,
  canReply,
  onReply,
  onEdit,
  onCancelEdit,
  onSaveEdit,
  onDelete,
  onDiscard,
}: {
  item: Item;
  grouped: boolean;
  status: 'online' | 'afk' | 'offline';
  role?: 'owner' | 'admin' | 'member';
  editing: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canReply: boolean;
  onReply: (m: MessageDto) => void;
  onEdit: (m: MessageDto) => void;
  onCancelEdit: () => void;
  onSaveEdit: (m: MessageDto, body: string) => Promise<string | null>;
  onDelete: (m: MessageDto) => void;
  onDiscard: (key: string) => void;
}) {
  const m = item.message;
  const author = m.author?.username ?? 'deleted user';
  return (
    <div
      className={`msg group/msg grid grid-cols-[30px_minmax(0,1fr)] gap-x-3 px-6 hover:bg-hover focus-within:bg-hover max-[900px]:px-3.5 ${grouped ? 'py-0.5' : 'pt-2 pb-0.5'} ${item.state === 'pending' ? 'opacity-70' : ''}`}
    >
      {grouped ? (
        <small className="pt-0.5 text-right text-[11px] leading-5 text-muted tabular-nums opacity-0 group-hover/msg:opacity-100 group-focus-within/msg:opacity-100">
          {formatTime(m.createdAt).replace(/\s?[AP]M$/i, '')}
        </small>
      ) : (
        <Avatar user={m.author} status={m.author ? status : undefined} className="mt-0.5" />
      )}
      <div className="min-w-0">
        <div className={`flex flex-wrap items-baseline gap-x-2 ${grouped ? 'min-h-0' : ''}`}>
          <b className={grouped ? 'sr-only' : 'font-semibold'}>{author}</b>
          {!grouped && <small className="text-muted tabular-nums">{formatTime(m.createdAt)}</small>}
          {/* (2.5.4) gray "edited" indicator */}
          {m.editedAt && (
            <small className="text-gray-mark" title={`Edited ${formatTime(m.editedAt)}`}>
              (edited)
            </small>
          )}
          {item.state === 'pending' && <small className="text-muted">sending…</small>}
          {!editing && (canReply || canEdit || canDelete) && (
            <span className="msg-actions">
              {canReply && (
                <button type="button" className="btn-quiet btn-sm inline-flex items-center gap-1" onClick={() => onReply(m)}>
                  <Icon name="reply" size={14} />
                  Reply
                </button>
              )}
              {canEdit && (
                <button type="button" className="btn-quiet btn-sm inline-flex items-center gap-1" onClick={() => onEdit(m)}>
                  <Icon name="pencil" size={14} />
                  Edit
                </button>
              )}
              {canDelete && (
                <button type="button" className="btn-quiet btn-sm inline-flex items-center gap-1 text-danger" onClick={() => onDelete(m)}>
                  <Icon name="trash" size={14} />
                  Delete
                </button>
              )}
            </span>
          )}
        </div>
        {m.replyTo && (
          // (2.5.3) The replied-to message is quoted.
          <blockquote className="my-0.5 border-l-2 border-line-strong pl-2.5 text-[13px] text-muted">
            {m.replyTo.author?.username ?? 'deleted user'}: {m.replyTo.body}
          </blockquote>
        )}
        {editing ? (
          <EditBox message={m} onCancel={onCancelEdit} onSave={onSaveEdit} />
        ) : (
          <>
            {m.body && <div className={`break-words whitespace-pre-wrap ${isJumbo(m.body) ? 'text-[34px] leading-tight' : ''}`}>{m.body}</div>}
            {m.attachments.length > 0 && <Attachments items={m.attachments} />}
          </>
        )}
        {item.state === 'failed' && (
          <p className="mt-1 flex items-center gap-2 text-sm">
            <span role="alert">{item.error}</span>
            <button type="button" className="btn-sm" onClick={() => onDiscard(item.key)}>
              Dismiss
            </button>
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * (2.6) Images as fixed-size thumbnails (no layout shift when they load, so the list keeps its
 * scroll position), files as download links. Both go through the authorized endpoint.
 */
function Attachments({ items }: { items: AttachmentDto[] }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-2">
      {items.map((a) =>
        a.isImage ? (
          <figure key={a.id} className="grid max-w-[200px] gap-1">
            <a href={a.url} target="_blank" rel="noreferrer">
              <img
                src={a.url}
                alt={a.originalName}
                width={200}
                height={150}
                loading="lazy"
                className="block h-[150px] w-[200px] rounded border border-line bg-panel object-contain"
              />
            </a>
            <figcaption className="text-[13px] text-muted">
              {a.originalName}
              {a.comment && <> — {a.comment}</>}
            </figcaption>
          </figure>
        ) : (
          <div key={a.id} className="inline-flex max-w-full items-center gap-2 rounded border border-line bg-field px-3 py-2">
            <Icon name="paperclip" className="flex-none text-muted" />
            <span className="grid min-w-0 leading-tight">
              <a href={a.url} download={a.originalName} className="truncate font-semibold">
                {a.originalName}
              </a>
              <small className="text-muted">
                {formatSize(a.sizeBytes)}
                {a.comment && <> · comment: {a.comment}</>}
              </small>
            </span>
          </div>
        ),
      )}
    </div>
  );
}

/** One to three emoji and nothing else are shown large, as classic chats do. */
const JUMBO = /^(?:\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*\s*){1,3}$/u;
const isJumbo = (body: string) => JUMBO.test(body.trim());

function EditBox({ message, onCancel, onSave }: { message: MessageDto; onCancel: () => void; onSave: (m: MessageDto, body: string) => Promise<string | null> }) {
  const [text, setText] = useState(message.body);
  const [error, setError] = useState<string | null>(null);
  const tooLong = utf8Bytes(text) > LIMITS.MESSAGE_MAX_BYTES;
  // Text may be cleared when the message keeps attachments.
  const canSave = !tooLong && (text.trim().length > 0 || message.attachments.length > 0);
  const save = async () => {
    if (!canSave) return;
    if (text === message.body) return onCancel();
    setError(await onSave(message, text));
  };
  return (
    <div className="mt-1 grid gap-1.5">
      <textarea
        aria-label="Edit message"
        rows={2}
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void save();
          }
          if (e.key === 'Escape') onCancel();
        }}
      />
      <span className="flex items-center gap-2">
        <button type="button" className="btn-primary btn-sm" onClick={() => void save()} disabled={!canSave}>
          Save
        </button>
        <button type="button" className="btn-sm" onClick={onCancel}>
          Cancel
        </button>
        <small className="text-muted">Enter to save · Esc to cancel</small>
        {error && <small role="alert"> {error}</small>}
      </span>
    </div>
  );
}
