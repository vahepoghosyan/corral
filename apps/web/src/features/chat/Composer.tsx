import { useCallback, useEffect, useRef, useState } from 'react';
import { LIMITS, type AttachmentDto, type MessageDto } from '@corral/shared';
import { utf8Bytes } from '../../lib/text';
import { formatSize, uploadAttachment, uploadProblem } from '../../lib/upload';
import { EmojiPicker } from '../../components/EmojiPicker';
import { Icon } from '../../components/Icon';

interface Pending {
  key: string;
  name: string;
  size: number;
  state: 'uploading' | 'done' | 'failed';
  progress: number;
  error?: string;
  dto?: AttachmentDto;
  comment: string;
  abort: AbortController;
}

export interface OutgoingAttachment {
  dto: AttachmentDto;
  comment: string;
}

/**
 * (2.5.2, 4.3) Multiline text, reply, and attachments by button or paste (2.6.2).
 * Files upload as soon as they are added; the message is sent when all are done.
 * Enter sends, Shift+Enter adds a line.
 */
export function Composer({
  chatId,
  replyTo,
  onCancelReply,
  onSend,
}: {
  chatId: string;
  replyTo: MessageDto | null;
  onCancelReply: () => void;
  onSend: (body: string, attachments: OutgoingAttachment[]) => void;
}) {
  const [text, setText] = useState('');
  const [pending, setPending] = useState<Pending[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const emojiButton = useRef<HTMLButtonElement>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const closeEmoji = useCallback(() => {
    setEmojiOpen(false);
    emojiButton.current?.focus();
  }, []);
  /** Inserts at the caret (replacing a selection) and puts the caret after it. */
  const insertEmoji = (emoji: string) => {
    const el = textarea.current;
    const [a, b] = el ? [el.selectionStart, el.selectionEnd] : [text.length, text.length];
    setText(text.slice(0, a) + emoji + text.slice(b));
    setEmojiOpen(false);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(a + emoji.length, a + emoji.length);
    });
  };
  const bytes = utf8Bytes(text);
  const tooLong = bytes > LIMITS.MESSAGE_MAX_BYTES;
  const uploading = pending.some((p) => p.state === 'uploading');
  const ready = pending.filter((p) => p.state === 'done');
  const canSend = !tooLong && !uploading && (text.trim().length > 0 || ready.length > 0);

  // Cancel uploads still running when the chat changes.
  useEffect(() => () => pending.forEach((p) => p.abort.abort()), []); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (key: string, patch: Partial<Pending>) => setPending((list) => list.map((p) => (p.key === key ? { ...p, ...patch } : p)));

  const add = (files: FileList | File[]) => {
    const room = LIMITS.ATTACHMENTS_PER_MESSAGE - pending.length;
    for (const file of [...files].slice(0, Math.max(0, room))) {
      const key = crypto.randomUUID();
      const problem = uploadProblem(file);
      const item: Pending = { key, name: file.name || 'pasted file', size: file.size, state: problem ? 'failed' : 'uploading', progress: 0, error: problem ?? undefined, comment: '', abort: new AbortController() };
      setPending((list) => [...list, item]);
      if (problem) continue;
      uploadAttachment(chatId, file, (f) => update(key, { progress: f }), item.abort.signal).then(
        (dto) => update(key, { state: 'done', dto, progress: 1 }),
        (e: Error) => update(key, { state: 'failed', error: e.message }),
      );
    }
  };

  const remove = (p: Pending) => {
    p.abort.abort();
    setPending((list) => list.filter((x) => x.key !== p.key));
  };

  const submit = () => {
    if (!canSend) return;
    onSend(
      text,
      ready.map((p) => ({ dto: p.dto!, comment: p.comment.trim() })),
    );
    setText('');
    setPending((list) => list.filter((p) => p.state === 'failed'));
  };

  return (
    <form
      aria-label="Message"
      className="border-t border-line bg-surface px-6 pt-2.5 pb-3.5 max-[900px]:px-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {replyTo && (
        <p className="mb-2 flex items-center gap-2 rounded border border-line bg-field py-1 pr-1 pl-2.5 text-muted">
          <Icon name="reply" size={14} />
          <span className="truncate">
            Replying to <b className="font-semibold text-ink">{replyTo.author?.username ?? 'deleted user'}</b>: {replyTo.body.slice(0, 80)}
          </span>
          <button type="button" className="btn-sm btn-quiet ml-auto" onClick={onCancelReply}>
            Cancel
          </button>
        </p>
      )}
      {pending.length > 0 && (
        <ul aria-label="Attachments to send" className="mb-2 grid gap-1.5">
          {pending.map((p) => (
            <li key={p.key} className="flex items-center gap-2 rounded border border-line bg-field px-2 py-1.5">
              <Icon name="paperclip" className="flex-none text-muted" />
              <span className="max-w-[40%] truncate font-medium">{p.name}</span>
              <small className="text-muted tabular-nums">{formatSize(p.size)}</small>
              {p.state === 'uploading' && <progress value={p.progress} max={1} aria-label={`Uploading ${p.name}`} />}
              {p.state === 'failed' && (
                <small role="alert" className="font-medium">
                  {p.error}
                </small>
              )}
              {p.state === 'done' && (
                <input
                  aria-label={`Comment for ${p.name}`}
                  placeholder="Comment (optional)"
                  maxLength={LIMITS.ATTACHMENT_COMMENT_MAX}
                  value={p.comment}
                  onChange={(e) => update(p.key, { comment: e.target.value })}
                  className="min-h-7.5 flex-1 py-1"
                />
              )}
              <button type="button" className="btn-quiet icon ml-auto inline-grid size-7 place-items-center p-0" aria-label={`Remove ${p.name}`} onClick={() => remove(p)}>
                <Icon name="close" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <textarea
        ref={textarea}
        rows={3}
        className="min-h-16"
        value={text}
        placeholder="Write a message"
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          // (2.6.2) Pasted files and screenshots become attachments; pasted text stays text.
          if (e.clipboardData.files.length > 0) {
            e.preventDefault();
            add(e.clipboardData.files);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
          if (e.key === 'Escape' && replyTo) onCancelReply();
        }}
      />
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        aria-label="Attach files"
        onChange={(e) => {
          if (e.target.files) add(e.target.files);
          e.target.value = '';
        }}
      />
      <div className="relative mt-2 flex items-center gap-2">
        {emojiOpen && <EmojiPicker onPick={insertEmoji} onClose={closeEmoji} />}
        <button
          ref={emojiButton}
          type="button"
          data-emoji-trigger
          className="inline-grid size-[34px] place-items-center p-0"
          aria-label="Insert emoji"
          title="Emoji"
          aria-expanded={emojiOpen}
          aria-haspopup="dialog"
          onClick={() => setEmojiOpen((o) => !o)}
        >
          <Icon name="smile" size={17} />
        </button>
        <button
          type="button"
          className="inline-flex items-center gap-1.5"
          onClick={() => fileInput.current?.click()}
          disabled={pending.length >= LIMITS.ATTACHMENTS_PER_MESSAGE}
        >
          <Icon name="paperclip" size={15} />
          Attach
        </button>
        <button type="submit" disabled={!canSend}>
          Send
        </button>
        {tooLong && (
          <small role="alert" className="font-medium">
            Too long: {bytes} / {LIMITS.MESSAGE_MAX_BYTES} bytes
          </small>
        )}
        {uploading && <small className="text-muted">Uploading…</small>}
        <small className="ml-auto text-muted max-[900px]:hidden">Enter to send · Shift+Enter for a new line · paste images</small>
      </div>
    </form>
  );
}
