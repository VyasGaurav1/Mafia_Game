import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FiX } from 'react-icons/fi';
import { PhaseClock } from './PhaseBanner';

interface AttentionDialogProps {
  label: string;
  reopenLabel: string;
  timer?: number;
  children: ReactNode;
}

export default function AttentionDialog({ label, reopenLabel, timer, children }: AttentionDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  function reopen() {
    dialog.current?.showModal();
    setDismissed(false);
  }

  return <>
    {dismissed && <button type="button" className="match-tool match-attention-reopen" onClick={reopen}>
      {reopenLabel}
    </button>}
    <dialog ref={dialog} className="match-dialog match-attention" aria-label={label} onClose={() => setDismissed(true)}>
      <header className="match-attention-bar">
        {timer !== undefined && <PhaseClock timer={timer} />}
        <button type="button" className="match-tool" autoFocus onClick={() => dialog.current?.close()}>
          <FiX aria-hidden="true" /> Back to table
        </button>
      </header>
      {children}
    </dialog>
  </>;
}
