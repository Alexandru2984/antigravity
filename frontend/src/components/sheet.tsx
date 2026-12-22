'use client';

import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';

/** A dialog: slides up from the bottom on phones, sits in the middle elsewhere. */
export function Sheet(props: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const { open, onClose, title, children } = props;
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (open && !element?.open) element?.showModal();
    if (!open && element?.open) element.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onClose={onClose}
      // The backdrop belongs to the dialog element itself.
      onClick={(event) => event.target === dialog.current && dialog.current.close()}
      className="fixed inset-x-0 bottom-0 m-0 mx-auto mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-3xl bg-surface text-ink shadow-card sm:inset-0 sm:m-auto sm:max-w-lg sm:rounded-3xl"
    >
      {open && (
        <div className="px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <div className="mb-3 flex items-center justify-between gap-4">
            <h2 className="text-xl">{title}</h2>
            <button type="button" className="icon-btn -mr-2" onClick={() => dialog.current?.close()} aria-label="Închide">
              <X className="size-5" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
