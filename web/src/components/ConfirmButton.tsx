import { useEffect, useRef, useState } from 'react';

interface Props {
  label: string;
  ariaLabel?: string;
  /** Names what will be removed, shown beside the buttons. */
  question: string;
  confirmLabel?: string;
  className?: string;
  onConfirm: () => void;
}

/**
 * A button for something that cannot be undone. Pressing it asks in place,
 * next to itself; Cancel or Escape puts focus back where it started.
 */
export function ConfirmButton({ label, ariaLabel, question, confirmLabel = label, className, onConfirm }: Props) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);

  useEffect(() => {
    if (!open && refocus.current) {
      refocus.current = false;
      trigger.current?.focus();
    }
  }, [open]);

  const cancel = () => {
    refocus.current = true;
    setOpen(false);
  };

  if (!open) {
    return (
      <button ref={trigger} type="button" className={className} aria-label={ariaLabel} onClick={() => setOpen(true)}>
        {label}
      </button>
    );
  }
  return (
    <span
      className="confirm"
      role="group"
      aria-label={question}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          cancel();
        }
      }}
    >
      <span className="confirm-text">{question}</span>
      <button
        type="button"
        className="danger"
        onClick={() => {
          setOpen(false);
          onConfirm();
        }}
      >
        {confirmLabel}
      </button>
      <button type="button" autoFocus onClick={cancel}>
        Cancel
      </button>
    </span>
  );
}
