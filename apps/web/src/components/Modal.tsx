import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';

/** Native modal dialog (4.5: admin actions go through modal dialogs). Closes on Esc and [X]. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    const onCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    d.addEventListener('cancel', onCancel);
    return () => d.removeEventListener('cancel', onCancel);
  }, [onClose]);

  return (
    <dialog ref={ref} aria-label={title}>
      <header className="flex items-center gap-3 bg-rail px-4.5 py-3.5 text-rail-text">
        <h2 className="text-xl">{title}</h2>
        <button type="button" aria-label="Close" className="btn-rail ml-auto inline-grid size-8 place-items-center p-0" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <div className="max-h-[calc(86dvh-60px)] overflow-auto p-4.5 max-[640px]:max-h-none max-[640px]:flex-1">{children}</div>
    </dialog>
  );
}

/** Destructive confirmations get the danger button. */
const DANGER = /^(Ban|Remove|Delete|Leave)/;

interface ConfirmRequest {
  title: string;
  text: string;
  confirmLabel: string;
  resolve: (ok: boolean) => void;
}

const ConfirmContext = createContext<(title: string, text: string, confirmLabel?: string) => Promise<boolean>>(async () => false);

/** `const confirm = useConfirm(); if (await confirm('Ban bob?', '...', 'Ban')) ...` */
export const useConfirm = () => useContext(ConfirmContext);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [req, setReq] = useState<ConfirmRequest | null>(null);
  const confirm = useCallback(
    (title: string, text: string, confirmLabel = 'OK') => new Promise<boolean>((resolve) => setReq({ title, text, confirmLabel, resolve })),
    [],
  );
  const close = (ok: boolean) => {
    req?.resolve(ok);
    setReq(null);
  };
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {req && (
        <Modal title={req.title} onClose={() => close(false)}>
          <p className="max-w-[60ch]">{req.text}</p>
          <p className="mt-4 flex gap-2">
            <button type="button" className={DANGER.test(req.confirmLabel) ? 'btn-danger' : 'btn-primary'} onClick={() => close(true)} autoFocus>
              {req.confirmLabel}
            </button>
            <button type="button" onClick={() => close(false)}>
              Cancel
            </button>
          </p>
        </Modal>
      )}
    </ConfirmContext.Provider>
  );
}

/** Runs an async action and keeps its error message for display. */
export function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const run = useCallback(async (fn: () => Promise<unknown>) => {
    setError(null);
    setPending(true);
    try {
      await fn();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setPending(false);
    }
  }, []);
  return { error, pending, run, setError };
}
