'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { Icons } from '@/desk/icons';
import styles from './dialog.module.css';

/** The browser's own dialog. It keeps focus inside, closes with Escape and gives focus back. */
export function Dialog({ open, onClose, title, close, children }: { open: boolean; onClose(): void; title: string; close: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog?.open) dialog?.showModal();
    if (!open && dialog?.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} className={styles.dialog} aria-label={title} onClose={onClose} onClick={(event) => event.target === ref.current && onClose()}>
      <div className={styles.body}>
        <header><h2>{title}</h2><button type="button" onClick={onClose} aria-label={close}>{Icons.close}</button></header>
        {children}
      </div>
    </dialog>
  );
}
